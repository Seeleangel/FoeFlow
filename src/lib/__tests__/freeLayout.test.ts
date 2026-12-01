import { describe, expect, it } from 'vitest';
import { createFreeLayoutStamp } from '@/lib/freeLayout';
import { artifactContentHash, hashText, createEditorialSession, currentInputKey } from '@/lib/editorialTypes';
import { parseContentBlocks, parseDraftArtifact } from '@/lib/editorialDocument';
import { xiumiViolations } from '@/lib/xiumiHtml';
import {
  renderXiumiSticker,
  resolveStickerId,
  selectContextualStickers,
  type XiumiStickerId,
} from '@/lib/xiumiStickers';
import { validateAcceptance } from '@/lib/editorialAcceptance';
import { runEditorialController, type EditorialModelPort } from '@/lib/editorialController';

function makeDoc(title = '标题', text = '第一段正文。\n第二段正文。') {
  return { title, bodyMarkdown: text, blocks: parseContentBlocks(text), assets: [], contentHash: artifactContentHash(title, text) };
}
function readySession() {
  const session = createEditorialSession('free-layout');
  session.activeRunId = 'r';
  const text = 'Write a public article.';
  session.evidence = [{ id: 'e', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm' }, context: { scenario: 'real' } }];
  const refs = [{ evidenceId: 'e', revision: 1, start: 0, end: text.length, quote: text }];
  session.task = { ...session.task, revision: 1, objective: 'Public article', intents: ['inform'], coverage: { status: 'validated', refs }, criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] };
  const parsed = parseDraftArtifact(JSON.stringify({ title: 'Public title', bodyMarkdown: 'Public body.' }), { id: 'candidate', revision: 1 }).artifact;
  if (!parsed) throw new Error('missing_artifact');
  session.candidate = parsed;
  session.review = { inputKey: currentInputKey(session), issues: [], blocking: [], notes: [] };
  return session;
}

describe('deterministic free HTML layout', () => {
  it('removes XSS and unsupported styles without changing any source text', () => {
    const doc = makeDoc();
    const unsafeInput = ['<article onclick="alert(1)"><h1>标题</h1><scr', 'ipt>alert(2)</scr', 'ipt><p style="position:fixed;color:red">第一段正文。</p><p>第二段正文。</p></article>'].join('');
    const result = createFreeLayoutStamp(unsafeInput, doc);
    expect(result.stats.xssBlocked).toBe(2);
    expect(result.stats.repairCount).toBeGreaterThan(0);
    expect(result.stats.whitelistPassed).toBe(true);
    expect(result.stats.contentRetention).toBe(1);
    expect(xiumiViolations(result.layout.html)).toEqual([]);
    expect(result.layout.html).toContain('第一段正文。');
    expect(result.layout.html).not.toContain('position');
  });

  it('restores model-altered copy and passes the existing delivery gate', () => {
    const s = readySession();
    const cand = s.candidate;
    if (!cand) throw new Error('missing_candidate');
    const doc = { title: cand.title, bodyMarkdown: cand.bodyMarkdown, blocks: cand.blocks, assets: [], contentHash: cand.contentHash };
    const stamp = createFreeLayoutStamp(`<article><h1>${doc.title}</h1>${doc.blocks.map(() => '<p>模型擅自改写</p>').join('')}</article>`, doc).layout;
    s.layout = stamp;
    expect(stamp.contentHash).toBe(cand.contentHash);
    expect(stamp.htmlHash).toBe(hashText(stamp.html));
    expect(validateAcceptance(s, stamp).blockers).not.toContain('layout_integrity');
    expect(stamp.html).not.toContain('模型擅自改写');
  });

  it('calls the layout model for direct HTML and records repairs', async () => {
    const session = readySession();
    const stages: string[] = [];
    const model: EditorialModelPort = async ({ stage, data }) => {
      stages.push(stage);
      if (stage === 'preflight') return JSON.stringify({ factPatch: {} });
      if (stage === 'decide') return JSON.stringify({ tool: 'layout' });
      if (stage === 'layout') {
        const doc = data.document as ReturnType<typeof makeDoc>;
        return `<article><h1>${doc.title}</h1>${doc.blocks.map(block => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`;
      }
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: new AbortController().signal, resumeFromStop: true });
    expect(outcome.type === 'failed' || outcome.type === 'incomplete' ? outcome.reason : '').toBe('');
    expect(stages).toContain('layout');
    expect(outcome.session.layout).toMatchObject({ themeId: 'free-html', themeVersion: 'v1' });
  });

  it('rebuilds the original paragraph when a model uses an image with its block id', () => {
    const doc = makeDoc();
    const result = createFreeLayoutStamp(`<article><h1>标题</h1><img data-editorial-block="${doc.blocks[0].id}" src="https://attacker.example/pixel.png"><p>第二段正文。</p></article>`, doc);
    expect(result.stats.rawContentRetention).toBeLessThan(1);
    expect(result.stats.rawWhitelistPassed).toBe(false);
    expect(result.stats.contentRetention).toBe(1);
    expect(result.layout.html).toContain(`<p data-editorial-block="${doc.blocks[0].id}">第一段正文。</p>`);
    expect(result.layout.html).not.toContain('<img');
  });

  it('removes CSS image-set resources and reports raw versus post metrics', () => {
    const doc = makeDoc();
    const result = createFreeLayoutStamp('<article><h1>标题</h1><p style="background-image:image-set(https://attacker.example/x.png 1x)">第一段正文。</p><p>第二段正文。</p></article>', doc);
    expect(result.stats.rawWhitelistPassed).toBe(false);
    expect(result.stats.whitelistPassed).toBe(true);
    expect(result.layout.html).not.toContain('image-set');
  });

  it('records a visible template fallback reason when the layout model fails', async () => {
    const session = readySession();
    const model: EditorialModelPort = async ({ stage }) => {
      if (stage === 'preflight') return JSON.stringify({ factPatch: {} });
      if (stage === 'decide') return JSON.stringify({ tool: 'layout' });
      throw new Error('HTTP 502');
    };
    const outcome = await runEditorialController({ session, model, signal: new AbortController().signal, resumeFromStop: true });
    expect(outcome.type).toBe('draft');
    expect(outcome.session.layout).toMatchObject({ themeId: 'professional-clean', fallbackReason: 'layout_model_failed' });
  });

  it('aligns h2 pill vertically without negative sticker overlap and strips conflicting outer h2 pill styles', () => {
    const doc = makeDoc(
      '感恩季 | 十一月有暖',
      '## 同窗并肩 | 最懂你的那几个人\n\n十一月是最忙的月份。\n\n“别急 这版已经很好了”',
    );
    const b0 = doc.blocks[0].id;
    const b1 = doc.blocks[1].id;
    const b2 = doc.blocks[2].id;
    const rawHtml = [
      '<article>',
      '<h1>感恩季 | 十一月有暖</h1>',
      `<h2 data-editorial-block="${b0}" style="text-align: center; background-color: #f6d5b8; padding: 6px 16px; border-radius: 999px; height: 28px; display: inline-block;">同窗并肩 | 最懂你的那几个人</h2>`,
      `<p data-editorial-block="${b1}" style="margin: 14px 16px;">十一月是最忙的月份。</p>`,
      `<p data-editorial-block="${b2}" style="background-color: #fcf6f0; border-left: 3px solid #ea8a40; padding: 10px 14px;">“别急 这版已经很好了”</p>`,
      '</article>',
    ].join('');

    const result = createFreeLayoutStamp(rawHtml, doc, {
      preset: 'youth',
      instruction: '小标题做成暖橘色圆角标签并居中',
    });

    expect(xiumiViolations(result.layout.html)).toEqual([]);
    expect(result.stats.contentRetention).toBe(1);
    const parsed = new DOMParser().parseFromString(result.layout.html, 'text/html');
    const h2 = parsed.querySelector<HTMLElement>(`h2[data-editorial-block="${b0}"]`);
    expect(h2).not.toBeNull();
    expect(h2?.style.getPropertyValue('display')).toBe('block');
    expect(h2?.style.getPropertyValue('background-color')).toBe('');
    expect(h2?.style.getPropertyValue('height')).toBe('');
    expect(h2?.style.getPropertyValue('text-align')).toBe('center');

    const h2Pictorial = h2?.querySelector<HTMLElement>('[data-xiumi-role="h2-pictorial"]');
    expect(h2Pictorial?.style.getPropertyValue('margin-bottom')).toBe('6px');
    expect(h2Pictorial?.style.getPropertyValue('justify-content')).toBe('center');

    const watermark = h2?.querySelector<HTMLElement>('[data-xiumi-role="part-watermark"]');
    expect(watermark?.getAttribute('style') ?? '').not.toContain('margin-bottom: -8px');

    const pillSpan = h2?.querySelector<HTMLElement>('span:not([data-xiumi-decor="true"])');
    expect(pillSpan?.style.getPropertyValue('display')).toBe('inline-flex');
    expect(pillSpan?.style.getPropertyValue('align-items')).toBe('center');
    expect(pillSpan?.style.getPropertyValue('border-radius')).toBe('999px');
    expect(pillSpan?.style.getPropertyValue('background-color')).toContain('rgba(234, 138, 64');

    const quoteP = parsed.querySelector<HTMLElement>(`p[data-editorial-block="${b2}"]`);
    expect(quoteP?.style.getPropertyValue('border-left-style')).toBe('solid');
  });

  it('supports 15 built-in semantic SVG stickers, alias resolution, topic-aware selection, and Agent-controlled heroMode/sectionMode/stickers', () => {
    const allIds: XiumiStickerId[] = [
      'book', 'pen', 'laurel', 'envelope', 'lamp',
      'ginkgo', 'magnolia', 'bamboo', 'teacup', 'bauble',
      'mitten', 'branch', 'plane', 'ribbon', 'sparkle',
    ];
    for (const id of allIds) {
      const svg = renderXiumiSticker(id, 'editorial', 36);
      expect(svg).toContain('data-xiumi-decor="true"');
      expect(svg).toContain('aria-hidden="true"');
      const frag = new DOMParser().parseFromString(svg, 'text/html');
      expect((frag.body.textContent ?? '').trim()).toBe('');
    }
    expect(resolveStickerId('银杏')).toBe('ginkgo');
    expect(resolveStickerId('书本')).toBe('book');
    expect(resolveStickerId('台灯')).toBe('lamp');
    expect(resolveStickerId('玉兰')).toBe('magnolia');
    expect(resolveStickerId('纸飞机')).toBe('plane');

    expect(selectContextualStickers('佛年教育学讲坛第七十二期', 'academic')).toEqual(['book', 'laurel', 'pen', 'lamp']);
    expect(selectContextualStickers('感恩季 | 致敬校园守护者', 'editorial')).toEqual(['lamp', 'teacup', 'envelope', 'ginkgo']);
    expect(selectContextualStickers('春日玉兰花开踏青指南', 'minimal')).toEqual(['magnolia', 'bamboo', 'plane', 'ribbon']);

    const doc = makeDoc(
      '佛年教育学讲坛 | 数字化转型中的教师成长',
      '## 一、主旨报告\n\n第一段讲座导语。\n\n> 教天地人事，育万物自觉。\n\n## 二、圆桌与互动\n\n第二段讨论纪实。',
    );

    // 1. Agent selects single centered emblem heroMode + badge_left sectionMode + custom stickers ['book', 'ginkgo']
    const singleStamp = createFreeLayoutStamp('<article></article>', doc, {
      preset: 'academic',
      decor: {
        heroMode: 'single',
        sectionMode: 'badge_left',
        stickers: ['book', 'ginkgo'],
        quoteDecor: false,
      },
    });
    expect(xiumiViolations(singleStamp.layout.html)).toEqual([]);
    expect(singleStamp.stats.contentRetention).toBe(1);
    const singleDom = new DOMParser().parseFromString(singleStamp.layout.html, 'text/html');
    const heroSingle = singleDom.querySelector('[data-xiumi-comp="hero-pictorial"]');
    expect(heroSingle).not.toBeNull();
    expect(heroSingle?.querySelector('[data-xiumi-role="sticker-book"]')).not.toBeNull();
    expect(heroSingle?.querySelector('[data-xiumi-role="sticker-bauble"]')).toBeNull();
    expect(singleDom.querySelector('[data-xiumi-role="quote-open"]')).toBeNull();

    const h2Nodes = [...singleDom.querySelectorAll('h2')];
    expect(h2Nodes[0]?.querySelector('[data-xiumi-role="sticker-book"]')).not.toBeNull();
    expect(h2Nodes[1]?.querySelector('[data-xiumi-role="sticker-ginkgo"]')).not.toBeNull();

    // 2. Agent disables decorations via heroMode: 'none' and sectionMode: 'watermark_only'
    const cleanStamp = createFreeLayoutStamp('<article></article>', doc, {
      preset: 'minimal',
      decor: {
        heroMode: 'none',
        sectionMode: 'watermark_only',
      },
    });
    expect(xiumiViolations(cleanStamp.layout.html)).toEqual([]);
    const cleanDom = new DOMParser().parseFromString(cleanStamp.layout.html, 'text/html');
    expect(cleanDom.querySelector('[data-xiumi-comp="hero-pictorial"]')).toBeNull();
    expect(cleanDom.querySelector('[data-xiumi-role="part-watermark"]')).not.toBeNull();
    expect(cleanDom.querySelector('[data-xiumi-role="sticker-bauble"]')).toBeNull();
  });
});
