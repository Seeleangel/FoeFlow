import { describe, expect, it } from 'vitest';
import { computePostWriteLintHints } from '../agentExecutor';
import { runAgentLoop } from '../agentLoop';
import { AgentMessageQueue } from '../agentQueue';
import { buildStructuredEarlySummary, pruneHistoryForTokenBudget } from '../contextCompaction';
import { DEFAULT_EDITORIAL_PROFILE_MD, parseEditorialProfile } from '../editorialProfile';
import { recordSessionSnapshot, restoreSessionSnapshot, undoLastSnapshot } from '../editorialSnapshots';
import { parseDraftArtifact } from '../editorialDocument';
import { canHandoff } from '../editorialController';
import { createEditorialSession, EditorialSessionSchema, hashText } from '../editorialTypes';
import { resolveStageModel } from '../modelRouter';
import { synthesizeResearchFallback } from '../researchFallback';
import { BUILTIN_TEMPLATES } from '../seedTemplates';
import { distillStyleFromArticles } from '../styleDistiller';
import type { StreamChatRequest, StreamChatResult, StreamToolCall } from '../streamChat';

const signal = () => new AbortController().signal;

function result(text: string, toolCalls: StreamToolCall[] = []): StreamChatResult {
  return {
    callId: 'mock',
    text,
    toolCalls,
    usage: null,
    latencyMs: 4,
    firstTokenMs: 1,
    finishReason: toolCalls.length ? 'tool_calls' : 'stop',
    modelName: 'mock',
  };
}

function call(name: string, args: Record<string, unknown>, index = 0): StreamToolCall {
  return {
    index,
    id: `${name}-${index}`,
    name,
    arguments: JSON.stringify(args),
    parsedArguments: args,
    status: 'ready',
  };
}

async function executeResult(request: StreamChatRequest, value: StreamChatResult): Promise<StreamChatResult> {
  if (value.toolCalls.length) {
    let cursor = 0;
    while (cursor < value.toolCalls.length) {
      const current = value.toolCalls[cursor];
      if (request.isReadOnlyTool?.(current.name)) {
        const batch = [current];
        while (cursor + 1 < value.toolCalls.length && request.isReadOnlyTool?.(value.toolCalls[cursor + 1].name)) {
          cursor++;
          batch.push(value.toolCalls[cursor]);
        }
        await Promise.all(batch.map(c => request.executeTool?.(c)));
      } else {
        await request.executeTool?.(current);
      }
      cursor++;
    }
  }
  return value;
}

describe('FoeFlow agent architecture upgrades (Items 2-7)', () => {
  it('keeps system prompt, tools, and initial user prefix byte-identical across turns and emits tail reminders', async () => {
    const session = createEditorialSession('cache-prefix');
    const text = '别问了直接写春季读书会推文';
    session.evidence.push({
      id: 'm1',
      revision: 1,
      text,
      contentHash: hashText(text),
      kind: 'editor_message',
      provenance: { messageId: 'm1' },
      context: { scenario: 'real' },
    });

    const snapshots: { system: string; tools: string; firstUser: string; msgCount: number }[] = [];
    let turn = 0;
    const outcome = await runAgentLoop({
      session,
      signal: signal(),
      stream: async request => {
        turn++;
        const system = String(request.messages[0]?.content ?? '');
        const tools = JSON.stringify(request.tools ?? []);
        const firstUser = String(request.messages.find(m => m.role === 'user')?.content ?? '');
        snapshots.push({ system, tools, firstUser, msgCount: request.messages.length });
        if (turn === 1) {
          return executeResult(
            request,
            result('', [
              call('search', { query: '春季读书会' }, 0),
              call('web_search', { query: '春季读书会' }, 1),
            ]),
          );
        }
        if (turn === 2) {
          return executeResult(
            request,
            result('', [call('write', { title: '春季读书会', bodyMarkdown: '春风十里，共读经典。' })]),
          );
        }
        return result('已完成撰稿，请查看右侧预览。');
      },
    });

    expect(outcome.type).toBe('draft');
    expect(snapshots).toHaveLength(3);
    expect(snapshots[1].system).toBe(snapshots[0].system);
    expect(snapshots[2].system).toBe(snapshots[0].system);
    expect(snapshots[1].tools).toBe(snapshots[0].tools);
    expect(snapshots[2].tools).toBe(snapshots[0].tools);
    expect(snapshots[1].firstUser).toBe(snapshots[0].firstUser);
    expect(snapshots[2].firstUser).toBe(snapshots[0].firstUser);
    // Verify parallel search + web_search merged BOTH diagnostics and evidence cleanly
    expect(outcome.session.agentDiagnostics?.some(d => d.code === 'library_searched')).toBe(true);
    expect(outcome.session.evidence.some(e => e.provenance.documentId?.startsWith('web:'))).toBe(true);
  });

  it('prunes bulky historical tool outputs under token budget while preserving tool_call_id pairing', () => {
    const huge = JSON.stringify({ result: { tool: 'search', status: 'progress', code: 'search_completed' }, payload: '资料'.repeat(800) });
    const history = [
      { role: 'assistant' as const, content: '', tool_calls: [{ id: 'c1', type: 'function' as const, function: { name: 'search', arguments: '{}' } }] },
      { role: 'tool' as const, tool_call_id: 'c1', content: huge },
      { role: 'assistant' as const, content: '', tool_calls: [{ id: 'c2', type: 'function' as const, function: { name: 'write', arguments: '{}' } }] },
      { role: 'tool' as const, tool_call_id: 'c2', content: '{"result":{"tool":"write","status":"progress","code":"candidate_updated"}}' },
      { role: 'assistant' as const, content: '已写出初稿。' },
    ];
    const { messages, prunedCount } = pruneHistoryForTokenBudget(history, 250);
    expect(prunedCount).toBeGreaterThanOrEqual(1);
    const firstTool = messages.find(m => m.tool_call_id === 'c1');
    expect(firstTool).toBeDefined();
    expect(String(firstTool?.content)).toContain('"pruned":true');

    const session = createEditorialSession('compaction');
    const summary = buildStructuredEarlySummary(session, [
      { role: 'user', content: '第1条闲聊：你好啊' },
      { role: 'user', content: '必须保留教育学部格言，全文字数在800字以内，用节气绿排版' },
      ...Array.from({ length: 8 }, (_, idx) => ({ role: 'user' as const, content: `第${idx + 2}轮微调` })),
    ]);
    expect(summary).toContain('必须保留教育学部格言');
  });

  it('supports dedicated edit_draft tool with closest-block suggestions on miss and diff stats on success', async () => {
    const session = createEditorialSession('edit-draft');
    const prompt = '修改第二段地点为101报告厅';
    session.evidence.push({
      id: 'm-edit',
      revision: 1,
      text: prompt,
      contentHash: hashText(prompt),
      kind: 'editor_message',
      provenance: { messageId: 'm-edit' },
      context: { scenario: 'real' },
    });
    session.candidate = parseDraftArtifact(
      JSON.stringify({
        title: '校园活动通知',
        bodyMarkdown: '## 一、活动时间\n\n本周五下午两点在文附楼报告厅举行。\n\n## 二、报名方式\n\n请填写在线问卷报名。',
      }),
      { id: 'candidate', revision: 1 },
    ).artifact!;
    session.phase = 'writing';

    let turn = 0;
    let missPayload: { suggestedBlocks?: { blockIndex: number; preview: string }[] } | undefined;
    let successPayload: { changedBlocks?: number[]; charDelta?: number } | undefined;

    const outcome = await runAgentLoop({
      session,
      signal: signal(),
      stream: async request => {
        turn++;
        if (turn === 1) {
          return executeResult(
            request,
            result('', [call('edit_draft', { edits: [{ oldText: '不存在的原文句子', newText: '新句子' }] })]),
          );
        }
        if (turn === 2) {
          const prevToolMsg = [...request.messages].reverse().find(m => m.role === 'tool');
          missPayload = JSON.parse(String(prevToolMsg?.content ?? '{}')).payload;
          return executeResult(
            request,
            result('', [call('edit_draft', { edits: [{ blockIndex: 2, newText: '本周五下午两点在文附楼101报告厅举行。' }] })]),
          );
        }
        const prevToolMsg = [...request.messages].reverse().find(m => m.role === 'tool');
        successPayload = JSON.parse(String(prevToolMsg?.content ?? '{}')).payload;
        return result('已完成局部修订。');
      },
    });

    expect(missPayload?.suggestedBlocks?.length).toBeGreaterThan(0);
    expect(successPayload?.changedBlocks).toEqual([2]);
    expect(successPayload?.charDelta).toBe(3);
    expect(outcome.session.candidate?.bodyMarkdown).toContain('文附楼101报告厅');
    expect(outcome.session.snapshots?.length).toBeGreaterThanOrEqual(2);
    expect(EditorialSessionSchema.parse(outcome.session)).toBeTruthy();
  });

  it('detects doom loops and aborts repeated failing tool calls early', async () => {
    const session = createEditorialSession('doom-loop');
    session.candidate = parseDraftArtifact(
      JSON.stringify({ title: '测试稿件', bodyMarkdown: '第一段正文内容。' }),
      { id: 'candidate', revision: 1 },
    ).artifact!;
    session.phase = 'writing';

    let turns = 0;
    const outcome = await runAgentLoop({
      session,
      signal: signal(),
      stream: async request => {
        turns++;
        return executeResult(
          request,
          result('', [call('edit_draft', { edits: [{ oldText: '找不到的片段', newText: '替换' }] })]),
        );
      },
    });

    expect(turns).toBe(2);
    expect(outcome.session.agentDiagnostics?.some(d => d.code === 'doom_loop_detected')).toBe(true);
    expect(outcome.assistantMessage).toContain('检测到连续重复');
  });

  it('supports mid-run steering queue to inject user instructions between turns', async () => {
    const session = createEditorialSession('steering');
    const text = '别问了直接写图书馆阅读活动推文';
    session.evidence.push({
      id: 'm1',
      revision: 1,
      text,
      contentHash: hashText(text),
      kind: 'editor_message',
      provenance: { messageId: 'm1' },
      context: { scenario: 'real' },
    });
    const queue = new AgentMessageQueue();
    let turn = 0;
    let sawSteeringPrompt = false;

    const outcome = await runAgentLoop({
      session,
      signal: signal(),
      drainSteering: () => queue.drainSteer(),
      stream: async request => {
        turn++;
        if (turn === 1) {
          queue.enqueue('steer', '标题里加上「书香丽娃」并改成轻松口吻');
          return executeResult(request, result('', [call('search', { query: '阅读活动' })]));
        }
        if (turn === 2) {
          sawSteeringPrompt = request.messages.some(m => String(m.content).includes('书香丽娃'));
          return executeResult(request, result('', [call('write', { title: '书香丽娃 | 阅读活动', bodyMarkdown: '轻松活泼的正文。' })]));
        }
        return result('已按纠偏指令完成撰写。');
      },
    });

    expect(sawSteeringPrompt).toBe(true);
    expect(outcome.session.evidence.some(e => e.text.includes('书香丽娃'))).toBe(true);
    expect(outcome.session.agentDiagnostics?.some(d => d.code === 'steering_injected')).toBe(true);
    expect(outcome.session.candidate?.title).toContain('书香丽娃');
  });

  it('emits live nested tool.progress events during streaming creative layout and records snapshots with reversible undo', async () => {
    const session = createEditorialSession('layout-progress');
    const text = '请帮我设计创意排版';
    session.evidence.push({
      id: 'm1',
      revision: 1,
      text,
      contentHash: hashText(text),
      kind: 'editor_message',
      provenance: { messageId: 'm1' },
      context: { scenario: 'real' },
    });
    session.candidate = parseDraftArtifact(
      JSON.stringify({ title: '大雪节气手记', bodyMarkdown: '## 一、雪落校园\n\n雪润丽娃河畔，书院灯火长明。' }),
      { id: 'candidate', revision: 1 },
    ).artifact!;
    session.phase = 'writing';

    const progressEvents: unknown[] = [];
    let generic = 0;
    const outcome = await runAgentLoop({
      session,
      signal: signal(),
      onRunEvent: ev => {
        if (ev.type === 'tool.progress') progressEvents.push(ev.payload);
      },
      stream: async request => {
        const sys = String(request.messages[0]?.content ?? '');
        if (sys.includes('公众号 HTML 排版器')) {
          const longBody = '<article><h1>大雪节气手记</h1>' + '<section data-editorial-block="b1">'.repeat(2) + '雪润丽娃河畔，书院灯火长明。' + ' '.repeat(80) + '</section></article>';
          request.onEvent?.([{ type: 'text', text: longBody }]);
          return result(longBody);
        }
        generic++;
        if (generic === 1) {
          return executeResult(request, result('', [call('layout', { style: '节气绿创意排版' })]));
        }
        return result('排版完成。');
      },
    });

    expect(progressEvents.length).toBeGreaterThan(0);
    expect((progressEvents[0] as { stage?: string; label?: string }).stage).toBe('layout');
    expect((outcome.session.snapshots?.length ?? 0)).toBeGreaterThanOrEqual(2);

    // Record another draft revision and verify snapshot restore + reversible undo
    let next = recordSessionSnapshot(outcome.session, 'write', '第一版保存');
    next = {
      ...next,
      candidate: parseDraftArtifact(
        JSON.stringify({ title: '大雪节气手记 V2', bodyMarkdown: '改坏了的第二版正文。' }),
        { id: 'candidate', revision: 2 },
      ).artifact!,
    };
    next = recordSessionSnapshot(next, 'write', '第二版修改');
    const undone = undoLastSnapshot(next);
    expect(undone.candidate?.title).toBe('大雪节气手记');
    expect(undone.layout).toBeDefined();
    const firstSnapId = undone.snapshots![0].id;
    const jumped = restoreSessionSnapshot(undone, firstSnapId);
    expect(jumped.candidate?.title).toBe('大雪节气手记');
  });

  it('loads custom editorial profile markdown into style distiller and routes models by stage', () => {
    const customMd = `# 角色定位
你是「教育未来实验室」专属编辑助手。

## 写作与口径规范
- 全文不超 1000 字
- 文末附实验室二维码指引

## 品牌词库
- 未来学习中心
- 跨学科共创
`;
    const parsed = parseEditorialProfile(customMd);
    expect(parsed.persona).toContain('教育未来实验室');
    expect(parsed.guidelines).toHaveLength(2);
    expect(parsed.domainLexicon).toEqual(['未来学习中心', '跨学科共创']);

    const distilled = distillStyleFromArticles(
      [{ title: '未来学习中心开放日', content: '跨学科共创空间今日启幕。' + '欢迎同学们体验。'.repeat(10), tags: [] }],
      '未来学习',
      parsed.domainLexicon,
    );
    expect(distilled.domainLexicon).toEqual(['未来学习中心', '跨学科共创']);

    const settings = { modelName: 'ecnu-max', fastModelName: 'ecnu-turbo', layoutModelName: 'ecnu-design' };
    expect(resolveStageModel('stream', settings)).toBe('ecnu-max');
    expect(resolveStageModel('write', settings)).toBe('ecnu-max');
    expect(resolveStageModel('audit', settings)).toBe('ecnu-turbo');
    expect(resolveStageModel('review', settings)).toBe('ecnu-turbo');
    expect(resolveStageModel('layout', settings)).toBe('ecnu-design');
    expect(resolveStageModel('layout', { modelName: 'ecnu-max', fastModelName: '', layoutModelName: '' })).toBe('ecnu-max');
  });

  it('enforces the 4-line blank default sign-off across profile, templates, fallback, and linter', () => {
    expect(DEFAULT_EDITORIAL_PROFILE_MD).toContain('教育学部团委宣传媒体部');
    expect(DEFAULT_EDITORIAL_PROFILE_MD).toContain('文案｜');
    expect(DEFAULT_EDITORIAL_PROFILE_MD).toContain('排版｜');
    expect(DEFAULT_EDITORIAL_PROFILE_MD).toContain('指导教师｜');

    expect(BUILTIN_TEMPLATES[0].structureJson.closing).toContain('教育学部团委宣传媒体部');
    expect(BUILTIN_TEMPLATES[0].structureJson.closing).toContain('指导教师｜');

    const fallback = synthesizeResearchFallback('教育学部团校活动');
    expect(fallback.some(item => item.snippet.includes('教育学部团委宣传媒体部') && item.snippet.includes('指导教师｜'))).toBe(true);

    const longBody = '立德树人守初心，启智润心育栋梁。'.repeat(25);
    const cleanWithSignoff = `${longBody}\n\n教育学部团委宣传媒体部\n文案｜\n排版｜\n指导教师｜`;
    expect(computePostWriteLintHints('大雪 | 岁寒书暖', cleanWithSignoff)).toEqual([]);

    const dirtyWithPlaceholder = `${longBody}\n\n教育学部团委宣传媒体部\n文案｜XXX\n排版｜\n指导教师｜`;
    const placeholderHints = computePostWriteLintHints('大雪 | 岁寒书暖', dirtyWithPlaceholder);
    expect(placeholderHints.some(h => h.includes('默认留空') && h.includes('XXX'))).toBe(true);

    const missingHints = computePostWriteLintHints('大雪 | 岁寒书暖', longBody);
    expect(missingHints.some(h => h.includes('标准落款'))).toBe(true);
  });

  it('strips orphan tool messages even when under token budget and never sends delivery-audit orphan in delivery turn-1', async () => {
    const compacted = pruneHistoryForTokenBudget(
      [
        { role: 'tool', tool_call_id: 'delivery-audit', content: '{"result":{"tool":"audit"}}' },
        {
          role: 'assistant',
          content: '',
          tool_calls: [{ id: 'c1', type: 'function', function: { name: 'review', arguments: '{}' } }],
        },
        { role: 'tool', tool_call_id: 'c1', content: '{"result":{"tool":"review"}}' },
        { role: 'user', content: '继续' },
        { role: 'tool', tool_call_id: 'stale-orphan', content: '{"result":{"tool":"layout"}}' },
      ],
      16_000,
    );
    expect(compacted.messages.map(m => m.role)).toEqual(['assistant', 'tool', 'user']);
    expect(compacted.messages.some(m => m.tool_call_id === 'delivery-audit' || m.tool_call_id === 'stale-orphan')).toBe(false);
    expect(compacted.prunedCount).toBe(2);

    const session = createEditorialSession('delivery-no-orphan');
    const prompt = '写一篇大雪节气推文';
    session.evidence.push({
      id: 'm-deliv',
      revision: 1,
      text: prompt,
      contentHash: hashText(prompt),
      kind: 'editor_message',
      provenance: { messageId: 'm-deliv' },
      context: { scenario: 'real' },
    });
    session.candidate = parseDraftArtifact(
      JSON.stringify({
        title: '节气记 | 大雪至，灯火暖',
        bodyMarkdown: '丽娃河畔冬意渐浓，书院自习室暖意长存。\n\n教育学部团委宣传媒体部\n文案｜\n排版｜\n指导教师｜',
      }),
      { id: 'candidate', revision: 1 },
    ).artifact!;
    session.phase = 'writing';

    const seenTurnMessages: { role: string; tool_call_id?: string; toolCallIds: string[] }[][] = [];
    let genericTurn = 0;
    const outcome = await runAgentLoop({
      session,
      signal: signal(),
      workflow: 'delivery',
      stream: async request => {
        const system = String(request.messages[0]?.content ?? '');
        if (system.includes('教育类公众号推文审核专家')) return result('[]');
        if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
        if (system.includes('公众号 HTML 排版器')) {
          const doc = JSON.parse(String(request.messages[1].content)).document;
          return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((b: { id: string; text: string }) => `<p data-editorial-block="${b.id}">${b.text}</p>`).join('')}</article>`);
        }
        seenTurnMessages.push(
          request.messages.map(m => ({
            role: m.role,
            tool_call_id: m.tool_call_id,
            toolCallIds: m.tool_calls?.map(tc => tc.id) ?? [],
          })),
        );
        genericTurn++;
        return genericTurn === 1
          ? executeResult(request, result('', [call('review', {})]))
          : genericTurn === 2
            ? executeResult(request, result('', [call('layout', {})]))
            : result('交付确认完成。');
      },
    });

    expect(outcome.type).toBe('draft');
    expect(outcome.session.phase).toBe('pending_confirmation');
    expect(seenTurnMessages.length).toBeGreaterThanOrEqual(1);
    for (const msgs of seenTurnMessages) {
      let activeIds = new Set<string>();
      for (const m of msgs) {
        if (m.role === 'assistant' && m.toolCallIds.length) {
          activeIds = new Set(m.toolCallIds);
        } else if (m.role === 'tool') {
          expect(m.tool_call_id).toBeTruthy();
          expect(activeIds.has(m.tool_call_id!)).toBe(true);
        } else {
          activeIds = new Set<string>();
        }
      }
      expect(msgs.some(m => m.tool_call_id === 'delivery-audit')).toBe(false);
    }
  });

  it('deduplicates sessionImages data URIs in snapshots, trims bulky >5-old layouts, and re-hydrates html + htmlHash on restore', () => {
    const imgDataUrl = 'data:image/png;base64,' + 'A'.repeat(10_000);
    const unmatchedLargeUrl = 'data:image/png;base64,' + 'B'.repeat(9_500);
    const draftV1 = parseDraftArtifact(
      JSON.stringify({ title: '校园摄影展', bodyMarkdown: '丽娃河畔秋色正好。' }),
      { id: 'candidate', revision: 1 },
    ).artifact!;
    const fullHtml = `<article><h1>校园摄影展</h1><img src="${imgDataUrl}" alt="cover" /><p>丽娃河畔秋色正好。</p></article>`;
    const fullHtmlHash = hashText(fullHtml);

    let session = createEditorialSession('snapshot-dedup');
    session.sessionImages = [
      { id: 'img-cover', src: imgDataUrl, caption: '封面图', kind: 'uploaded', createdAt: 1000 },
    ];
    session.candidate = draftV1;
    session.layout = {
      contentHash: draftV1.contentHash,
      themeId: 'editorial-clean',
      themeVersion: '1',
      html: fullHtml,
      htmlHash: fullHtmlHash,
    };

    session = recordSessionSnapshot(session, 'layout', '初始配图排版');
    expect(session.layout?.html).toBe(fullHtml);
    expect(session.snapshots).toHaveLength(1);
    const snap1 = session.snapshots![0];
    expect(snap1.layout?.html).toContain('foeflow-img://img-cover');
    expect(snap1.layout?.html).not.toContain(imgDataUrl);
    expect(snap1.layout?.contentHash).toBe(draftV1.contentHash);

    // Add 5 more snapshots with unmatched > 8 KB inline image so an older unmatched snapshot gets trimmed
    const unmatchedHtml = `<article><img src="${unmatchedLargeUrl}" /></article>`;
    session.layout = {
      contentHash: draftV1.contentHash,
      themeId: 'editorial-clean',
      themeVersion: '1',
      html: unmatchedHtml,
      htmlHash: hashText(unmatchedHtml),
    };
    session = recordSessionSnapshot(session, 'layout', '未入库大图版本');
    const unmatchedSnapId = session.snapshots![1].id;

    for (let i = 2; i <= 6; i++) {
      const nextDraft = parseDraftArtifact(
        JSON.stringify({ title: `校园摄影展 v${i}`, bodyMarkdown: `第 ${i} 版正文。` }),
        { id: 'candidate', revision: i },
      ).artifact!;
      const nextHtml = `<article><h1>v${i}</h1><img src="${imgDataUrl}" /></article>`;
      session.candidate = nextDraft;
      session.layout = {
        contentHash: nextDraft.contentHash,
        themeId: 'editorial-clean',
        themeVersion: '1',
        html: nextHtml,
        htmlHash: hashText(nextHtml),
      };
      session = recordSessionSnapshot(session, 'layout', `第${i}版`);
    }

    // Snapshot 0 (matched in sessionImages) keeps deduplicated layout; snapshot 1 (older than newest 5, unmatched > 8 KB) drops layout.
    expect(session.snapshots![0].layout?.html).toContain('foeflow-img://img-cover');
    expect(session.snapshots!.find(s => s.id === unmatchedSnapId)?.layout).toBeUndefined();
    expect(EditorialSessionSchema.parse(session)).toBeTruthy();

    // Restore snapshot 0 and verify full data:image/ URL + matching htmlHash are restored
    const restored = restoreSessionSnapshot(session, snap1.id);
    expect(restored.candidate?.title).toBe('校园摄影展');
    expect(restored.layout?.html).toBe(fullHtml);
    expect(restored.layout?.htmlHash).toBe(hashText(fullHtml));
    expect(restored.layout?.contentHash).toBe(restored.candidate?.contentHash);
    expect(canHandoff(restored).blockers).not.toContain('layout_current');

    // If sessionImages no longer has the referenced image, restore drops the broken layout cleanly
    const sessionMissingImage = { ...session, sessionImages: [] };
    const restoredWithoutImage = restoreSessionSnapshot(sessionMissingImage, snap1.id);
    expect(restoredWithoutImage.layout).toBeUndefined();
  });
});
