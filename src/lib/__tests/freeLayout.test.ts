import { describe, expect, it } from 'vitest';
import { createFreeLayoutStamp } from '../freeLayout';
import { artifactContentHash, hashText, createEditorialSession, currentInputKey } from '../editorialTypes';
import { parseContentBlocks, parseDraftArtifact } from '../editorialDocument';
import { xiumiViolations } from '../xiumiHtml';
import { validateAcceptance } from '../editorialAcceptance';
import { runEditorialController, type EditorialModelPort } from '../editorialController';

function document(title = '标题', text = '第一段正文。\n第二段正文。') {
  return { title, bodyMarkdown: text, blocks: parseContentBlocks(text), assets: [], contentHash: artifactContentHash(title, text) };
}
function readySession() {
  const session = createEditorialSession('free-layout');
  session.activeRunId = 'r';
  const text = 'Write a public article.';
  session.evidence = [{ id: 'e', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm' }, context: { scenario: 'real' } }];
  const refs = [{ evidenceId: 'e', revision: 1, start: 0, end: text.length, quote: text }];
  session.task = { ...session.task, revision: 1, objective: 'Public article', intents: ['inform'], coverage: { status: 'validated', refs }, criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] };
  session.candidate = parseDraftArtifact(JSON.stringify({ title: 'Public title', bodyMarkdown: 'Public body.' }), { id: 'candidate', revision: 1 }).artifact!;
  session.review = { inputKey: currentInputKey(session), issues: [], blocking: [], notes: [] };
  return session;
}

describe('deterministic free HTML layout', () => {
  it('removes XSS and unsupported styles without changing any source text', () => {
    const source = document();
    const result = createFreeLayoutStamp('<article onclick="alert(1)"><h1>标题</h1><script>alert(2)</script><p style="position:fixed;color:red">第一段正文。</p><p>第二段正文。</p></article>', source);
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
    const source = { title: s.candidate!.title, bodyMarkdown: s.candidate!.bodyMarkdown, blocks: s.candidate!.blocks, assets: [], contentHash: s.candidate!.contentHash };
    const stamp = createFreeLayoutStamp(`<article><h1>${source.title}</h1>${source.blocks.map(() => '<p>模型擅自改写</p>').join('')}</article>`, source).layout;
    s.layout = stamp;
    expect(stamp.contentHash).toBe(s.candidate!.contentHash);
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
        const doc = data.document as ReturnType<typeof document>;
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
    const source = document();
    const result = createFreeLayoutStamp(`<article><h1>标题</h1><img data-editorial-block="${source.blocks[0].id}" src="https://attacker.example/pixel.png"><p>第二段正文。</p></article>`, source);
    expect(result.stats.rawContentRetention).toBeLessThan(1);
    expect(result.stats.rawWhitelistPassed).toBe(false);
    expect(result.stats.contentRetention).toBe(1);
    expect(result.layout.html).toContain(`<p data-editorial-block="${source.blocks[0].id}">第一段正文。</p>`);
    expect(result.layout.html).not.toContain('<img');
  });

  it('removes CSS image-set resources and reports raw versus post metrics', () => {
    const source = document();
    const result = createFreeLayoutStamp('<article><h1>标题</h1><p style="background-image:image-set(https://attacker.example/x.png 1x)">第一段正文。</p><p>第二段正文。</p></article>', source);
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
});
