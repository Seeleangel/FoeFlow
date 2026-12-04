import { streamChat, type StreamChatMessage, type StreamChatRequest, type StreamToolCall } from '@/lib/streamChat';
import { applyToolEvents, startEditorialRun } from '@/lib/editorialState';
import { executeAgentTool, explicitLayoutRequest, isReadOnlyTool, registeredToolNames, toolDefinitions, type ToolExecution, type ToolExecutionContext } from '@/lib/agentExecutor';
import { createDeliveryGuardHook, createDoomLoopHook, createRunDedupeHook, type AgentLoopHook } from '@/lib/agentHooks';
import { buildStructuredEarlySummary, pruneHistoryForTokenBudget } from '@/lib/contextCompaction';
import { loadActiveEditorialProfile, type ParsedEditorialProfile } from '@/lib/editorialProfile';
import { loadStageModel } from '@/lib/modelRouter';
import { activeBatch, applyEditorTurn, ensureQuestionState, latestUnprocessedEditorMessage, questionProjection, sessionAsTurnView } from '@/lib/editorialTurnState';
import { processEditorTurn } from '@/lib/editorialTurnProcessor';
import { applyRequirementGate, explicitWriteBypass, FICTION_DECISION_NOTE, hasUploadedMaterial, isWritingRequest } from '@/lib/editorialRequirementsGate';
import { buildQuestion, deriveGaps } from '@/lib/editorialGaps';
import { canHandoff, type ControllerOptions } from '@/lib/editorialGates';
import { applyEditorTaskPatch } from '@/lib/editorialTask';
import { taskContractValid } from '@/lib/editorialContract';
import { startAgentRun, finishAgentRun } from '@/lib/analytics';
import { EDITORIAL_STAGE_PROMPTS } from '@/lib/editorialPrompts';
import {
  buildVisualCheckUserText,
  LAYOUT_VISUAL_CHECK_PROMPT,
  parseVisualSelfCheckResult,
} from '@/lib/layoutVisualCheck';
import { loadDistilledStylePromptForTopic } from '@/lib/styleDistiller';
import { currentInputKey, hashText, sameEntitySet, sameInputKey, stableJson, type EditorialOutcome, type EditorialSession, type ToolAction } from '@/lib/editorialTypes';
import type { AgentMessage, AgentRunEvent, ModelCallRecord, RunReport } from '@/lib/editorialTypesV3';

export interface AgentLoopOptions extends Omit<ControllerOptions, 'model'> {
  workflow?: ControllerOptions['workflow'];
  stream?: (request: StreamChatRequest, signal: AbortSignal) => Promise<Awaited<ReturnType<typeof streamChat>>>;
  auditSeed?: ToolExecutionContext['auditState'];
  auditWaiver?: ToolExecutionContext['auditWaiver'];
  onRunEvent?: (event: AgentRunEvent) => void;
  chatHistory?: { role: 'user' | 'assistant'; content: string }[];
  drainSteering?: () => string[];
  hooks?: AgentLoopHook[];
  editorialProfile?: ParsedEditorialProfile;
  tokenBudget?: number;
  generateLayoutImage?: ToolExecutionContext['generateLayoutImage'];
  captureLayoutScreenshots?: ToolExecutionContext['captureLayoutScreenshots'];
  inspectLayoutVisual?: ToolExecutionContext['inspectLayoutVisual'];
}

function findLastMatch<T>(items: readonly T[], predicate: (item: T) => boolean): T | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (predicate(item)) return item;
  }
  return undefined;
}

function findLastIndexMatch<T>(items: readonly T[], predicate: (item: T) => boolean): number {
  for (let i = items.length - 1; i >= 0; i--) {
    if (predicate(items[i])) return i;
  }
  return -1;
}

function latestEditorText(s: EditorialSession): string {
  return findLastMatch(s.evidence, record => record.kind === 'editor_message')?.text.slice(0, 4000) ?? '';
}
const NEEDS_EDITOR: RunReport['outcome'] = 'needs_editor';
function hasFictionGrant(s: EditorialSession): boolean {
  return (s.gapDecisions ?? []).some(d => d.kind === 'proceed' && d.note === FICTION_DECISION_NOTE) ||
    s.evidence.some(r => r.kind === 'editor_message' && /允许(?:你)?虚构|可以虚构|虚构内容|虚构没关系|基于常见校园场景自由创作/.test(r.text));
}
function buildDynamicSystemPrompt(
  currentTools: ReturnType<typeof toolDefinitions>,
  profile: ParsedEditorialProfile,
  distilledStylePrompt?: string,
): string {
  const toolLines = currentTools.length
    ? currentTools.map(t => `- ${t.function.name}: ${t.function.description}`).join('\n')
    : '- （当前回合无可用工具，请直接用自然语言回复用户）';
  const profileGuidelineBlock = profile.guidelines.length
    ? `<guidelines>\n${profile.guidelines.map(g => `- ${g}`).join('\n')}\n</guidelines>`
    : '';
  const sections = [
    profile.persona,
    `<tools>\n${toolLines}\n</tools>`,
    [
      '<rules>',
      '1. 仅限使用上方 <tools> 中列出的工具；未列出的工具在当前阶段不可用，切勿尝试调用或空口承诺。',
      '2. 普通问候、功能咨询或开放探讨时，直接用亲切自然的中文回复，不调用 ask 或 write。',
      '3. 若 <tools> 中仅含 ask / update_context（存在待补充的阻塞缺口且用户未要求“直接写”），请立即调用 ask 发起追问卡片。',
      '4. 若 <tools> 中含 write：新建初稿若需同时参考工作台范文（search）与节气/专题背景（web_search），请在同一回合内并行发起这两个工具调用，随后直接调用 write 成稿；除非用户明确要求读取工作台某篇特定文档核对事实，否则调用 search 后无需再额外调用 read 逐篇读取范文。已有候选稿且仅需局部修改时，优先调用 edit_draft（或使用 write 的 edits 参数）精准替换；写稿完成后直接用自然语言向用户简要汇报，不要在同一轮重复调用 write。',
      '5. 当用户要求生成排版、重新生成一版、切换风格（如温馨风/画报风/学院风）、优化版式或更换/隐藏装饰元素（如留白、间距、行距、对齐、居中、章节小标题样式、卡片/时间轴分组、分割线、纸张底色、配色、配图等）且 <tools> 含 layout 时，必须直接调用 layout 工具（根据文章气质选择 archetype 并通过 style 传入具体视觉构想与修改指令），严禁未调用 layout 却在回复中口头声称已换风格或已重新排版！不要调用 write 工具重写或复述正文，仅当用户同时要求修改正文文字时才先调 write/edit_draft 再调 layout；若用户要求审核且 <tools> 含 audit，调用 audit 并总结审核结果（除非用户要求改稿，否则不调用 write 覆盖原稿）。',
      '6. 发起工具调用前，先用一句简短自然的中文（15–35字）向用户说明本步要做什么（如“我先检索往期范文与节气资料，再为你起草正文”），避免调用工具期间界面空白。',
      '7. 生成或重写文章时，文末落款必须严格使用如下四行格式，且具体人名默认留空（`｜` 后不填任何内容，严禁写 `XXX` 或自行编造姓名，除非用户明确给出）：\n教育学部团委宣传媒体部\n文案｜\n排版｜\n指导教师｜',
      '</rules>',
    ].join('\n'),
  ];
  if (profileGuidelineBlock) sections.push(profileGuidelineBlock);
  if (distilledStylePrompt) sections.push(distilledStylePrompt);
  return sections.join('\n\n');
}

function formatBlockMarkdownLine(block: NonNullable<EditorialSession['candidate']>['blocks'][number]): string {
  const raw = block.text.trim();
  if (block.kind === 'heading') {
    return /^#{1,6}\s/.test(raw) ? raw : `## ${raw}`;
  }
  if (block.kind === 'quote') {
    return raw.startsWith('>') ? raw : `> ${raw}`;
  }
  if (block.kind === 'list') {
    return /^(?:[-*]|\d+\.)\s/.test(raw) ? raw : `- ${raw}`;
  }
  return raw;
}

function formatCandidateWithBlockHandles(candidate: NonNullable<EditorialSession['candidate']>): string {
  if (!candidate.blocks?.length) return candidate.bodyMarkdown.slice(0, 8000);
  const rendered = candidate.blocks.map((block, index) => `[B${index + 1}] ${formatBlockMarkdownLine(block)}`).join('\n\n');
  return rendered.slice(0, 8000);
}

function buildEarlyDirectiveSummary(
  s: EditorialSession,
  chatHistory?: AgentLoopOptions['chatHistory'],
): string | undefined {
  return buildStructuredEarlySummary(s, chatHistory, latestEditorText(s));
}

function buildUserTurnContent(
  s: EditorialSession,
  auditState?: ToolExecutionContext['auditState'],
  workflow?: ToolExecutionContext['workflow'],
  runExecutedTools?: ReadonlySet<string>,
  chatHistory?: AgentLoopOptions['chatHistory'],
): string {
  const instruction = latestEditorText(s);
  const contextLines: string[] = [];
  const earlySummary = buildEarlyDirectiveSummary(s, chatHistory);
  if (earlySummary) {
    contextLines.push(`会话早期核心要求摘要（跨轮保持）：${earlySummary}`);
  }
  if (s.mode === 'audit_only') contextLines.push('当前模式：纯审核（只审核不修改原文）');
  const hasBlockingReview = Boolean(s.review?.blocking.length || s.review?.issues.some(i => i.severity === 'blocking'));
  const reviewedCurrent = Boolean(s.review && sameInputKey(s.review.inputKey, currentInputKey(s)) && !hasBlockingReview);
  const laidOutCurrent = Boolean(s.layout && s.candidate && s.layout.contentHash === s.candidate.contentHash && !s.layout.fallbackReason);
  if (workflow === 'delivery') {
    const highIssues = auditState?.result.issues.filter(i => i.severity === 'high') ?? [];
    if (highIssues.length) {
      const issueSummary = highIssues.slice(0, 6).map((i, idx) => `${idx + 1}. [${i.excerpt}] ${i.message}${i.suggestion ? `（建议：${i.suggestion}）` : ''}`).join('\n');
      contextLines.push(`当前处于确认成稿修复阶段：审核发现高危问题，请优先调用 write 工具传入 edits（局部增删改对应问题语句，无需重写全文）完成修复，随后依次完成审核、审稿与排版。\n高危问题清单：\n${issueSummary}`);
    } else if (!reviewedCurrent && !laidOutCurrent) {
      contextLines.push('当前处于确认成稿交付阶段：请勿修改正文，直接按顺序调用 review（审稿）与 layout（排版）完成成稿确认。');
    } else if (!reviewedCurrent && laidOutCurrent) {
      contextLines.push('当前处于确认成稿交付阶段：当前候选稿已完成排版（请勿重复调用 layout），请勿修改正文，直接调用 review 完成审稿后确认成稿。');
    } else if (reviewedCurrent && !laidOutCurrent) {
      contextLines.push('当前处于确认成稿交付阶段：当前候选稿已完成审稿，请勿修改正文，直接调用 layout 完成排版后确认成稿。');
    } else {
      contextLines.push('当前处于确认成稿交付阶段：当前候选稿已完成审核、审稿与排版（请勿重复调用 audit、review 或 layout），请直接调用 submit 完成成稿确认。');
    }
  }
  if (s.task.objective && s.task.objective !== '编辑对话' && s.task.objective !== instruction) {
    contextLines.push(`当前写作主题/任务目标：${s.task.objective}`);
  }
  const uploadedDocs = s.evidence.filter(
    e => e.kind === 'import' && e.provenance.documentId?.startsWith('upload:') && !e.provenance.documentId.startsWith('upload:img:') && e.text.trim()
  );
  if (uploadedDocs.length) {
    contextLines.push(`用户上传的参考文档内容（请严格依据以下文件内容提取事实、撰写或审校）：\n${uploadedDocs.map(d => d.text.slice(0, 6000)).join('\n\n')}`);
  }
  if ((s.sessionImages ?? []).some(img => img.kind === 'uploaded' && img.src.startsWith('data:image/'))) {
    contextLines.push('用户已随消息上传图片/截图附件，请直接读取图像中的文字、排版与视觉信息并结合用户指令处理。');
  }
  const researchRecords = s.evidence.filter(e => e.provenance.documentId?.startsWith('web:') && e.text.trim());
  if (researchRecords.length) {
    const repeatHint = runExecutedTools?.has('web_search') ? '，本轮无需再次调用 web_search' : '';
    contextLines.push(`已完成的主题背景调研资料（内容准确可靠，请在调用 write 撰写正文时直接融合采用其中的知识要点与场景细节${repeatHint}）：\n${researchRecords.map(r => r.text.slice(0, 800)).join('\n')}`);
  }
  const hasLocalReceipts = s.readReceipts.some(r => !r.documentId.startsWith('web:'));
  if (runExecutedTools?.has('search') && !hasLocalReceipts) {
    contextLines.push('工作台本地素材库：本轮已检索并萃取学部文风范式（本轮请勿再次调用 search 工具）。');
  }
  if (hasFictionGrant(s)) {
    contextLines.push('创作授权：用户已允许虚构情节、人物与场景细节（请直接基于主题创作完整正文，不要再追问事实素材，也不要在文末写“时间地点待定/拟定”等占位说明）');
  }
  if (s.candidate) {
    contextLines.push(`当前最新候选稿（"candidate": true，已同步用户在预览区的最新手动修改；后续改稿、审核或排版必须以此版本为准）：\n标题：${s.candidate.title}\n正文：\n${formatCandidateWithBlockHandles(s.candidate)}`);
    if (auditState?.contentHash === s.candidate.contentHash && auditState.result.parseStatus !== 'failed') {
      contextLines.push(`当前候选稿已完成合规审核（发现 ${auditState.result.issues.length} 条问题），请勿重复调用 audit 工具。`);
    }
    if (laidOutCurrent && (workflow === 'delivery' || runExecutedTools?.has('layout'))) {
      contextLines.push('当前候选稿已完成排版，请勿重复调用 layout 工具。');
    } else if (laidOutCurrent && workflow === 'authoring') {
      contextLines.push('当前候选稿已有上一版排版；若用户要求重新生成、切换风格/配色/版式或重画配图，请直接调用 layout 工具生成新版，严禁仅口头描述而不调用工具。');
    }
  }
  const openGaps = s.gaps.filter(gap => gap.blocking && (gap.state === 'open' || gap.state === 'asked'));
  if (openGaps.length) {
    contextLines.push(`待补充信息：${openGaps.map(gap => gap.label).join('、')}`);
  }
  const supportedClaims = s.claims.filter(claim => claim.epistemic === 'supported' && claim.visibility === 'public' && claim.value.trim());
  if (supportedClaims.length) {
    contextLines.push(`已核实素材事实：${supportedClaims.map(claim => claim.value).join('；')}`);
  }
  return contextLines.length ? `${instruction}\n\n---\n${contextLines.join('\n')}` : instruction;
}

function mergeReadOnlySessionDelta(
  latest: EditorialSession,
  before: EditorialSession,
  after: EditorialSession,
): EditorialSession {
  if (after === before) return latest;
  const existingEvIds = new Set(latest.evidence.map(e => e.id));
  const addedEvidence = after.evidence.filter(e => !existingEvIds.has(e.id));
  const existingReceiptIds = new Set(latest.readReceipts.map(r => r.id));
  const addedReceipts = after.readReceipts.filter(r => !existingReceiptIds.has(r.id));
  const existingDiagKeys = new Set((latest.agentDiagnostics ?? []).map(d => stableJson([d.owner ?? '', d.code, d.message, d.refs])));
  const addedDiags = (after.agentDiagnostics ?? []).filter(
    d => !existingDiagKeys.has(stableJson([d.owner ?? '', d.code, d.message, d.refs])),
  );
  if (!addedEvidence.length && !addedReceipts.length && !addedDiags.length) return latest;
  return {
    ...latest,
    evidence: [...latest.evidence, ...addedEvidence],
    readReceipts: [...latest.readReceipts, ...addedReceipts],
    agentDiagnostics: [...(latest.agentDiagnostics ?? []), ...addedDiags],
    evidenceRevision: latest.evidenceRevision + (addedEvidence.length ? 1 : 0),
    revision: latest.revision + 1,
  };
}

function describeNestedProgress(stage: 'audit' | 'review' | 'layout', accumulatedText: string, chars: number): string {
  if (stage === 'layout') {
    if (accumulatedText.includes('</article>')) return `正在收尾并校验秀米 HTML · 已生成 ${chars} 字符`;
    const blockCount = (accumulatedText.match(/data-editorial-block=/g) ?? []).length;
    if (blockCount > 0) return `正在编排第 ${blockCount} 个内容块样式 · 已生成 ${chars} 字符`;
    if (accumulatedText.includes('<h1') || accumulatedText.includes('<header')) {
      return `正在设计刊头与主标题版式 · 已生成 ${chars} 字符`;
    }
    return `正在构建创意 HTML 版式 · 已生成 ${chars} 字符`;
  }
  if (stage === 'audit') return `正在逐项核对 12 项合规规则 · 已分析 ${chars} 字符`;
  return `正在核验事实依据与交付约束 · 已分析 ${chars} 字符`;
}

function buildTailReminder(
  s: EditorialSession,
  initialCandidateHash: string | undefined,
  auditState: ToolExecutionContext['auditState'],
  workflow: ToolExecutionContext['workflow'],
  hookReminders: string[],
  runExecutedTools?: ReadonlySet<string>,
): string | undefined {
  const lines: string[] = [...hookReminders];
  const researchRecords = s.evidence.filter(e => e.provenance.documentId?.startsWith('web:') && e.text.trim());
  if (researchRecords.length && runExecutedTools?.has('web_search')) {
    lines.push(`已完成的主题背景调研资料（内容准确可靠，请在调用 write 撰写正文时直接融合采用其中的知识要点与场景细节，本轮无需再次调用 web_search）：\n${researchRecords.map(r => r.text.slice(0, 800)).join('\n')}`);
  }
  const candidateChanged = Boolean(s.candidate && s.candidate.contentHash !== initialCandidateHash);
  if (candidateChanged && s.candidate) {
    lines.push(`当前最新候选稿（"candidate": true，已同步最新修改）：\n标题：${s.candidate.title}\n正文：\n${formatCandidateWithBlockHandles(s.candidate)}`);
  }
  if (s.candidate && auditState?.contentHash === s.candidate.contentHash && auditState.result.parseStatus !== 'failed') {
    lines.push(`当前候选稿已完成合规审核（发现 ${auditState.result.issues.length} 条问题），请勿重复调用 audit 工具。`);
  }
  const hasBlockingReview = Boolean(s.review?.blocking.length || s.review?.issues.some(i => i.severity === 'blocking'));
  const reviewedCurrent = Boolean(s.review && sameInputKey(s.review.inputKey, currentInputKey(s)) && !hasBlockingReview);
  const laidOutCurrent = Boolean(s.layout && s.candidate && s.layout.contentHash === s.candidate.contentHash && !s.layout.fallbackReason);
  if (laidOutCurrent && (workflow === 'delivery' || runExecutedTools?.has('layout'))) {
    lines.push('当前候选稿已完成排版，请勿重复调用 layout 工具。');
  }
  if (workflow === 'delivery') {
    const highIssues = auditState?.result.issues.filter(i => i.severity === 'high') ?? [];
    if (highIssues.length) {
      lines.push('请优先修复高危审核问题后依次完成 audit、review、layout 与 submit。');
    } else if (!reviewedCurrent) {
      lines.push('下一步请调用 review 完成交付审稿检查。');
    } else if (!laidOutCurrent) {
      lines.push('下一步请调用 layout 完成秀米排版。');
    } else {
      lines.push('审核、审稿与排版均已就绪，请直接调用 submit 完成成稿确认。');
    }
  }
  if (!lines.length) return undefined;
  return `<system-reminder>\n${lines.join('\n')}\n</system-reminder>`;
}

/** Thin tool-call loop: chat deltas are messages only; only structured tool results can mutate EditorialSession state. */
export async function runAgentLoop(options: AgentLoopOptions): Promise<EditorialOutcome> {
  const stream = options.stream ?? streamChat, runId = options.runId ?? 'loop-' + crypto.randomUUID(), startedAt = Date.now();
  const isCustomStream = Boolean(options.stream);
  let s = ensureQuestionState(startEditorialRun(options.session, runId));
  if (s.claims.some(c => c.id.startsWith('claim-research-'))) {
    s = { ...s, claims: s.claims.filter(c => !c.id.startsWith('claim-research-')), revision: s.revision + 1 };
  }
  if (!taskContractValid(s)) {
    const evidence = findLastMatch(s.evidence, record => record.kind === 'editor_message');
    if (evidence) {
      const refs = [{ evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text }];
      s = applyEditorTaskPatch(s, { baseRevision: s.task.revision, refs, objective: s.task.objective || latestEditorText(s) || '编辑对话', intents: ['inform'], criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] });
    }
  }
  const history: AgentMessage[] = [], timeline: AgentRunEvent[] = [], modelCalls: ModelCallRecord[] = [];
  let seq = 0, turnNotice: string | undefined;
  let turnToolBuffer: { callIndex: number; message: Omit<AgentMessage, 'id' | 'sessionId' | 'runId'> }[] | null = null;
  const report = (outcome: RunReport['outcome']): RunReport => ({ runId, startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), outcome, modelCalls: [...modelCalls], agentDiagnostics: [...(s.agentDiagnostics ?? [])], timeline: [...timeline], writeMetricVersion: 'tool_result_v1' });
  s = { ...s, lastRun: report(NEEDS_EDITOR) };
  const emit = (type: AgentRunEvent['type'], payload: unknown, outcome: RunReport['outcome'] = NEEDS_EDITOR) => {
    const event: AgentRunEvent = { seq: ++seq, type, payload };
    timeline.push(event);
    if (type === 'tool.start' || type === 'tool.end' || type === 'run.end') {
      s = { ...s, revision: s.revision + 1, lastRun: report(outcome) };
      options.onRunEvent?.(event);
      options.onCheckpoint?.(structuredClone(s));
    } else {
      s = { ...s, lastRun: report(outcome) };
      options.onRunEvent?.(event);
    }
  };
  const addMessage = (message: Omit<AgentMessage, 'id' | 'sessionId' | 'runId'>) => {
    const full: AgentMessage = { ...message, id: 'message-' + crypto.randomUUID(), sessionId: s.sessionId, runId };
    history.push(full); return full;
  };
  const context: ToolExecutionContext = {
    runId, workflow: options.session.mode === 'audit_only' ? 'audit_only' : (options.workflow ?? 'authoring'), sources: options.sources,
    signal: options.signal,
    auditState: options.auditSeed, auditWaiver: options.auditWaiver,
    onAuditRecord: options.onAuditRecord,
    generateLayoutImage: options.generateLayoutImage,
    captureLayoutScreenshots: options.captureLayoutScreenshots,
    inspectLayoutVisual: options.inspectLayoutVisual ?? (async input => {
      const parentSignal = input.signal ?? options.signal;
      if (parentSignal?.aborted) return null;
      const linked = new AbortController();
      const onParentAbort = () => linked.abort();
      parentSignal?.addEventListener('abort', onParentAbort, { once: true });
      const timeoutTimer = setTimeout(() => linked.abort(), 22_000);
      const callStartedAt = Date.now();
      const callId = runId + ':layout_visual_check:' + modelCalls.length;
      try {
        const stageModel = isCustomStream ? undefined : await loadStageModel('layout');
        if (linked.signal.aborted) return null;
        const res = await stream({
          ...(stageModel ? { model: stageModel } : {}),
          messages: [
            { role: 'system', content: LAYOUT_VISUAL_CHECK_PROMPT },
            {
              role: 'user',
              content: [
                { type: 'text', text: buildVisualCheckUserText(input) },
                ...input.screenshots.map(shot => ({
                  type: 'image_url' as const,
                  image_url: { url: shot.dataUrl },
                })),
              ],
            },
          ],
          tool_choice: 'auto',
          stream: true,
          maxRetries: 0,
          callId,
        }, linked.signal);
        const modelCall: ModelCallRecord = {
          callId,
          stage: 'layout_visual_check',
          attempt: 1,
          contractVersion: 'v3',
          startedAt: new Date(callStartedAt).toISOString(),
          endedAt: new Date().toISOString(),
          result: res.interrupted ? 'transport_error' : 'ok',
          acceptedCount: res.interrupted ? 0 : 1,
          quarantinedCount: 0,
          errorCodes: res.interrupted ? [res.errorCode ?? res.interrupted] : [],
          usage: res.usage,
          latencyMs: res.latencyMs,
          firstTokenMs: res.firstTokenMs ?? undefined,
          protocol: 'sse',
          finishReason: res.finishReason,
          interrupted: res.interrupted,
          ...(res.modelName ? { responseModelName: res.modelName } : {}),
        };
        modelCalls.push(modelCall);
        if (res.interrupted || !res.text.trim()) return null;
        return parseVisualSelfCheckResult(res.text);
      } catch {
        return null;
      } finally {
        clearTimeout(timeoutTimer);
        parentSignal?.removeEventListener('abort', onParentAbort);
      }
    }),
    onToolProgress: progress => {
      emit('tool.progress', { ...progress, updatedAt: Date.now() });
    },
    modelText: async (stage, data, onProgress) => {
      const userContent = typeof data.prompt === 'string' ? data.prompt : stableJson(data);
      const stageModel = isCustomStream ? undefined : await loadStageModel(stage);
      let acc = '';
      let lastProgressAt = 0;
      let lastProgressChars = 0;
      const result = await stream({
        ...(stageModel ? { model: stageModel } : {}),
        messages: [{ role: 'system', content: EDITORIAL_STAGE_PROMPTS[stage] }, { role: 'user', content: userContent }],
        tool_choice: 'auto',
        stream: true,
        callId: runId + ':' + stage + ':' + modelCalls.length,
        onEvent: events => {
          for (const ev of events) {
            if (ev.type === 'text' && ev.text) {
              acc += ev.text;
            }
          }
          if (!onProgress || !acc.length) return;
          const now = Date.now();
          if (acc.length - lastProgressChars >= 60 || now - lastProgressAt >= 250) {
            lastProgressAt = now;
            lastProgressChars = acc.length;
            onProgress({ chars: acc.length, label: describeNestedProgress(stage, acc, acc.length) });
          }
        },
      }, options.signal);
      const modelCall: ModelCallRecord = { callId: runId + ':' + stage + ':' + modelCalls.length, stage, attempt: 1, contractVersion: 'v3', startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), result: result.interrupted ? 'transport_error' : 'ok', acceptedCount: result.interrupted ? 0 : 1, quarantinedCount: 0, errorCodes: result.interrupted ? [result.errorCode ?? result.interrupted] : [], usage: result.usage, latencyMs: result.latencyMs, firstTokenMs: result.firstTokenMs ?? undefined, protocol: 'sse', finishReason: result.finishReason, interrupted: result.interrupted, ...(result.modelName ? { responseModelName: result.modelName } : {}) };
      modelCalls.push(modelCall);
      return { content: result.text, modelCall };
    },
  };
  const hooks: AgentLoopHook[] = [
    createDeliveryGuardHook(),
    createRunDedupeHook(context.workflow),
    createDoomLoopHook(),
    ...(options.hooks ?? []),
  ];
  const toolSchemas = { tools: toolDefinitions(registeredToolNames(s, context.workflow, context.auditState, true)) };
  const inputHash = hashText(stableJson({ evidence: options.session.evidence, task: options.session.task }));
  try {
    await startAgentRun({ runId, sessionId: s.sessionId, startedAt, inputHash, candidateHash: s.candidate?.contentHash ?? null, trigger: options.resumeFromStop ? 'resume' : 'user', toolSchemas });
  } catch (error) {
    console.error('[analytics] agent run start failed:', error);
  }
  let auditExecutedThisRun = false;
  const runExecutedTools = new Set<string>();
  let currentTurnFailures: string[] = [];
  let pendingHookStopReason: string | undefined;
  let currentTurnNumber = 0;

  const execute = async (call: StreamToolCall, alreadyAnnounced = false, allowedTools?: ReadonlySet<string>) => {
    if (!alreadyAnnounced && call.name !== 'submit') emit('tool.start', { call, startedAt: Date.now() });
    const hookAllowed = allowedTools ?? new Set(registeredToolNames(s, context.workflow, context.auditState, true));
    let blockedDecision: ReturnType<NonNullable<AgentLoopHook['beforeToolCall']>> = undefined;
    for (const hook of hooks) {
      const res = hook.beforeToolCall?.({
        turn: currentTurnNumber,
        session: s,
        workflow: context.workflow,
        auditState: context.auditState,
        runExecutedTools,
        call,
        allowedTools: hookAllowed,
      });
      if (res?.block) {
        blockedDecision = res;
        break;
      }
    }

    const baseSession = s;
    const prevCandidateHash = baseSession.candidate?.contentHash;
    const readOnly = isReadOnlyTool(call.name);
    let execution: ToolExecution;
    if (blockedDecision?.block) {
      execution = {
        session: baseSession,
        result: {
          tool: (blockedDecision.block.code === 'tool_not_available' && call.name === 'update_context' ? 'read' : call.name) as ToolAction['tool'],
          status: blockedDecision.block.status,
          code: blockedDecision.block.code,
          changedIds: [],
          events: [],
          allowedNext: [],
          diagnostics: blockedDecision.block.message
            ? [{ code: blockedDecision.block.code, message: blockedDecision.block.message, refs: [] }]
            : [],
        },
      };
    } else {
      try {
        execution = await executeAgentTool(baseSession, call, allowedTools ? { ...context, allowedTools } : context);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'tool_execution_failed';
        execution = {
          session: baseSession,
          result: { tool: call.name as ToolAction['tool'], status: 'failed', code: 'tool_execution_error', changedIds: [], events: [], allowedNext: [], diagnostics: [{ code: 'tool_execution_error', message: msg, refs: [] }] },
        };
      }
    }

    if (execution.result.tool === 'audit') auditExecutedThisRun = true;
    if (call.name === 'search') runExecutedTools.add('search');
    if (call.name === 'web_search') runExecutedTools.add('web_search');
    if ((execution.result.tool === 'write' || execution.result.tool === 'edit_draft') && execution.result.status === 'progress' && context.workflow === 'authoring') {
      runExecutedTools.add(execution.result.tool);
    }
    if (execution.result.tool === 'layout' && execution.result.status === 'progress' && context.workflow === 'authoring') {
      runExecutedTools.add('layout');
    }
    if (execution.result.status === 'failed' || execution.result.status === 'rejected') {
      currentTurnFailures.push(`${call.name}:${execution.result.code}`);
    }
    if (readOnly && execution.session !== baseSession) {
      s = mergeReadOnlySessionDelta(s, baseSession, execution.session);
    } else if (!blockedDecision?.block) {
      s = execution.session;
    }
    context.auditState = execution.auditState ?? context.auditState;

    for (const hook of hooks) {
      const after = hook.afterToolCall?.({
        turn: currentTurnNumber,
        session: s,
        workflow: context.workflow,
        auditState: context.auditState,
        runExecutedTools,
        call,
        allowedTools: hookAllowed,
        execution: { ...execution, session: s },
        previousCandidateHash: prevCandidateHash,
      });
      if (after?.diagnostic) {
        const diag = { ...after.diagnostic, gateEffect: 'info' as const, refs: [] };
        s = { ...s, agentDiagnostics: [...(s.agentDiagnostics ?? []), diag], revision: s.revision + 1 };
      }
      if (after?.stopReason && !pendingHookStopReason) {
        pendingHookStopReason = after.stopReason;
      }
    }

    const execModelCall = execution.modelCall;
    if (execModelCall && !modelCalls.some(record => record.callId === execModelCall.callId)) modelCalls.push(execModelCall);
    emit('tool.end', { call, result: execution.result, payload: execution.payload, endedAt: Date.now() });
    options.onToolResult?.(execution.result);
    const cleanResult = {
      tool: execution.result.tool,
      status: execution.result.status,
      code: execution.result.code,
      ...(execution.result.audit ? { issues: execution.result.audit.issues } : {}),
    };
    const toolMessage: Omit<AgentMessage, 'id' | 'sessionId' | 'runId'> = {
      turn: seq,
      role: 'tool',
      toolCallId: call.id,
      content: stableJson({ result: cleanResult, ...(execution.payload !== undefined ? { payload: execution.payload } : {}) }),
      status: 'done',
    };
    if (turnToolBuffer) turnToolBuffer.push({ callIndex: call.index, message: toolMessage });
    else if (!call.id.startsWith('delivery-')) addMessage(toolMessage);
    return execution;
  };
  const bypassOrFiction = explicitWriteBypass(s) || hasFictionGrant(s);
  const turnMessage = latestUnprocessedEditorMessage(s);
  if (turnMessage) {
    const proj = processEditorTurn(sessionAsTurnView(s), { ...turnMessage, evidenceAlreadyAppended: true });
    const applied = applyEditorTurn(s, turnMessage, proj);
    if (applied.session !== s) { s = { ...applied.session, lastRun: report(NEEDS_EDITOR) }; options.onCheckpoint?.(structuredClone(s)); }
    turnNotice = applied.notice;
    if (!bypassOrFiction && applied.next === 'question' && activeBatch(s)) return finish('question');
    if (applied.next === 'stop') return finish(applied.stopCode ?? 'stopped');
  }
  if (!bypassOrFiction && activeBatch(s)) return finish('question');
  if (bypassOrFiction && s.activeBatchId) {
    s = {
      ...s,
      questionBatches: (s.questionBatches ?? []).map(b => b.id === s.activeBatchId ? { ...b, status: 'answered' as const } : b),
      activeBatchId: undefined,
      revision: s.revision + 1,
    };
  }
  if (context.workflow === 'authoring' && !s.candidate && s.mode !== 'audit_only') {
    if (bypassOrFiction || s.task.requirements.length > 0 || isWritingRequest(latestEditorText(s))) {
      const gated = applyRequirementGate(s);
      if (gated !== s) s = gated;
    }
  }
  if (hasFictionGrant(s)) {
    const fictionEvidence = findLastMatch(s.evidence, r => r.kind === 'editor_message' && /允许(?:你)?虚构|可以虚构|虚构内容|虚构没关系|基于常见校园场景自由创作/.test(r.text))
      ?? findLastMatch(s.evidence, r => r.kind === 'editor_message');
    if (fictionEvidence) {
      const ref = { evidenceId: fictionEvidence.id, revision: fictionEvidence.revision, start: 0, end: fictionEvidence.text.length, quote: fictionEvidence.text };
      const existingDecisions = s.gapDecisions ?? [];
      const nextDecisions = existingDecisions.some(d => d.kind === 'proceed' && d.note === FICTION_DECISION_NOTE)
        ? existingDecisions
        : [...existingDecisions, { id: 'gd-fiction-' + fictionEvidence.id, gapId: 'intake:facts', by: 'editor' as const, kind: 'proceed' as const, refs: [ref], note: FICTION_DECISION_NOTE, createdAt: new Date().toISOString() }];
      const omittedIds = new Set(s.task.permittedOmissions.map(o => o.requirementId));
      const newOmissions = s.task.requirements
        .filter(req => req.resolution === 'supply_fact' && !omittedIds.has(req.id))
        .map(req => ({ requirementId: req.id, refs: [ref] }));
      if (nextDecisions !== existingDecisions || newOmissions.length) {
        s = {
          ...s,
          gapDecisions: nextDecisions,
          task: newOmissions.length ? { ...s.task, permittedOmissions: [...s.task.permittedOmissions, ...newOmissions], revision: s.task.revision + 1 } : s.task,
          revision: s.revision + 1,
        };
      }
    }
  } else if (hasUploadedMaterial(s)) {
    const editorRefSource = findLastMatch(s.evidence, r => r.kind === 'editor_message');
    if (editorRefSource) {
      const ref = { evidenceId: editorRefSource.id, revision: editorRefSource.revision, start: 0, end: editorRefSource.text.length, quote: editorRefSource.text };
      const omittedIds = new Set(s.task.permittedOmissions.map(o => o.requirementId));
      const newOmissions = s.task.requirements
        .filter(req => req.resolution === 'supply_fact' && !omittedIds.has(req.id))
        .map(req => ({ requirementId: req.id, refs: [ref] }));
      if (newOmissions.length) {
        s = {
          ...s,
          task: { ...s.task, permittedOmissions: [...s.task.permittedOmissions, ...newOmissions], revision: s.task.revision + 1 },
          revision: s.revision + 1,
        };
      }
    }
  }
  if (s.candidate && (hasFictionGrant(s) || explicitWriteBypass(s))) {
    const latestRef = findLastMatch(s.evidence, r => r.kind === 'editor_message');
    if (latestRef && s.task.requirements.some(req => req.necessity === 'blocking')) {
      const ref = { evidenceId: latestRef.id, revision: latestRef.revision, start: 0, end: latestRef.text.length, quote: latestRef.text };
      const omittedIds = new Set(s.task.permittedOmissions.map(o => o.requirementId));
      const newOmissions = s.task.requirements
        .filter(req => req.necessity === 'blocking' && !omittedIds.has(req.id))
        .map(req => ({ requirementId: req.id, refs: [ref] }));
      if (newOmissions.length) {
        s = {
          ...s,
          task: { ...s.task, permittedOmissions: [...s.task.permittedOmissions, ...newOmissions], revision: s.task.revision + 1 },
          revision: s.revision + 1,
        };
      }
    }
  }
  const initialGaps = deriveGaps(s);
  if (!sameEntitySet(s.gaps, initialGaps)) {
    s = applyToolEvents(s, [{ type: 'gaps_updated', gaps: initialGaps, sessionId: s.sessionId, runId, expectedRevision: s.revision }]);
  }
  if (context.workflow === 'delivery' && s.candidate && !context.auditState && !context.auditWaiver) {
    if (options.signal.aborted) return finish('interrupted');
    const first = await execute({ index: 0, id: 'delivery-audit', name: 'audit', arguments: '{}', status: 'ready' });
    if (options.signal.aborted) return finish('interrupted');
    if (first.outcome === 'await_choice') return finish('await_choice');
  }
  const activeProfile = options.editorialProfile ?? await loadActiveEditorialProfile();
  const initialToolNames = registeredToolNames(s, context.workflow, context.auditState, true);
  const initialTools = toolDefinitions(initialToolNames);
  const shouldInjectStyle =
    context.workflow === 'authoring' &&
    s.mode !== 'audit_only' &&
    !s.candidate &&
    initialToolNames.includes('write') &&
    (s.task.requirements.length > 0 ||
      isWritingRequest(latestEditorText(s)) ||
      bypassOrFiction ||
      (Boolean(s.task.objective) && s.task.objective !== '编辑对话' && s.task.objective !== latestEditorText(s)));
  const distilledStylePrompt = shouldInjectStyle
    ? await loadDistilledStylePromptForTopic(`${latestEditorText(s)} ${s.task.objective || ''}`.trim())
    : undefined;
  const frozenSystemPrompt = buildDynamicSystemPrompt(initialTools, activeProfile, distilledStylePrompt);
  const frozenPriorConversation: StreamChatMessage[] = (options.chatHistory ?? [])
    .filter(m => m.content.trim().length > 0)
    .slice(-8)
    .map(m => ({ role: m.role, content: m.content.slice(0, 3000) }));
  const initialUserTurnText = buildUserTurnContent(s, context.auditState, context.workflow, runExecutedTools, options.chatHistory);
  const initialUploadedImages = (s.sessionImages ?? []).filter(img => img.kind === 'uploaded' && img.src.startsWith('data:image/')).slice(-3);
  const initialUserContent: StreamChatMessage['content'] = initialUploadedImages.length > 0
    ? [
        { type: 'text', text: initialUserTurnText },
        ...initialUploadedImages.map(img => ({ type: 'image_url' as const, image_url: { url: img.src } })),
      ]
    : initialUserTurnText;
  const frozenCandidateHash = s.candidate?.contentHash;
  let lastTurnFailureKey = '';
  let lastStreamErrorCode: string | undefined;
  let layoutNudgeUsed = false;
  const streamStageModel = isCustomStream ? undefined : await loadStageModel('stream');

  for (let turn = 1; turn <= 8; turn++) {
    if (options.signal.aborted || options.isCurrent?.() === false) return finish('interrupted');
    currentTurnNumber = turn;
    currentTurnFailures = [];
    pendingHookStopReason = undefined;

    // For authoring: keep Turn-1 system prompt + tools schema byte-identical across turns (Prompt Cache hit).
    // For delivery: refresh tools/system only when candidate contentHash changed during repair.
    const candidateMutatedSinceTurn1 = Boolean(s.candidate?.contentHash && s.candidate.contentHash !== frozenCandidateHash);
    const dynamicDeliveryTools = context.workflow === 'delivery' && candidateMutatedSinceTurn1;
    const currentToolNames = dynamicDeliveryTools
      ? registeredToolNames(s, context.workflow, context.auditState, true, runExecutedTools)
      : initialToolNames;
    const currentTools = dynamicDeliveryTools ? toolDefinitions(currentToolNames) : initialTools;
    const systemPrompt = dynamicDeliveryTools
      ? buildDynamicSystemPrompt(currentTools, activeProfile, distilledStylePrompt)
      : frozenSystemPrompt;

    const hookReminders: string[] = [];
    for (const hook of hooks) {
      const h = hook.beforeTurn?.({
        turn,
        session: s,
        workflow: context.workflow,
        auditState: context.auditState,
        runExecutedTools,
      });
      if (h?.reminder) hookReminders.push(h.reminder);
    }

    const mappedHistory: StreamChatMessage[] = history.map(message => ({
      role: message.role,
      content: message.content,
      ...(message.role === 'assistant' && message.toolCalls?.length
        ? { tool_calls: message.toolCalls.map(c => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } })) }
        : {}),
      ...(message.role === 'tool' && message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
    }));
    const { messages: compactedHistory } = pruneHistoryForTokenBudget(mappedHistory, options.tokenBudget);

    const tailReminder = turn > 1
      ? buildTailReminder(s, frozenCandidateHash, context.auditState, context.workflow, hookReminders, runExecutedTools)
      : undefined;

    const messages: StreamChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...frozenPriorConversation,
      { role: 'user', content: initialUserContent },
      ...compactedHistory,
      ...(tailReminder ? [{ role: 'user' as const, content: tailReminder }] : []),
    ];

    let streamedText = '';
    turnToolBuffer = [];
    const announcedCalls = new Map<number, string>();
    const lastArgLen = new Map<number, number>();
    const turnAllowedTools = new Set([
      ...currentToolNames,
      ...(s.candidate && currentToolNames.includes('write') ? ['edit_draft'] : []),
    ]);
    const turnExecute = (call: StreamToolCall) => {
      const announcedId = announcedCalls.get(call.index);
      return execute(announcedId && announcedId !== call.id ? { ...call, id: announcedId } : call, Boolean(announcedId), turnAllowedTools);
    };
    const result = await stream({
      ...(streamStageModel ? { model: streamStageModel } : {}),
      messages,
      tools: currentTools,
      tool_choice: 'auto',
      stream: true,
      callId: runId + ':turn-' + turn,
      isReadOnlyTool,
      executeTool: turnExecute,
      onEvent: events => {
        for (const event of events) {
          if (event.type === 'text') {
            streamedText += event.text;
            if (context.workflow === 'authoring' && s.mode !== 'audit_only' && !auditExecutedThisRun) {
              emit('text.delta', { text: event.text, turn, status: 'streaming' });
            }
          } else if (event.type === 'tool_calls') {
            for (const tc of event.toolCalls) {
              const name = tc.name?.trim();
              if (!name || name === 'submit' || !['write', 'edit_draft', 'layout', 'audit', 'review', 'search', 'web_search', 'read', 'ask', 'update_context', 'submit'].includes(name)) continue;
              let callId = announcedCalls.get(tc.index);
              if (!callId) {
                callId = tc.id || `${runId}:turn-${turn}:call-${tc.index}`;
                announcedCalls.set(tc.index, callId);
                lastArgLen.set(tc.index, tc.arguments.length);
                emit('tool.start', { call: { ...tc, id: callId, name }, startedAt: Date.now() });
              } else if (tc.arguments.length - (lastArgLen.get(tc.index) ?? 0) >= 24) {
                lastArgLen.set(tc.index, tc.arguments.length);
                const realIdx = findLastIndexMatch(timeline, e => e.type === 'tool.start' && (e.payload as { call?: { id?: string } })?.call?.id === callId);
                if (realIdx >= 0) {
                  const prevStartedAt = (timeline[realIdx].payload as { startedAt?: number })?.startedAt ?? Date.now();
                  const updatedEvent: AgentRunEvent = { ...timeline[realIdx], payload: { call: { ...tc, id: callId, name }, startedAt: prevStartedAt } };
                  timeline[realIdx] = updatedEvent;
                  s = { ...s, lastRun: report(NEEDS_EDITOR) };
                  options.onRunEvent?.(updatedEvent);
                }
              }
            }
          }
        }
      },
    }, options.signal);
    const bufferedTools = turnToolBuffer.sort((a, b) => a.callIndex - b.callIndex).map(entry => entry.message);
    turnToolBuffer = null;
    for (const [idx, callId] of announcedCalls.entries()) {
      const hasEnd = timeline.some(e => e.type === 'tool.end' && (e.payload as { call?: { id?: string } })?.call?.id === callId);
      if (!hasEnd) {
        const startEvent = findLastMatch(timeline, e => e.type === 'tool.start' && (e.payload as { call?: { id?: string } })?.call?.id === callId);
        const startCall = (startEvent?.payload as { call?: { name?: string; arguments?: string } })?.call;
        const toolName = (startCall?.name ?? 'write') as ToolAction['tool'];
        emit('tool.end', {
          call: { index: idx, id: callId, name: toolName, arguments: startCall?.arguments ?? '' },
          result: { tool: toolName, status: 'failed', code: result.interrupted ?? 'invalid_tool_arguments', changedIds: [], events: [], allowedNext: [], diagnostics: [] },
          endedAt: Date.now(),
        });
      }
    }
    modelCalls.push({ callId: runId + ':turn-' + turn, stage: 'stream', attempt: 1, contractVersion: 'v3', startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), result: result.interrupted ? 'transport_error' : 'ok', acceptedCount: result.interrupted ? 0 : 1, quarantinedCount: 0, errorCodes: result.interrupted ? [result.errorCode ?? result.interrupted] : [], usage: result.usage, latencyMs: result.latencyMs, firstTokenMs: result.firstTokenMs ?? undefined, protocol: 'sse', finishReason: result.finishReason, interrupted: result.interrupted, ...(result.modelName ? { responseModelName: result.modelName } : {}) });
    if (result.errorCode) lastStreamErrorCode = result.errorCode;
    const normalizedToolCalls = result.toolCalls.map(tc => {
      const announcedId = announcedCalls.get(tc.index);
      return announcedId && announcedId !== tc.id ? { ...tc, id: announcedId } : tc;
    });
    addMessage({ turn, role: 'assistant', content: result.text, toolCalls: normalizedToolCalls, status: result.interrupted ? 'interrupted' : 'done' });
    for (const toolMsg of bufferedTools) addMessage(toolMsg);
    if (result.text && !streamedText && context.workflow === 'authoring' && s.mode !== 'audit_only' && !auditExecutedThisRun) {
      emit('text.delta', { text: result.text, turn, status: result.interrupted ? 'streaming' : 'done' });
    }
    if (result.interrupted) return finish('interrupted');
    if (activeBatch(s)) return finish('question');
    if (submittedOutcome(s)) return finish('ready');

    const steeredTexts = !options.signal.aborted ? (options.drainSteering?.() ?? []) : [];
    if (steeredTexts.length) {
      for (const hook of hooks) hook.onSteering?.();
      for (const steerText of steeredTexts) {
        const steerId = 'steer-' + hashText(steerText + ':' + Date.now() + ':' + s.revision).slice(0, 16);
        s = {
          ...s,
          evidence: [
            ...s.evidence,
            {
              id: steerId,
              revision: 1,
              text: steerText,
              contentHash: hashText(steerText),
              kind: 'editor_message',
              provenance: { messageId: steerId },
              context: { scenario: 'real' },
            },
          ],
          evidenceRevision: s.evidenceRevision + 1,
          agentDiagnostics: [
            ...(s.agentDiagnostics ?? []),
            { owner: 'queue:steering', code: 'steering_injected', message: steerText.slice(0, 200), refs: [], gateEffect: 'info' },
          ],
          revision: s.revision + 1,
        };
        addMessage({ turn, role: 'user', content: `<steering>用户运行中补充指令：${steerText}</steering>`, status: 'done' });
      }
      lastTurnFailureKey = '';
      continue;
    }

    if (pendingHookStopReason) return finish(pendingHookStopReason);
    if (auditExecutedThisRun && s.mode === 'audit_only') {
      return finish('audit_completed');
    }
    if (
      !layoutNudgeUsed &&
      context.workflow === 'authoring' &&
      !result.toolCalls.length &&
      turnAllowedTools.has('layout') &&
      !runExecutedTools.has('layout') &&
      s.candidate &&
      (
        explicitLayoutRequest(s) ||
        /这一版我换成|已为你重新排版|已切换为|刊头改为|配色[:：]|章节标题[:：]|重新生成了一版|已更新排版/.test(result.text)
      )
    ) {
      layoutNudgeUsed = true;
      addMessage({
        turn,
        role: 'user',
        content: '<system-reminder>你刚才仅用文字描述了排版方案，但尚未实际调用 layout 工具，右侧预览并未更新。请立即调用 layout 工具执行排版，不要只做口头回复。</system-reminder>',
        status: 'done',
      });
      lastTurnFailureKey = '';
      continue;
    }
    if (!result.toolCalls.length) return finish(result.text ? 'natural_response' : undefined);
    const failureKey = currentTurnFailures.length === result.toolCalls.length ? currentTurnFailures.join('|') : '';
    if (failureKey && failureKey === lastTurnFailureKey) return finish('no_progress');
    lastTurnFailureKey = failureKey;
  }
  return finish('no_progress');

  async function finish(reason?: string): Promise<EditorialOutcome> {
    if (context.workflow === 'authoring' && !s.candidate && s.mode !== 'audit_only' && !options.signal.aborted && !activeBatch(s)) {
      const openAskableIds = deriveGaps(s)
        .filter(gap => gap.blocking && gap.state === 'open' && gap.askable !== false)
        .map(gap => gap.id);
      if (openAskableIds.length > 0) {
        try {
          const question = buildQuestion(s, openAskableIds);
          const fallbackCall: StreamToolCall = { index: 0, id: 'auto-ask-' + runId, name: 'ask', arguments: '{}', status: 'ready' };
          emit('tool.start', { call: fallbackCall, startedAt: Date.now() });
          s = applyToolEvents(s, [{ type: 'question_recorded', question, sessionId: s.sessionId, runId, expectedRevision: s.revision }]);
          const askRes = { tool: 'ask' as const, status: 'progress' as const, code: 'waiting_editor', changedIds: [], events: [], allowedNext: [], diagnostics: [] };
          emit('tool.end', { call: fallbackCall, result: askRes, payload: question, endedAt: Date.now() });
          options.onToolResult?.(askRes);
        } catch { /* ignore if question cannot be built */ }
      }
    }
    const batch = activeBatch(s);
    if (batch) {
      s.lastRun = report(NEEDS_EDITOR); emit('run.end', { reason: 'question' });
      return { type: 'question', session: s, question: questionProjection(batch), ...(turnNotice ? { notice: turnNotice } : {}) };
    }
    const waiverMatches = Boolean(context.auditWaiver && (!context.auditWaiver.contentHash || context.auditWaiver.contentHash === s.candidate?.contentHash));
    let auditClean = false;
    if (context.workflow === 'delivery' && s.candidate && reason !== 'await_choice' && reason !== 'interrupted' && reason !== 'question' && !options.signal.aborted) {
      if (!waiverMatches && (context.auditState?.contentHash !== s.candidate.contentHash || context.auditState?.result.parseStatus === 'failed')) {
        const reaudit = await execute({ index: 0, id: 'delivery-reaudit', name: 'audit', arguments: '{}', status: 'ready' });
        if (options.signal.aborted) { reason = 'interrupted'; }
        else if (reaudit.outcome === 'await_choice') return finish('await_choice');
      }
      auditClean = waiverMatches || Boolean(
        context.auditState &&
        context.auditState.contentHash === s.candidate.contentHash &&
        context.auditState.result.parseStatus !== 'failed' &&
        !context.auditState.result.issues.some(i => i.severity === 'high')
      );
      if (!options.signal.aborted && auditClean) {
        if (!s.review || !sameInputKey(s.review.inputKey, currentInputKey(s))) {
          await execute({ index: 0, id: 'delivery-review', name: 'review', arguments: '{}', status: 'ready' });
        }
        if (!options.signal.aborted && !s.review?.blocking.length && !s.review?.issues.some(i => i.severity === 'blocking') && (!s.layout || s.layout.contentHash !== s.candidate.contentHash)) {
          await execute({ index: 0, id: 'delivery-layout', name: 'layout', arguments: '{}', status: 'ready' });
        }
      }
    }
    const candidate = s.candidate;
    if (context.workflow === 'delivery' && candidate && reason !== 'await_choice' && reason !== 'interrupted' && reason !== 'question' && !options.signal.aborted && auditClean && !submittedOutcome(s) && canHandoff(s).blockers.length === 0) {
      const submitted = await execute({ index: 0, id: 'delivery-submit', name: 'submit', arguments: '{}', status: 'ready' });
      s = submitted.session;
    }
    const auditOnlyReady = context.workflow === 'audit_only' && Boolean(candidate) && Boolean(context.auditState) && context.auditState?.contentHash === candidate?.contentHash && ['ok', 'degraded'].includes(context.auditState?.result.parseStatus ?? '');
    const ready = context.workflow === 'delivery' && submittedOutcome(s) || auditOnlyReady;
    if (context.workflow === 'audit_only' && !auditOnlyReady) reason = 'audit_parse_failed';
    const final = ready ? 'ready' : NEEDS_EDITOR;
    let assistantMessage = findLastMatch(history, m => m.role === 'assistant' && Boolean(m.content.trim()))?.content.trim();
    if (reason === 'interrupted' && !options.signal.aborted && !assistantMessage) {
      const errorMessages: Record<string, string> = {
        model_not_configured: '当前服务端未配置默认模型密钥，请前往「设置」页面填写个人 API Key 后重试。',
        invalid_api_key: '个人 API Key 格式无效，请在「设置」页面检查并更新后重试。',
        slow_down: '请求过于频繁，请稍后再试。',
        sign_in_required: '登录状态已失效，请重新登录后重试。',
      };
      assistantMessage = (lastStreamErrorCode && errorMessages[lastStreamErrorCode]) || '模型服务连接异常或暂不可用，请稍后重试。';
    }
    if (reason === 'doom_loop' && !assistantMessage) {
      assistantMessage = '检测到连续重复且无新进展的操作步骤，已提前暂停，请调整要求或补充指令后继续。';
    }
    if (auditExecutedThisRun && !assistantMessage && s.mode !== 'audit_only' && context.workflow === 'authoring') {
      assistantMessage = '已完成稿件审核，请点击上方审核步骤右侧的「查看报告」查看详细结果。';
    }
    if (context.workflow === 'delivery' && ready && !assistantMessage) {
      const wroteInDelivery = timeline.some(
        e => e.type === 'tool.end' &&
          ['write', 'edit_draft'].includes((e.payload as { result?: { tool?: string } }).result?.tool ?? '') &&
          (e.payload as { result?: { tool?: string; status?: string } }).result?.status === 'progress'
      );
      assistantMessage = wroteInDelivery
        ? `已完成问题修复，并通过审核复检、交付检查与秀米排版。当前成稿（第 ${s.candidate?.revision ?? 1} 版）已确认，可在右侧预览、复制 HTML 或导出 Word。`
        : `已完成交付检查与秀米排版，当前成稿（第 ${s.candidate?.revision ?? 1} 版）已确认，可在右侧预览、复制 HTML 或导出 Word。`;
    }
    s = { ...s, phase: ready ? 'pending_confirmation' : 'waiting_input' };
    emit('run.end', { reason: reason ?? final, candidateHash: s.candidate?.contentHash ?? null }, final);
    if (s.lastRun) {
      try {
        await finishAgentRun(s.lastRun, { inputHash, candidateHash: s.candidate?.contentHash ?? null, gateBlockCount: canHandoff(s).blockers.length, trigger: options.resumeFromStop ? 'resume' : 'user', toolSchemas });
      } catch (error) {
        console.error('[analytics] agent run finish failed:', error);
      }
    }
    if (s.candidate && ready) return { type: 'draft', session: s, artifact: s.candidate, handoff: { status: 'pending' }, ...(assistantMessage ? { assistantMessage } : {}) };
    if (s.candidate && context.workflow !== 'audit_only') return { type: 'draft', session: s, artifact: s.candidate, handoff: { status: 'pending' }, ...(assistantMessage ? { assistantMessage } : {}) };
    return { type: 'incomplete', session: s, reason: reason ?? 'no_candidate', ...(assistantMessage ? { assistantMessage } : {}) };
  }
}
function submittedOutcome(s: EditorialSession): boolean { return s.phase === 'pending_confirmation' || s.phase === 'confirmed'; }
