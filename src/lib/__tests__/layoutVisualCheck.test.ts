import { describe, expect, it, vi } from 'vitest';
import { runAgentLoop } from '../agentLoop';
import { parseDraftArtifact } from '../editorialDocument';
import { createEditorialSession, hashText } from '../editorialTypes';
import {
  buildArticleSnapshotSvg,
  computeSliceOffsets,
  parseVisualSelfCheckResult,
} from '../layoutVisualCheck';
import type { StreamChatContentPart, StreamChatRequest, StreamChatResult, StreamToolCall } from '../streamChat';
import { xiumiViolations } from '../xiumiHtml';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const FAKE_JPEG_SLICE = 'data:image/jpeg;base64,' + 'A'.repeat(2000);

function streamResult(text: string, toolCalls: StreamToolCall[] = []): StreamChatResult {
  return {
    callId: 'mock',
    text,
    toolCalls,
    usage: null,
    latencyMs: 5,
    firstTokenMs: 1,
    finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    modelName: 'ecnu-max',
  };
}

async function execTools(request: StreamChatRequest, result: StreamChatResult): Promise<StreamChatResult> {
  if (request.executeTool) {
    for (const call of result.toolCalls) {
      await request.executeTool(call);
    }
  }
  return result;
}

function makeLayoutSession(id: string, bodyLines?: string[]) {
  const title = '暖冬校园 | 灯火夜归人';
  const body = (bodyLines ?? [
    '冬夜十点的丽娃河畔风势微凉，图书馆自习室却依然亮着温柔的灯光。',
    '## 一、微光序曲',
    '新年好！',
    '愿你新岁平安',
    '## 二、校园贴士',
    '记得顺手带一件厚外套出门，夜晚连廊风大，注意防寒保暖。',
    '教育学部团委宣传媒体部',
    '文案｜',
    '排版｜',
    '指导教师｜',
  ]).join('\n\n');
  const session = createEditorialSession(id);
  const promptText = '请用温馨画报风重新排版';
  session.evidence.push({
    id: `m-${id}`,
    revision: 1,
    text: promptText,
    contentHash: hashText(promptText),
    kind: 'editor_message',
    provenance: { messageId: `m-${id}` },
    context: { scenario: 'real' },
  });
  session.candidate = parseDraftArtifact(JSON.stringify({ title, bodyMarkdown: body }), { id: 'candidate', revision: 1 }).artifact!;
  session.phase = 'writing';
  return session;
}

describe('layoutVisualCheck unit helpers', () => {
  it('computes 1, 2, or 3 viewport slices cleanly by article height', () => {
    expect(computeSliceOffsets(720, 840, 3)).toEqual([{ y: 0, height: 720, label: '全文预览' }]);

    const two = computeSliceOffsets(1500, 840, 3);
    expect(two).toHaveLength(2);
    expect(two[0].y).toBe(0);
    expect(two[1].y).toBe(660);

    const three = computeSliceOffsets(2800, 840, 3);
    expect(three).toHaveLength(3);
    expect(three.map(s => s.y)).toEqual([0, 980, 1960]);
    expect(three.map(s => s.label)).toEqual(['顶部刊头与首章', '中段章节与卡片', '底部正文与落款']);
  });

  it('builds safe SVG foreignObject preserving data:image URLs and replacing external img URLs', () => {
    const doc = new DOMParser().parseFromString(
      `<article><img src="${TINY_PNG}" alt="art" /><img src="https://example.com/photo.jpg" alt="ext" /><p>正文段落</p></article>`,
      'text/html',
    );
    const article = doc.querySelector('article')!;
    const svg = buildArticleSnapshotSvg(article, 375, 920);
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg" width="375" height="920">');
    expect(svg).toContain('<foreignObject');
    expect(svg).toContain(TINY_PNG);
    expect(svg).not.toContain('https://example.com/photo.jpg');
    expect(svg).toContain('data:image/svg+xml;charset=utf-8,');
  });

  it('parses fenced or plain visual self-check JSON and caps fixPlan safely', () => {
    const fenced = '```json\n' + JSON.stringify({
      passed: false,
      score: 112,
      summary: '章节插画出现重复丝带和乱码文字，已建议重绘并降级标题栏。',
      issues: [
        { severity: 'error', area: 'section', description: '章节饰条又是卷曲丝带且带乱码字母' },
        { severity: 'warning', area: 'unknown_zone', description: '页边距略紧' },
      ],
      fixPlan: {
        removeArt: ['transition', 'transition', 'invalid_slot'],
        regenerateArt: [
          { slot: 'section', improvedPrompt: 'Minimal botanical snow branch divider on cream paper' },
          { slot: 'section', improvedPrompt: 'Duplicate slot should be ignored' },
          { slot: 'hero', improvedPrompt: 'Warm lantern campus scene' },
          { slot: 'transition', improvedPrompt: 'Should be capped at 2 items' },
        ],
        switchSectionHeaderMode: 'capsule',
        switchBodyRhythm: 'prose_indent',
      },
    }) + '\n```';

    const parsed = parseVisualSelfCheckResult(fenced);
    expect(parsed).not.toBeNull();
    expect(parsed?.passed).toBe(false);
    expect(parsed?.score).toBe(100);
    expect(parsed?.issues).toHaveLength(2);
    expect(parsed?.issues[1].area).toBe('layout');
    expect(parsed?.fixPlan?.removeArt).toEqual(['transition']);
    expect(parsed?.fixPlan?.regenerateArt).toHaveLength(2);
    expect(parsed?.fixPlan?.regenerateArt?.map(r => r.slot)).toEqual(['section', 'hero']);
    expect(parsed?.fixPlan?.switchSectionHeaderMode).toBe('capsule');
    expect(parsed?.fixPlan?.switchBodyRhythm).toBe('prose_indent');

    expect(parseVisualSelfCheckResult('not json at all')).toBeNull();
  });
});

describe('post-layout visual screenshot self-check loop', () => {
  it('captures rendered screenshots and passes image_url parts through default multimodal inspector', async () => {
    const session = makeLayoutSession('vis-pass');
    let visionPromptParts: StreamChatContentPart[] = [];
    let generic = 0;

    const capturer = vi.fn(async () => ({
      screenshots: [{ label: '全文预览', dataUrl: FAKE_JPEG_SLICE, width: 469, height: 800 }],
      wrappedCenteredBlockIds: [],
      totalHeight: 640,
    }));

    const outcome = await runAgentLoop({
      session,
      signal: new AbortController().signal,
      generateLayoutImage: async () => TINY_PNG,
      captureLayoutScreenshots: capturer,
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(
            JSON.stringify({
              archetype: 'solar_poetic',
              canvasMode: 'soft',
              bodyRhythm: 'poetic_center',
              chapterCards: true,
              sectionHeaderMode: 'art_above_capsule',
              artPrompts: {
                heroPrompt: 'Warm campus snow lamp illustration, strictly no text',
                sectionPrompt: 'Minimal pine branch horizontal accent, strictly no text',
              },
            }),
          );
        }
        if (sys.includes('视觉总监')) {
          const userContent = request.messages[1]?.content;
          if (Array.isArray(userContent)) visionPromptParts = userContent;
          return streamResult(
            JSON.stringify({
              passed: true,
              score: 94,
              summary: '刊头融底自然，文字对比度清晰，无重叠或折行问题。',
              issues: [],
            }),
          );
        }
        generic++;
        if (generic === 1) {
          return execTools(
            request,
            streamResult('正在为您生成画报排版。', [
              {
                index: 0,
                id: 'layout-vis-pass',
                name: 'layout',
                arguments: JSON.stringify({ archetype: 'solar_poetic', style: '温馨画报风' }),
                parsedArguments: { archetype: 'solar_poetic', style: '温馨画报风' },
                status: 'ready',
              },
            ]),
          );
        }
        return streamResult('已完成排版并完成视觉截图自检。');
      },
    });

    expect(outcome.type).toBe('draft');
    expect(capturer).toHaveBeenCalledTimes(1);
    expect(visionPromptParts.some(p => p.type === 'image_url' && p.image_url.url === FAKE_JPEG_SLICE)).toBe(true);

    const layoutEnd = outcome.session.lastRun?.timeline?.find(
      e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'layout',
    );
    const payload = (layoutEnd?.payload as {
      payload?: { selfCheck?: { mode?: string; screenshotCount?: number; passed?: boolean; visualSummary?: string } };
    })?.payload;
    expect(payload?.selfCheck?.mode).toBe('visual_screenshot');
    expect(payload?.selfCheck?.screenshotCount).toBe(1);
    expect(payload?.selfCheck?.passed).toBe(true);
    expect(payload?.selfCheck?.visualSummary).toContain('刊头融底自然');
  });

  it('fixes real wrapped centered paragraphs reported by browser measurement', async () => {
    const session = makeLayoutSession('vis-wrap');
    const wrappedTargetId = session.candidate!.blocks.find(b => b.text.includes('愿你新岁平安'))!.id;
    let captureCall = 0;
    let generic = 0;

    const capturer = vi.fn(async () => {
      captureCall++;
      return {
        screenshots: [{ label: '全文预览', dataUrl: FAKE_JPEG_SLICE, width: 469, height: 800 }],
        wrappedCenteredBlockIds: captureCall === 1 ? [wrappedTargetId] : [],
        totalHeight: 680,
      };
    });

    const outcome = await runAgentLoop({
      session,
      signal: new AbortController().signal,
      generateLayoutImage: async () => TINY_PNG,
      captureLayoutScreenshots: capturer,
      inspectLayoutVisual: async () => ({
        passed: true,
        score: 91,
        summary: '已确认短句无折行，整体清爽。',
        issues: [],
      }),
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(
            JSON.stringify({
              archetype: 'solar_poetic',
              bodyRhythm: 'poetic_center',
              chapterCards: true,
              artPrompts: { heroPrompt: 'Soft winter campus dusk illustration, strictly no text' },
            }),
          );
        }
        generic++;
        if (generic === 1) {
          return execTools(
            request,
            streamResult('正在排版。', [
              {
                index: 0,
                id: 'layout-vis-wrap',
                name: 'layout',
                arguments: JSON.stringify({ archetype: 'solar_poetic' }),
                parsedArguments: { archetype: 'solar_poetic' },
                status: 'ready',
              },
            ]),
          );
        }
        return streamResult('已完成排版。');
      },
    });

    const html = outcome.session.layout?.html ?? '';
    const dom = new DOMParser().parseFromString(html, 'text/html');
    const patchedEl = dom.querySelector<HTMLElement>(`p[data-editorial-block="${wrappedTargetId}"]`)!;
    expect(patchedEl.style.getPropertyValue('text-align')).toBe('justify');
    expect(patchedEl.style.getPropertyValue('text-indent')).toBe('2em');
    expect(capturer).toHaveBeenCalledTimes(2);

    const layoutEnd = outcome.session.lastRun?.timeline?.find(
      e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'layout',
    );
    const autoFixed = (layoutEnd?.payload as { payload?: { selfCheck?: { autoFixed?: string[] } } })?.payload?.selfCheck?.autoFixed ?? [];
    expect(autoFixed.some(item => item.includes('实测折行的居中段落'))).toBe(true);
  });

  it('performs one bounded visual repair pass when screenshot audit finds art/header defects', async () => {
    const session = makeLayoutSession('vis-repair');
    const imagePrompts: string[] = [];
    let generic = 0;

    const inspector = vi.fn(async () => ({
      passed: false,
      score: 62,
      summary: '章节饰条仍是卷曲丝带且转场图多余，建议重绘章节微景并移除转场图。',
      issues: [
        { severity: 'error' as const, area: 'section' as const, description: '章节插画仍是千篇一律的卷曲丝带' },
      ],
      fixPlan: {
        removeArt: ['transition' as const],
        regenerateArt: [{ slot: 'section' as const, improvedPrompt: 'Minimal plum blossom twig ink stroke on light cream canvas' }],
        switchSectionHeaderMode: 'capsule' as const,
      },
    }));

    const outcome = await runAgentLoop({
      session,
      signal: new AbortController().signal,
      generateLayoutImage: async prompt => {
        imagePrompts.push(prompt);
        return TINY_PNG;
      },
      captureLayoutScreenshots: async () => ({
        screenshots: [{ label: '全文预览', dataUrl: FAKE_JPEG_SLICE, width: 469, height: 820 }],
        wrappedCenteredBlockIds: [],
        totalHeight: 740,
      }),
      inspectLayoutVisual: inspector,
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(
            JSON.stringify({
              archetype: 'editorial_essay',
              bodyRhythm: 'prose_indent',
              chapterCards: true,
              sectionHeaderMode: 'art_above_capsule',
              artPrompts: {
                heroPrompt: 'Warm lantern campus gate watercolor illustration, strictly no text',
                sectionPrompt: 'Initial watercolor horizontal stripe motif, strictly no text',
                transitionPrompt: 'Initial starlit divider motif, strictly no text',
              },
            }),
          );
        }
        generic++;
        if (generic === 1) {
          return execTools(
            request,
            streamResult('正在排版与视觉自检。', [
              {
                index: 0,
                id: 'layout-vis-repair',
                name: 'layout',
                arguments: JSON.stringify({ archetype: 'editorial_essay' }),
                parsedArguments: { archetype: 'editorial_essay' },
                status: 'ready',
              },
            ]),
          );
        }
        return streamResult('已完成修复。');
      },
    });

    expect(inspector).toHaveBeenCalledTimes(1);
    const html = outcome.session.layout?.html ?? '';
    expect(xiumiViolations(html)).toEqual([]);
    expect(html).not.toContain('blueprint-transition-img');
    expect(html).toContain('data-section-header-mode="capsule"');
    expect(imagePrompts.some(p => p.includes('Minimal plum blossom twig') && p.includes('no generic curled ribbon'))).toBe(true);

    const layoutEnd = outcome.session.lastRun?.timeline?.find(
      e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'layout',
    );
    const payload = (layoutEnd?.payload as {
      payload?: { selfCheck?: { mode?: string; passed?: boolean; autoFixed?: string[]; visualIssuesBeforeRepair?: string[] } };
    })?.payload;
    expect(payload?.selfCheck?.mode).toBe('visual_screenshot');
    expect(payload?.selfCheck?.passed).toBe(true);
    expect(payload?.selfCheck?.autoFixed?.some(m => m.includes('移除瑕疵配图（transition）'))).toBe(true);
    expect(payload?.selfCheck?.autoFixed?.some(m => m.includes('重绘插画（section）'))).toBe(true);
    expect(payload?.selfCheck?.visualIssuesBeforeRepair?.some(m => m.includes('卷曲丝带'))).toBe(true);
  });

  it('degrades cleanly to dom_fallback when screenshot capture is empty or visual model throws', async () => {
    const sessionA = makeLayoutSession('vis-empty-cap');
    let genericA = 0;
    const outcomeA = await runAgentLoop({
      session: sessionA,
      signal: new AbortController().signal,
      captureLayoutScreenshots: async () => ({ screenshots: [], wrappedCenteredBlockIds: [], totalHeight: 0 }),
      inspectLayoutVisual: async () => {
        throw new Error('should_not_be_called');
      },
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(JSON.stringify({ archetype: 'modern_brief', bodyRhythm: 'prose_indent', chapterCards: true }));
        }
        genericA++;
        if (genericA === 1) {
          return execTools(
            request,
            streamResult('正在排版。', [
              { index: 0, id: 'l-a', name: 'layout', arguments: '{}', parsedArguments: {}, status: 'ready' },
            ]),
          );
        }
        return streamResult('完成。');
      },
    });
    expect(outcomeA.type).toBe('draft');
    const endA = outcomeA.session.lastRun?.timeline?.find(
      e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'layout',
    );
    const selfA = (endA?.payload as { payload?: { selfCheck?: { mode?: string; passed?: boolean } } })?.payload?.selfCheck;
    expect(selfA?.mode).toBe('dom_fallback');
    expect(selfA?.passed).toBe(true);

    const sessionB = makeLayoutSession('vis-throw-insp');
    let genericB = 0;
    const outcomeB = await runAgentLoop({
      session: sessionB,
      signal: new AbortController().signal,
      captureLayoutScreenshots: async () => ({
        screenshots: [{ label: '全文预览', dataUrl: FAKE_JPEG_SLICE, width: 469, height: 800 }],
        wrappedCenteredBlockIds: [],
        totalHeight: 700,
      }),
      inspectLayoutVisual: async () => {
        throw new Error('vision_upstream_timeout');
      },
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(JSON.stringify({ archetype: 'modern_brief', bodyRhythm: 'prose_indent', chapterCards: true }));
        }
        genericB++;
        if (genericB === 1) {
          return execTools(
            request,
            streamResult('正在排版。', [
              { index: 0, id: 'l-b', name: 'layout', arguments: '{}', parsedArguments: {}, status: 'ready' },
            ]),
          );
        }
        return streamResult('完成。');
      },
    });
    expect(outcomeB.type).toBe('draft');
    const endB = outcomeB.session.lastRun?.timeline?.find(
      e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'layout',
    );
    const selfB = (endB?.payload as { payload?: { selfCheck?: { mode?: string; passed?: boolean } } })?.payload?.selfCheck;
    expect(selfB?.mode).toBe('dom_fallback');
    expect(selfB?.passed).toBe(true);
  });

  it('skips visual inspection cleanly when AbortSignal is aborted mid-layout', async () => {
    const controller = new AbortController();
    const session = makeLayoutSession('vis-abort');
    const inspector = vi.fn(async () => null);
    let generic = 0;

    const outcome = await runAgentLoop({
      session,
      signal: controller.signal,
      captureLayoutScreenshots: async () => {
        controller.abort();
        return {
          screenshots: [{ label: '全文预览', dataUrl: FAKE_JPEG_SLICE, width: 469, height: 800 }],
          wrappedCenteredBlockIds: [],
          totalHeight: 700,
        };
      },
      inspectLayoutVisual: inspector,
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          return streamResult(JSON.stringify({ archetype: 'modern_brief', bodyRhythm: 'prose_indent', chapterCards: true }));
        }
        generic++;
        if (generic === 1) {
          return execTools(
            request,
            streamResult('正在排版。', [
              { index: 0, id: 'l-ab', name: 'layout', arguments: '{}', parsedArguments: {}, status: 'ready' },
            ]),
          );
        }
        return streamResult('已停止。');
      },
    });

    expect(outcome.type).toBe('draft');
    const runEnd = outcome.session.lastRun?.timeline?.find(e => e.type === 'run.end');
    expect((runEnd?.payload as { reason?: string })?.reason).toBe('interrupted');
    expect(inspector).not.toHaveBeenCalled();
  });
});
