import { describe, expect, it, vi, afterEach } from 'vitest';
import { runAgentLoop } from '../agentLoop';
import { parseDraftArtifact } from '../editorialDocument';
import { makePublicDocument } from '../editorialOutput';
import { createEditorialSession, hashText } from '../editorialTypes';
import { createFreeLayoutStamp } from '../freeLayout';
import {
  auditLayoutAesthetics,
  auditRenderedLayoutDom,
  contrastRatio,
  formatSectionNumber,
  LAYOUT_ARCHETYPES,
  parseLayoutBlueprintJson,
  relativeLuminance,
  repairRenderedLayoutDom,
  resolveAndSanitizeBlueprint,
  resolveBlueprintPalette,
  sanitizeCustomDecorSvg,
  type EditorialLayoutBlueprint,
  type LayoutArchetypeId,
  type SectionHeaderLayout,
} from '../layoutBlueprint';
import { fetchRawGeneratedImage, generateLayoutArtBundle } from '../layoutArtGen';
import { saveUserApiKey } from '../userApiKey';
import { xiumiViolations } from '../xiumiHtml';
import type { StreamChatRequest, StreamChatResult, StreamToolCall } from '../streamChat';

function makeRichDocument() {
  const title = '二十四节气 | 大雪至，灯火暖';
  const body = [
    '大雪节气落进丽娃河畔的晚风里，校园也悄然添了一层温柔冬意。',
    '## 壹 · 冬日书香',
    '晚上八点的图书馆依旧灯火通明，翻书声与键盘敲击声轻缓交织。',
    '走过文科大楼连廊时，银杏叶还留着最后几片金黄，在路灯下微微发亮。',
    '教室后排的热水壶腾起白雾，翻开的笔记页边写满十二月的心愿。',
    '> 教天地人事，育万物自觉。',
    '## 贰 · 暖心备忘',
    '第一站：食堂二楼窗口已备好姜枣茶与热豆浆。',
    '第二站：文科大楼自习室夜间暖气持续开放至十点半。',
    '第三站：夜归同学记得随身添一件厚外套。',
    '教育学部团委宣传媒体部',
    '文案｜',
    '排版｜',
    '指导教师｜',
  ].join('\n\n');
  const artifact = parseDraftArtifact(JSON.stringify({ title, bodyMarkdown: body }), { id: 'candidate', revision: 1 }).artifact!;
  const session = createEditorialSession('bp-doc');
  session.candidate = artifact;
  return makePublicDocument(session).document!;
}

function findBlockId(doc: ReturnType<typeof makeRichDocument>, snippet: string): string {
  const found = doc.blocks.find(b => b.text.includes(snippet));
  if (!found) throw new Error(`missing_block:${snippet}`);
  return found.id;
}

function streamResult(text: string, toolCalls: StreamToolCall[] = []): StreamChatResult {
  return {
    callId: 'mock',
    text,
    toolCalls,
    usage: null,
    latencyMs: 5,
    firstTokenMs: 1,
    finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    modelName: 'mock',
  };
}

async function execTools(request: StreamChatRequest, value: StreamChatResult): Promise<StreamChatResult> {
  for (const tc of value.toolCalls) {
    await request.executeTool?.(tc);
  }
  return value;
}

describe('Editorial Aesthetic Blueprint System', () => {
  it('renders all 5 editorial archetypes cleanly with 100% content retention, zero Xiumi violations, and direct article > h1', () => {
    const doc = makeRichDocument();
    const archetypes = Object.keys(LAYOUT_ARCHETYPES) as LayoutArchetypeId[];

    for (const archetype of archetypes) {
      const stamp = createFreeLayoutStamp('<article></article>', doc, {
        blueprint: { archetype },
      });
      expect(xiumiViolations(stamp.layout.html)).toEqual([]);
      expect(stamp.stats.contentRetention).toBe(1);
      expect(stamp.stats.whitelistPassed).toBe(true);

      const parsed = new DOMParser().parseFromString(stamp.layout.html, 'text/html');
      const h1 = parsed.querySelector('article > h1');
      expect(h1).not.toBeNull();
      expect(h1?.hasAttribute('data-editorial-block')).toBe(false);
      expect(h1?.textContent).toBe(doc.title);

      const renderedBlockIds = [...parsed.querySelectorAll('[data-editorial-block]')].map(el =>
        el.getAttribute('data-editorial-block'),
      );
      expect(renderedBlockIds).toEqual(doc.blocks.map(b => b.id));
      expect(parsed.querySelector('article')?.getAttribute('data-archetype')).toBe(archetype);
    }
  });

  it('enforces WCAG >= 4.5 contrast on light custom primaries and rejects dark saturated paper backgrounds', () => {
    const palette = resolveBlueprintPalette('solar_poetic', {
      primary: '#f3e5ab',
      accent: '#d9a94e',
      paperBg: '#cc0000',
      surfaceBg: '#112233',
    });

    expect(relativeLuminance(palette.paperBg)).toBeGreaterThanOrEqual(0.88);
    expect(relativeLuminance(palette.surfaceBg)).toBeGreaterThanOrEqual(0.84);
    expect(contrastRatio(palette.primary, palette.paperBg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(palette.primary, palette.surfaceBg)).toBeGreaterThanOrEqual(4.5);
  });

  it('renders cross-block editorial containers cleanly, isolates decor text, and enforces the <= 3 restraint budget', () => {
    const doc = makeRichDocument();
    const b0 = findBlockId(doc, '大雪节气落进');
    const b2 = findBlockId(doc, '晚上八点的图书馆');
    const bQuote = findBlockId(doc, '教天地人事');
    const bStep1 = findBlockId(doc, '第一站');
    const bStep2 = findBlockId(doc, '第二站');
    const bStep3 = findBlockId(doc, '第三站');

    const greedyBlueprint: EditorialLayoutBlueprint = {
      rationale: '冬夜霜白配松青，首段引言成卡片，贴士排成时间轴，金句居中拉引。',
      archetype: 'solar_poetic',
      eyebrow: '二十四节气 · 大雪',
      palette: { primary: '#26465d', accent: '#b88446', paperBg: '#f8fafb' },
      groups: [
        { kind: 'lead_note', blockIds: [b0], label: '冬序开篇' },
        { kind: 'pull_quote', blockIds: [bQuote] },
        { kind: 'timeline', blockIds: [bStep1, bStep2, bStep3], label: '校园暖心驿站' },
        // 4th body group should be dropped by the <= 3 restraint budget
        { kind: 'card', blockIds: [b2], label: '多余卡片' },
      ],
    };

    const resolved = resolveAndSanitizeBlueprint(greedyBlueprint, doc);
    const bodyGroups = resolved.groups.filter(g => g.kind !== 'colophon');
    expect(bodyGroups.map(g => g.kind)).toEqual(['lead_note', 'pull_quote', 'timeline']);

    const stamp = createFreeLayoutStamp('<article></article>', doc, { blueprint: greedyBlueprint });
    expect(xiumiViolations(stamp.layout.html)).toEqual([]);
    expect(stamp.stats.contentRetention).toBe(1);

    const parsed = new DOMParser().parseFromString(stamp.layout.html, 'text/html');
    const leadSec = parsed.querySelector('section[data-xiumi-group="lead_note"]');
    expect(leadSec).not.toBeNull();
    expect(leadSec?.hasAttribute('data-editorial-block')).toBe(false);
    expect(leadSec?.querySelector('[data-xiumi-decor="true"]')?.textContent).toBe('冬序开篇');

    const timelineSec = parsed.querySelector('section[data-xiumi-group="timeline"]');
    expect(timelineSec?.querySelectorAll('[data-editorial-block]').length).toBe(3);

    const audit = auditLayoutAesthetics(resolved, doc);
    expect(audit.score).toBe(100);
    expect(audit.contrastOk).toBe(true);
    expect(audit.restraintOk).toBe(true);
    expect(audit.hasColophon).toBe(true);
  });

  it('automatically wraps trailing 4-line blank sign-off into a magazine colophon while keeping every line editable', () => {
    const doc = makeRichDocument();
    const stamp = createFreeLayoutStamp('<article></article>', doc, {
      blueprint: { archetype: 'journal_academic', colophonStyle: 'seal_card' },
    });

    expect(xiumiViolations(stamp.layout.html)).toEqual([]);
    expect(stamp.stats.contentRetention).toBe(1);

    const parsed = new DOMParser().parseFromString(stamp.layout.html, 'text/html');
    const colophon = parsed.querySelector('section[data-xiumi-group="colophon"]');
    expect(colophon).not.toBeNull();
    const editableLines = [...(colophon?.querySelectorAll('[data-editorial-block]') ?? [])].map(el => el.textContent);
    expect(editableLines).toEqual(['教育学部团委宣传媒体部', '文案｜', '排版｜', '指导教师｜']);
  });

  it('preserves blueprint archetype, custom palette, and containers across edit_draft / inline re-projection round-trips', () => {
    const doc = makeRichDocument();
    const first = createFreeLayoutStamp('<article></article>', doc, {
      blueprint: {
        archetype: 'editorial_essay',
        eyebrow: '丽娃夜读',
        palette: { primary: '#5b2333', accent: '#b38b59', paperBg: '#faf7f2' },
        groups: [{ kind: 'lead_note', blockIds: [doc.blocks[0].id] }],
      },
    });

    const roundTrip = createFreeLayoutStamp(first.layout.html, doc, { previousHtml: first.layout.html });
    expect(xiumiViolations(roundTrip.layout.html)).toEqual([]);
    expect(roundTrip.stats.contentRetention).toBe(1);

    const parsed = new DOMParser().parseFromString(roundTrip.layout.html, 'text/html');
    const article = parsed.querySelector('article');
    expect(article?.getAttribute('data-archetype')).toBe('editorial_essay');
    expect(article?.getAttribute('data-eyebrow')).toBe('丽娃夜读');
    expect(article?.getAttribute('data-palette')).toContain('#5b2333');
    expect(parsed.querySelector('section[data-xiumi-group="lead_note"]')).not.toBeNull();
    expect(parsed.querySelector('section[data-xiumi-group="colophon"]')).not.toBeNull();
  });

  it('executes layout tool in runAgentLoop using Blueprint JSON output without fallbackReason', async () => {
    const doc = makeRichDocument();
    const session = createEditorialSession('bp-loop');
    const promptText = '按东方节气画报风帮我排版大雪推文';
    session.evidence.push({
      id: 'm1',
      revision: 1,
      text: promptText,
      contentHash: hashText(promptText),
      kind: 'editor_message',
      provenance: { messageId: 'm1' },
      context: { scenario: 'real' },
    });
    session.candidate = parseDraftArtifact(
      JSON.stringify({ title: doc.title, bodyMarkdown: doc.bodyMarkdown }),
      { id: 'candidate', revision: 1 },
    ).artifact!;
    session.phase = 'writing';

    const bStep1 = findBlockId(doc, '第一站');
    const bStep2 = findBlockId(doc, '第二站');
    const bStep3 = findBlockId(doc, '第三站');

    const bpJson = parseLayoutBlueprintJson(
      JSON.stringify({
        rationale: '大雪主题采用青瓷微白纸底配松青主色，将三点校园贴士组织为暖心卡片。',
        archetype: 'solar_poetic',
        eyebrow: '二十四节气 · 大雪',
        sectionStyle: 'centered_rule',
        colophonStyle: 'seal_card',
        palette: { primary: '#1f4e43', accent: '#b88b4a', paperBg: '#f8faf8' },
        groups: [
          { kind: 'lead_note', blockIds: [doc.blocks[0].id] },
          { kind: 'info_box', blockIds: [bStep1, bStep2, bStep3], label: '校园暖冬贴士' },
        ],
      }),
    );
    expect(bpJson).not.toBeNull();

    let generic = 0;
    const outcome = await runAgentLoop({
      session,
      signal: new AbortController().signal,
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(
            '```json\n' +
              JSON.stringify({
                rationale: '大雪主题采用青瓷微白纸底配松青主色，将三点校园贴士组织为暖心卡片。',
                archetype: 'solar_poetic',
                eyebrow: '二十四节气 · 大雪',
                sectionStyle: 'centered_rule',
                colophonStyle: 'seal_card',
                palette: { primary: '#1f4e43', accent: '#b88b4a', paperBg: '#f8faf8' },
                groups: [
                  { kind: 'lead_note', blockIds: [doc.blocks[0].id] },
                  { kind: 'info_box', blockIds: [bStep1, bStep2, bStep3], label: '校园暖冬贴士' },
                ],
              }) +
              '\n```',
          );
        }
        generic++;
        if (generic === 1) {
          return execTools(
            request,
            streamResult('我来为你采用东方节气画报风编排这期大雪推文。', [
              {
                index: 0,
                id: 'layout-bp-1',
                name: 'layout',
                arguments: JSON.stringify({ archetype: 'solar_poetic', style: '东方节气画报风' }),
                parsedArguments: { archetype: 'solar_poetic', style: '东方节气画报风' },
                status: 'ready',
              },
            ]),
          );
        }
        return streamResult('已完成东方节气画报风排版。');
      },
    });

    expect(outcome.type).toBe('draft');
    expect(outcome.session.layout?.themeId).toBe('free-html');
    expect(outcome.session.layout?.fallbackReason).toBeUndefined();
    expect(outcome.session.layout?.html).toContain('data-archetype="solar_poetic"');
    expect(outcome.session.layout?.html).toContain('data-xiumi-group="info_box"');
    expect(outcome.session.layout?.html).toContain('data-xiumi-group="colophon"');
    expect(outcome.session.layout?.html).not.toContain('data-xiumi-comp="hero-pictorial"');
    expect(outcome.session.layout?.html).not.toContain('data-xiumi-role="h2-pictorial"');
  });

  it('omits legacy cartoon sticker bars by default (even when previousHtml had trio/badge_split) and renders bespoke sanitized SVGs cleanly', () => {
    const doc = makeRichDocument();
    const legacyPrevious = '<article data-hero-mode="trio" data-section-mode="badge_split" data-stickers="branch,teacup,mitten"><h1>旧标题</h1></article>';

    const snowHeroSvg = '<svg viewBox="0 0 320 44"><line x1="24" y1="22" x2="132" y2="22" stroke="#24465e" stroke-width="1"/><path d="M160 8 L160 36 M148 15 L172 29 M172 15 L148 29" stroke="#b88446" stroke-width="1.2" fill="none"/><line x1="188" y1="22" x2="296" y2="22" stroke="#24465e" stroke-width="1"/><script>alert(1)</script><text x="10" y="10">badText</text></svg>';
    const h2OrnamentSvg = '<svg viewBox="0 0 64 14"><line x1="0" y1="7" x2="24" y2="7" stroke="#24465e" stroke-width="1"/><circle cx="32" cy="7" r="2.2" fill="#b88446"/><line x1="40" y1="7" x2="64" y2="7" stroke="#24465e" stroke-width="1"/></svg>';
    const colophonSvg = '<svg viewBox="0 0 80 16"><line x1="8" y1="8" x2="32" y2="8" stroke="#9f7a3d" stroke-width="1"/><circle cx="40" cy="8" r="2" fill="#24465e"/><line x1="48" y1="8" x2="72" y2="8" stroke="#9f7a3d" stroke-width="1"/></svg>';

    // Check sanitizer strips <script>, <text>, onclick, and url(#grad)
    const dirtySanitized = sanitizeCustomDecorSvg(
      '<svg viewBox="0 0 100 20" onclick="evil()"><defs><linearGradient id="g"></linearGradient></defs><path d="M0 10 L100 10" stroke="url(#g)" onclick="evil()"/><text>leak</text></svg>',
      { maxWidth: 200, maxHeight: 40, role: 'blueprint-hero-svg' },
    );
    expect(dirtySanitized).not.toBeNull();
    expect(dirtySanitized).not.toContain('script');
    expect(dirtySanitized).not.toContain('onclick');
    expect(dirtySanitized).not.toContain('url(');
    expect(dirtySanitized).not.toContain('leak');

    const bp: EditorialLayoutBlueprint = {
      archetype: 'solar_poetic',
      chapterCards: false,
      heroArtSvg: snowHeroSvg,
      colophonOrnamentSvg: colophonSvg,
      sectionHeader: {
        layout: 'stacked_center',
        numbering: 'decimal',
        ornamentSvg: h2OrnamentSvg,
        kickerPrefix: 'CHAPTER',
      },
    };

    const stamp = createFreeLayoutStamp('<article></article>', doc, {
      previousHtml: legacyPrevious,
      blueprint: bp,
    });

    expect(xiumiViolations(stamp.layout.html)).toEqual([]);
    expect(stamp.stats.contentRetention).toBe(1);
    expect(stamp.layout.html).not.toContain('alert(1)');
    expect(stamp.layout.html).not.toContain('badText');
    expect(stamp.layout.html).not.toContain('data-xiumi-comp="hero-pictorial"');
    expect(stamp.layout.html).not.toContain('data-xiumi-role="h2-pictorial"');

    const parsed = new DOMParser().parseFromString(stamp.layout.html, 'text/html');
    expect(parsed.querySelector('svg[data-xiumi-role="blueprint-hero-svg"]')).not.toBeNull();
    expect(parsed.querySelectorAll('svg[data-xiumi-role="blueprint-h2-ornament"]').length).toBe(2);
    expect(parsed.querySelector('svg[data-xiumi-role="blueprint-colophon-svg"]')).not.toBeNull();

    // Smart section numbering skips explicit `壹 · 冬日书香` prefix while numbering plain headings cleanly
    expect(formatSectionNumber(1, 'decimal', '## 壹 · 冬日书香')).toBeNull();
    expect(formatSectionNumber(1, 'decimal', '## 一、活动背景')).toBeNull();
    expect(formatSectionNumber(1, 'decimal', '## 窗外雪落无声')).toBe('01');
    expect(formatSectionNumber(2, 'roman', '## 案头茶烟微暖')).toBe('II');

    // Round-trip preserves bespoke hero & H2 & colophon SVGs
    const roundTrip = createFreeLayoutStamp(stamp.layout.html, doc, { previousHtml: stamp.layout.html });
    expect(xiumiViolations(roundTrip.layout.html)).toEqual([]);
    expect(roundTrip.stats.contentRetention).toBe(1);
    const rtDom = new DOMParser().parseFromString(roundTrip.layout.html, 'text/html');
    expect(rtDom.querySelector('svg[data-xiumi-role="blueprint-hero-svg"]')).not.toBeNull();
    expect(rtDom.querySelectorAll('svg[data-xiumi-role="blueprint-h2-ornament"]').length).toBe(2);
    expect(rtDom.querySelector('svg[data-xiumi-role="blueprint-colophon-svg"]')).not.toBeNull();

    // All 6 section header layouts produce valid Xiumi HTML & 100% retention
    const layouts: SectionHeaderLayout[] = [
      'inline_left',
      'stacked_left',
      'stacked_center',
      'split_rule',
      'boxed_minimal',
      'editorial_underline',
    ];
    for (const layout of layouts) {
      const s = createFreeLayoutStamp('<article></article>', doc, {
        blueprint: {
          archetype: 'editorial_essay',
          chapterCards: false,
          sectionHeader: { layout, numbering: 'roman', ornamentSvg: h2OrnamentSvg },
        },
      });
      expect(xiumiViolations(s.layout.html)).toEqual([]);
      expect(s.stats.contentRetention).toBe(1);
    }
  });

  it('renders colored outer canvas + floating pure-white chapter cards, prose indent, poetic center, bold China red, Markdown tables, and canvas sign-off', () => {
    const title = '文科大楼公共空间使用指南';
    const body = [
      '2026年11月26日，**教育学部**“创客说”空间使用指南正式发布，帮助同学们高效预约文科大楼公共研讨室。',
      '## 一、公共空间一览表',
      '| 教室类型 | 教室地点 | 人数上限 |',
      '| --- | --- | --- |',
      '| 公共研讨室 | 文科楼 104 | 40 |',
      '| 阅览室 | 文科楼 412 | 30 |',
      '## 二、如何预约',
      '第一步：登录通达 OA 系统并选择对应时段与房间。',
      '请同学们在课余时间合理规划学习空间，保持室内安静整洁。',
      '教育学部团委宣传媒体部',
      '文案｜',
      '排版｜',
      '指导教师｜',
    ].join('\n\n');
    const artifact = parseDraftArtifact(JSON.stringify({ title, bodyMarkdown: body }), { id: 'cand-tbl', revision: 1 }).artifact!;
    const s0 = createEditorialSession('tbl-doc');
    s0.candidate = artifact;
    const doc = makePublicDocument(s0).document!;

    const stamp = createFreeLayoutStamp('<article></article>', doc, {
      blueprint: {
        archetype: 'modern_brief',
        canvasMode: 'soft',
        bodyRhythm: 'prose_indent',
        chapterCards: true,
        palette: { paperBg: '#f5f5f0', primary: '#264b6e', accent: '#d4882a' },
      },
    });
    expect(xiumiViolations(stamp.layout.html)).toEqual([]);
    expect(stamp.stats.contentRetention).toBe(1);

    const parsed = new DOMParser().parseFromString(stamp.layout.html, 'text/html');
    const article = parsed.querySelector<HTMLElement>('article');
    expect(article?.style.getPropertyValue('background-color')).toBeTruthy();

    // Exact 1:1 block count including <tr> table rows
    expect([...parsed.querySelectorAll('[data-editorial-block]')].map(e => e.getAttribute('data-editorial-block'))).toEqual(
      doc.blocks.map(b => b.id),
    );

    // Chapter pure-white cards exist and wrap table & prose cleanly
    const whiteCards = [...parsed.querySelectorAll<HTMLElement>('section[data-xiumi-chapter-card="true"]')];
    expect(whiteCards.length).toBeGreaterThanOrEqual(2);
    expect(whiteCards[0].style.getPropertyValue('background-color')).toBe('rgb(255, 255, 255)');
    expect(parsed.querySelector('section[data-xiumi-chapter-card="true"] table thead th')?.textContent).toBe('教室类型');

    // Theme-colored bold emphasis without yellow highlighter
    const strongEl = parsed.querySelector<HTMLElement>('strong');
    expect(strongEl?.style.getPropertyValue('background-image')).toBe('');

    // Trailing 4-line colophon is OUTSIDE white cards directly on the colored outer canvas
    const colophon = parsed.querySelector('article > section[data-xiumi-group="colophon"]');
    expect(colophon).not.toBeNull();
    expect(colophon?.closest('section[data-xiumi-chapter-card="true"]')).toBeNull();
    expect([...(colophon?.querySelectorAll('[data-editorial-block]') ?? [])].map(e => e.textContent)).toEqual([
      '教育学部团委宣传媒体部',
      '文案｜',
      '排版｜',
      '指导教师｜',
    ]);

    // Bold China-red festive canvas + poetic center rhythm
    const redStamp = createFreeLayoutStamp('<article></article>', makeRichDocument(), {
      blueprint: {
        archetype: 'editorial_essay',
        canvasMode: 'bold',
        bodyRhythm: 'poetic_center',
        chapterCards: true,
        palette: { paperBg: '#c41e22', primary: '#9a1418', accent: '#e8b954' },
      },
    });
    expect(xiumiViolations(redStamp.layout.html)).toEqual([]);
    expect(redStamp.stats.contentRetention).toBe(1);
    const redDom = new DOMParser().parseFromString(redStamp.layout.html, 'text/html');
    expect(redDom.querySelector<HTMLElement>('article > h1')?.style.getPropertyValue('color')).toBe('rgb(255, 255, 255)');
  });

  it('generates parallel AI art in runAgentLoop, registers sessionImages, supports selective redraw, and degrades gracefully on image timeout', async () => {
    const TINY_PNG =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const doc = makeRichDocument();
    const session = createEditorialSession('ai-art-loop');
    const promptText = '按大雪节气画报风帮我做AI生图排版';
    session.evidence.push({
      id: 'm-art',
      revision: 1,
      text: promptText,
      contentHash: hashText(promptText),
      kind: 'editor_message',
      provenance: { messageId: 'm-art' },
      context: { scenario: 'real' },
    });
    session.candidate = parseDraftArtifact(
      JSON.stringify({ title: doc.title, bodyMarkdown: doc.bodyMarkdown }),
      { id: 'candidate', revision: 1 },
    ).artifact!;
    session.phase = 'writing';

    const generatedPrompts: string[] = [];
    const MOCK_SLOTS = [
      TINY_PNG,
      'https://chat.ecnu.edu.cn/mock-section.png',
      'https://chat.ecnu.edu.cn/mock-transition.png',
    ];
    let generic = 0;
    const outcome = await runAgentLoop({
      session,
      signal: new AbortController().signal,
      generateLayoutImage: async p => {
        const idx = generatedPrompts.length;
        generatedPrompts.push(p);
        return MOCK_SLOTS[idx % MOCK_SLOTS.length];
      },
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(
            JSON.stringify({
              rationale: '大雪暖灯画报，淡青画布配纯白大卡，柔和居中水彩笔触压字。',
              archetype: 'solar_poetic',
              canvasMode: 'soft',
              bodyRhythm: 'poetic_center',
              chapterCards: true,
              sectionHeaderMode: 'brush_overlay',
              palette: { primary: '#235c45', accent: '#b88b4a', paperBg: '#f1f8f3' },
              artPrompts: {
                heroPrompt: 'Soft watercolor winter campus night snow lantern banner, strictly no text',
                sectionPrompt: 'Pale sage watercolor brushstroke ribbon, strictly no text',
                transitionPrompt: 'Delicate falling snow twigs divider, strictly no text',
              },
            }),
          );
        }
        generic++;
        if (generic === 1) {
          return execTools(
            request,
            streamResult('正在调配画布配色并并行生成大雪插画。', [
              {
                index: 0,
                id: 'layout-ai-1',
                name: 'layout',
                arguments: JSON.stringify({ archetype: 'solar_poetic', style: '大雪节气画报' }),
                parsedArguments: { archetype: 'solar_poetic', style: '大雪节气画报' },
                status: 'ready',
              },
            ]),
          );
        }
        return streamResult('已完成 AI 实景画报排版。');
      },
    });

    expect(generatedPrompts).toHaveLength(3);
    expect(outcome.type).toBe('draft');
    const html = outcome.session.layout?.html ?? '';
    expect(xiumiViolations(html)).toEqual([]);
    expect(html).toContain('data-xiumi-role="blueprint-hero-img"');
    expect(html).toContain('data-xiumi-role="blueprint-section-img"');
    expect(html).toContain('data-xiumi-role="blueprint-transition-img"');
    expect(html).toContain('data-xiumi-chapter-card="true"');
    expect((outcome.session.sessionImages ?? []).length).toBeGreaterThanOrEqual(3);

    // Round-trip keeps AI art images intact
    const rt = createFreeLayoutStamp(html, doc, { previousHtml: html });
    expect(rt.layout.html).toContain('data-xiumi-role="blueprint-hero-img"');
    expect(rt.layout.html).toContain('data-xiumi-role="blueprint-section-img"');

    // Selective single-image redraw keeps section & removes transition
    const redrawn = await generateLayoutArtBundle({
      prompts: {
        heroPrompt: 'New hero illustration',
        artActions: { hero: 'generate', section: 'keep', transition: 'remove' },
      },
      previousArt: {
        hero: { src: TINY_PNG, sampledEdgeHex: '#f1f8f3' },
        section: { src: 'https://chat.ecnu.edu.cn/sec.png', sampledEdgeHex: '#f1f8f3' },
        transition: { src: 'https://chat.ecnu.edu.cn/tr.png', sampledEdgeHex: '#f1f8f3' },
      },
      targetCanvasHex: '#f1f8f3',
      generateImage: async () => 'https://chat.ecnu.edu.cn/new-hero.png',
    });
    expect(redrawn.hero?.src).toBe('https://chat.ecnu.edu.cn/new-hero.png');
    expect(redrawn.section?.src).toBe('https://chat.ecnu.edu.cn/sec.png');
    expect(redrawn.transition).toBeUndefined();

    // Graceful degradation when image API returns null (timeout/error)
    const fallbackBundle = await generateLayoutArtBundle({
      prompts: { heroPrompt: 'Should timeout cleanly' },
      targetCanvasHex: '#f1f8f3',
      generateImage: async () => null,
    });
    expect(fallbackBundle).toEqual({});
  });

  it('enforces justify + 2em indent on paragraphs, single-line centering gate with !/? preserved, Plan B punctuation cleanup, and non-adjacent decor images', async () => {
    const TINY_PNG =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    const title = '新年家书 | 灯火可亲';
    const body = [
      '新年的动人之处，往往不在烟花，而在这些被轻轻记住的小事。',
      '## 一、灯火可亲。',
      '愿你新岁平安，',
      '新年好！',
      '记得回家吗？',
      '## 二、春山可望',
      '走过丽娃河畔的小路时，风里还带着春天的气息，让人心里觉得踏实又温暖。',
      '教育学部团委宣传媒体部',
      '文案｜',
      '排版｜',
      '指导教师｜',
    ].join('\n\n');

    const session = createEditorialSession('typo-gate-test');
    const promptText = '按温馨画报风重新排版，居中短句用诗意节奏';
    session.evidence.push({
      id: 'm-typo',
      revision: 1,
      text: promptText,
      contentHash: hashText(promptText),
      kind: 'editor_message',
      provenance: { messageId: 'm-typo' },
      context: { scenario: 'real' },
    });
    session.candidate = parseDraftArtifact(JSON.stringify({ title, bodyMarkdown: body }), { id: 'candidate', revision: 1 }).artifact!;
    session.phase = 'writing';

    const MOCK_SLOTS = [
      TINY_PNG,
      'https://chat.ecnu.edu.cn/mock-sec-Ribbon.png',
      'https://chat.ecnu.edu.cn/mock-trans-Closing.png',
    ];
    let slotIdx = 0;
    let generic = 0;

    const outcome = await runAgentLoop({
      session,
      signal: new AbortController().signal,
      generateLayoutImage: async () => MOCK_SLOTS[slotIdx++ % MOCK_SLOTS.length],
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(
            JSON.stringify({
              rationale: '暖杏氛围画布配纯白大卡，短句单行居中，长段两端对齐首行缩进。',
              archetype: 'solar_poetic',
              canvasMode: 'soft',
              bodyRhythm: 'poetic_center',
              chapterCards: true,
              sectionHeaderMode: 'art_above_capsule',
              palette: { primary: '#8c3b1b', accent: '#d4882a', paperBg: '#fdf6eb' },
              artPrompts: {
                heroPrompt: 'Warm lantern illustration banner, strictly no text',
                sectionPrompt: 'Warm terracotta watercolor brushstroke ribbon, strictly no text',
                transitionPrompt: 'Gentle floating lanterns divider, strictly no text',
              },
            }),
          );
        }
        generic++;
        if (generic === 1) {
          return execTools(
            request,
            streamResult('正在按新规范为您排版。', [
              {
                index: 0,
                id: 'layout-typo-1',
                name: 'layout',
                arguments: JSON.stringify({ archetype: 'solar_poetic', style: '温馨画报风' }),
                parsedArguments: { archetype: 'solar_poetic', style: '温馨画报风' },
                status: 'ready',
              },
            ]),
          );
        }
        return streamResult('已完成排版并完成自检。');
      },
    });

    expect(outcome.type).toBe('draft');
    const html = outcome.session.layout?.html ?? '';
    expect(xiumiViolations(html)).toEqual([]);

    // Plan B stripped trailing `。` on centered heading & trailing `，` on short centered line, while preserving `！` and `？`
    expect(outcome.session.candidate?.bodyMarkdown).toContain('## 一、灯火可亲');
    expect(outcome.session.candidate?.bodyMarkdown).not.toContain('## 一、灯火可亲。');
    expect(outcome.session.candidate?.bodyMarkdown).toContain('愿你新岁平安');
    expect(outcome.session.candidate?.bodyMarkdown).not.toContain('愿你新岁平安，');
    expect(outcome.session.candidate?.bodyMarkdown).toContain('新年好！');
    expect(outcome.session.candidate?.bodyMarkdown).toContain('记得回家吗？');

    const dom = new DOMParser().parseFromString(html, 'text/html');
    const article = dom.querySelector('article')!;

    // Long narrative paragraphs are downgraded from poetic_center -> justify + 2em indent
    const pEls = [...article.querySelectorAll<HTMLElement>('p[data-editorial-block]')];
    const longLeadP = pEls.find(el => (el.textContent ?? '').includes('新年的动人之处'))!;
    expect(longLeadP.style.getPropertyValue('text-align')).toBe('justify');
    expect(longLeadP.style.getPropertyValue('text-indent')).toBe('2em');

    // Short centered lines stay centered
    const wishP = pEls.find(el => (el.textContent ?? '').includes('愿你新岁平安'))!;
    expect(wishP.style.getPropertyValue('text-align')).toBe('center');
    const newYearP = pEls.find(el => (el.textContent ?? '').includes('新年好！'))!;
    expect(newYearP.style.getPropertyValue('text-align')).toBe('center');
    const homeP = pEls.find(el => (el.textContent ?? '').includes('记得回家吗？'))!;
    expect(homeP.style.getPropertyValue('text-align')).toBe('center');

    // Transition image and section image are NEVER adjacent
    const children = [...article.children];
    for (let i = 1; i < children.length; i++) {
      const prevDecor = children[i - 1].hasAttribute('data-xiumi-decor') && Boolean(children[i - 1].querySelector('img, svg'));
      const currDecor = children[i].hasAttribute('data-xiumi-decor') && Boolean(children[i].querySelector('img, svg'));
      expect(prevDecor && currDecor).toBe(false);
    }

    const latestDoc = makePublicDocument(outcome.session).document!;
    const finalAudit = auditRenderedLayoutDom(html, latestDoc);
    expect(finalAudit.passed).toBe(true);
    expect(finalAudit.issues.filter(i => i.severity === 'error')).toEqual([]);

    // Verify tool payload carries selfCheck summary
    const layoutEnd = outcome.session.lastRun?.timeline?.find(
      e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'layout',
    );
    const layoutPayload = layoutEnd?.payload as {
      payload?: {
        selfCheck?: { passed?: boolean; autoFixed?: string[] };
        artPrompts?: { heroPrompt?: string; sectionPrompt?: string; transitionPrompt?: string };
      };
    };
    expect(layoutPayload?.payload?.selfCheck?.passed).toBe(true);
    expect((layoutPayload?.payload?.selfCheck?.autoFixed ?? []).length).toBeGreaterThanOrEqual(1);
    expect(layoutPayload?.payload?.artPrompts?.heroPrompt).toContain('Warm lantern');
    expect(layoutPayload?.payload?.artPrompts?.sectionPrompt).toContain('Warm terracotta');
    expect(layoutPayload?.payload?.artPrompts?.transitionPrompt).toContain('Gentle floating');

    // Synthetic double-banner check: auditRenderedLayoutDom detects & repairRenderedLayoutDom removes adjacent decor
    const brokenHtml = html.replace(
      'data-xiumi-comp="blueprint-section-img"',
      'data-xiumi-comp="blueprint-transition-img"><img data-xiumi-decor="true" src="https://chat.ecnu.edu.cn/dup.png" alt="" /></section><section data-xiumi-decor="true" data-xiumi-comp="blueprint-section-img"',
    );
    const brokenAudit = auditRenderedLayoutDom(brokenHtml, latestDoc);
    expect(brokenAudit.passed).toBe(false);
    expect(brokenAudit.issues.some(i => i.rule === 'adjacent_decor_images')).toBe(true);
    const fixed = repairRenderedLayoutDom(brokenHtml, latestDoc);
    expect(fixed.autoFixed.length).toBeGreaterThanOrEqual(1);
    expect(auditRenderedLayoutDom(fixed.html, latestDoc).passed).toBe(true);
    expect(xiumiViolations(fixed.html)).toEqual([]);
  });

  describe('AbortSignal propagation in layoutArtGen', () => {
    afterEach(() => {
      saveUserApiKey('');
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    it('aborts fetchRawGeneratedImage promptly without waiting for the 20s timeout', async () => {
      const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      }));
      vi.stubGlobal('fetch', fetchMock);
      saveUserApiKey('test-only');

      const controller = new AbortController();
      const startedAt = Date.now();
      const pending = fetchRawGeneratedImage('Warm lantern illustration', '1280x720', 20_000, controller.signal);
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
      controller.abort();

      const result = await pending;
      expect(result).toBeNull();
      expect(Date.now() - startedAt).toBeLessThan(1000);
      expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);

      // Already-aborted signal returns null immediately without calling fetch
      fetchMock.mockClear();
      expect(await fetchRawGeneratedImage('Warm lantern illustration', '1280x720', 20_000, controller.signal)).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('aborts generateLayoutArtBundle promptly and skips Canvas processing', async () => {
      const createElementSpy = vi.spyOn(document, 'createElement');
      const controller = new AbortController();
      const startedAt = Date.now();

      const pending = generateLayoutArtBundle({
        prompts: {
          heroPrompt: 'Hero banner',
          sectionPrompt: 'Section ribbon',
        },
        targetCanvasHex: '#f1f8f3',
        signal: controller.signal,
        generateImage: (_prompt, _size, sig) => new Promise(resolve => {
          // Even if a generator resolves after abort, Canvas must not run
          sig?.addEventListener('abort', () => resolve('data:image/png;base64,AAAA'), { once: true });
        }),
      });
      setTimeout(() => controller.abort(), 15);

      const bundle = await pending;
      expect(bundle).toEqual({});
      expect(Date.now() - startedAt).toBeLessThan(1000);
      expect(createElementSpy).not.toHaveBeenCalledWith('canvas');
    });
  });

  it('drops duplicate group labels & redundant full-chapter nested cards, and flags/repairs duplicate_group_label in DOM self-check', () => {
    const doc = makeRichDocument();
    const bLib = findBlockId(doc, '晚上八点的图书馆');
    const bCorridor = findBlockId(doc, '走过文科大楼连廊');
    const bKettle = findBlockId(doc, '教室后排的热水壶');
    const bQuote = findBlockId(doc, '教天地人事');

    // 1. Redundant full-chapter `card` under `chapterCards: true` is dropped entirely
    const resolvedFullCard = resolveAndSanitizeBlueprint(
      {
        archetype: 'editorial_essay',
        chapterCards: true,
        groups: [
          { kind: 'card', blockIds: [bLib, bCorridor, bKettle, bQuote], label: '冬日书香' },
        ],
      },
      doc,
    );
    expect(resolvedFullCard.groups.filter(g => g.kind !== 'colophon')).toEqual([]);

    // 2. Partial group (`info_box`) whose label duplicates preceding H2 keeps the box but strips the duplicate label
    const resolvedDupLabel = resolveAndSanitizeBlueprint(
      {
        archetype: 'editorial_essay',
        chapterCards: true,
        groups: [
          { kind: 'info_box', blockIds: [bLib, bCorridor], label: '壹 · 冬日书香' },
        ],
      },
      doc,
    );
    const partialBox = resolvedDupLabel.groups.find(g => g.kind === 'info_box');
    expect(partialBox).toBeDefined();
    expect(partialBox?.label).toBeUndefined();

    const stamp = createFreeLayoutStamp('<article></article>', doc, {
      blueprint: {
        archetype: 'editorial_essay',
        chapterCards: true,
        groups: [{ kind: 'info_box', blockIds: [bLib, bCorridor], label: '冬日书香' }],
      },
    });
    expect(stamp.layout.html).not.toContain('data-group-label="冬日书香"');

    // 3. DOM self-check detects & repairs a synthetic duplicate group label cleanly
    const syntheticDupHtml = stamp.layout.html
      .replace('data-xiumi-group="info_box"', 'data-xiumi-group="info_box" data-group-label="冬日书香"')
      .replace(
        /(<section[^>]*data-xiumi-group="info_box"[^>]*>)/,
        '$1<p data-xiumi-decor="true" aria-hidden="true" contenteditable="false" style="margin: 0 0 10px 0;">冬日书香</p>',
      );
    const brokenAudit = auditRenderedLayoutDom(syntheticDupHtml, doc);
    expect(brokenAudit.passed).toBe(false);
    expect(brokenAudit.issues.some(i => i.rule === 'duplicate_group_label')).toBe(true);

    const fixed = repairRenderedLayoutDom(syntheticDupHtml, doc);
    expect(fixed.autoFixed.some(msg => msg.includes('重复'))).toBe(true);
    expect(auditRenderedLayoutDom(fixed.html, doc).passed).toBe(true);
    expect(xiumiViolations(fixed.html)).toEqual([]);
  });
});
