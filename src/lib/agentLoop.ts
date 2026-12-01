import { streamChat, type StreamChatMessage, type StreamChatRequest, type StreamToolCall } from '@/lib/streamChat';
import { applyToolEvents, startEditorialRun } from '@/lib/editorialState';
import { executeAgentTool, registeredToolNames, toolDefinitions, type ToolExecutionContext } from '@/lib/agentExecutor';
import { activeBatch, applyEditorTurn, ensureQuestionState, latestUnprocessedEditorMessage, questionProjection, sessionAsTurnView } from '@/lib/editorialTurnState';
import { processEditorTurn } from '@/lib/editorialTurnProcessor';
import { applyRequirementGate, explicitWriteBypass, FICTION_DECISION_NOTE, hasUploadedMaterial, isWritingRequest } from '@/lib/editorialRequirementsGate';
import { buildQuestion, deriveGaps } from '@/lib/editorialGaps';
import { canHandoff, type ControllerOptions } from '@/lib/editorialController';
import { applyEditorTaskPatch } from '@/lib/editorialTask';
import { taskContractValid } from '@/lib/editorialContract';
import { startAgentRun, finishAgentRun } from '@/lib/analytics';
import { EDITORIAL_STAGE_PROMPTS } from '@/lib/editorialPrompts';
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
  distilledStylePrompt?: string,
): string {
  const toolLines = currentTools.length
    ? currentTools.map(t => `- ${t.function.name}: ${t.function.description}`).join('\n')
    : '- （当前回合无可用工具，请直接用自然语言回复用户）';
  const sections = [
    '你是 FoeFlow 创作 Agent（「未来教育引领者」——华东师范大学教育学部团委、学生事务部官方公众号 ecnujyxz 的专属智能内容助手）。自然语言只用于对话；需要改变候选稿或生成排版时必须调用结构化工具。',
    `<tools>\n${toolLines}\n</tools>`,
    [
      '<rules>',
      '1. 仅限使用上方 <tools> 中列出的工具；未列出的工具在当前阶段不可用，切勿尝试调用或空口承诺。',
      '2. 普通问候、功能咨询或开放探讨时，直接用亲切自然的中文回复，不调用 ask 或 write。',
      '3. 若 <tools> 中仅含 ask / update_context（存在待补充的阻塞缺口且用户未要求“直接写”），请立即调用 ask 发起追问卡片。',
      '4. 若 <tools> 中含 write：新建初稿若需同时参考工作台范文（search）与节气/专题背景（web_search），请在同一回合内并行发起这两个工具调用，随后直接调用 write 成稿；除非用户明确要求读取工作台某篇特定文档核对事实，否则调用 search 后无需再额外调用 read 逐篇读取范文。已有候选稿且仅需局部修改时，优先使用 write 的 edits 参数精准替换；写稿完成后直接用自然语言向用户简要汇报，不要在同一轮重复调用 write。',
      '5. 当用户要求生成排版、优化版式、调整视觉样式或更换/隐藏装饰贴纸（如留白、间距、行距、对齐、居中、章节卡片、分割线、底色、配色、配图、顶部刊头或小标题贴纸等）且 <tools> 含 layout 时，必须直接调用 layout 工具（通过 style 传入版式要求，并根据文章题材或用户指令自主设置 heroMode、sectionMode、stickers 与 quoteDecor，避免每次使用相同挂件），不要调用 write 工具重写或复述正文！仅当用户同时要求修改正文文字时，才先调 write 再调 layout；若用户要求审核且 <tools> 含 audit，调用 audit 并总结审核结果（除非用户要求改稿，否则不调用 write 覆盖原稿）。',
      '</rules>',
    ].join('\n'),
  ];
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
  const nonEmptyChat = (chatHistory ?? []).filter(m => m.content.trim().length > 0);
  const editorMessages = s.evidence.filter(e => e.kind === 'editor_message' && e.text.trim().length > 0);
  let earlyTexts: string[] = [];
  if (nonEmptyChat.length > 8) {
    earlyTexts = nonEmptyChat
      .slice(0, -8)
      .filter(m => m.role === 'user')
      .map(m => m.content.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .slice(0, 2);
  }
  if (!earlyTexts.length && editorMessages.length > 4) {
    const latest = latestEditorText(s);
    earlyTexts = editorMessages
      .slice(0, 2)
      .map(e => e.text.replace(/\s+/g, ' ').trim())
      .filter(t => Boolean(t) && t !== latest);
  }
  if (!earlyTexts.length) return undefined;
  return earlyTexts.map(t => t.slice(0, 150)).join('；').slice(0, 300);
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
  if (workflow === 'delivery') {
    const highIssues = auditState?.result.issues.filter(i => i.severity === 'high') ?? [];
    if (highIssues.length) {
      const issueSummary = highIssues.slice(0, 6).map((i, idx) => `${idx + 1}. [${i.excerpt}] ${i.message}${i.suggestion ? `（建议：${i.suggestion}）` : ''}`).join('\n');
      contextLines.push(`当前处于确认成稿修复阶段：审核发现高危问题，请优先调用 write 工具传入 edits（局部增删改对应问题语句，无需重写全文）完成修复，随后依次完成审核、审稿与排版。\n高危问题清单：\n${issueSummary}`);
    } else {
      contextLines.push('当前处于确认成稿交付阶段：请勿修改正文，直接按顺序调用 review（若未审稿）与 layout（若未排版）完成成稿确认。');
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

/** Thin tool-call loop: chat deltas are messages only; only structured tool results can mutate EditorialSession state. */
export async function runAgentLoop(options: AgentLoopOptions): Promise<EditorialOutcome> {
  const stream = options.stream ?? streamChat, runId = options.runId ?? 'loop-' + crypto.randomUUID(), startedAt = Date.now();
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
  let turnToolBuffer: Omit<AgentMessage, 'id' | 'sessionId' | 'runId'>[] | null = null;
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
    auditState: options.auditSeed, auditWaiver: options.auditWaiver,
    onAuditRecord: options.onAuditRecord,
    modelText: async (stage, data) => {
      const userContent = typeof data.prompt === 'string' ? data.prompt : stableJson(data);
      const result = await stream({ messages: [{ role: 'system', content: EDITORIAL_STAGE_PROMPTS[stage] }, { role: 'user', content: userContent }], tool_choice: 'auto', stream: true, callId: runId + ':' + stage + ':' + modelCalls.length }, options.signal);
      const modelCall: ModelCallRecord = { callId: runId + ':' + stage + ':' + modelCalls.length, stage, attempt: 1, contractVersion: 'v3', startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), result: result.interrupted ? 'transport_error' : 'ok', acceptedCount: result.interrupted ? 0 : 1, quarantinedCount: 0, errorCodes: result.interrupted ? [result.interrupted] : [], usage: result.usage, latencyMs: result.latencyMs, firstTokenMs: result.firstTokenMs ?? undefined, protocol: 'sse', finishReason: result.finishReason, interrupted: result.interrupted };
      modelCalls.push(modelCall);
      return { content: result.text, modelCall };
    },
  };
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
  const execute = async (call: StreamToolCall, alreadyAnnounced = false) => {
    if (!alreadyAnnounced && call.name !== 'submit') emit('tool.start', { call, startedAt: Date.now() });
    let execution: Awaited<ReturnType<typeof executeAgentTool>>;
    try {
      execution = await executeAgentTool(s, call, context);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'tool_execution_failed';
      execution = {
        session: s,
        result: { tool: call.name as ToolAction['tool'], status: 'failed', code: 'tool_execution_error', changedIds: [], events: [], allowedNext: [], diagnostics: [{ code: 'tool_execution_error', message: msg, refs: [] }] },
      };
    }
    if (execution.result.tool === 'audit') auditExecutedThisRun = true;
    if (call.name === 'search') runExecutedTools.add('search');
    if (call.name === 'web_search') runExecutedTools.add('web_search');
    if (execution.result.tool === 'write' && execution.result.status === 'progress' && context.workflow === 'authoring') {
      runExecutedTools.add('write');
    }
    if (execution.result.tool === 'layout' && execution.result.status === 'progress' && context.workflow === 'authoring') {
      runExecutedTools.add('layout');
    }
    if (execution.result.status === 'failed' || execution.result.status === 'rejected') {
      currentTurnFailures.push(`${call.name}:${execution.result.code}`);
    }
    s = execution.session; context.auditState = execution.auditState ?? context.auditState;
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
    if (turnToolBuffer) turnToolBuffer.push(toolMessage);
    else addMessage(toolMessage);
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
  if (hasFictionGrant(s) || hasUploadedMaterial(s)) {
    const fictionEvidence = findLastMatch(s.evidence, r => r.kind === 'import' && Boolean(r.provenance.documentId?.startsWith('upload:')))
      ?? findLastMatch(s.evidence, r => r.kind === 'editor_message' && /允许(?:你)?虚构|可以虚构|虚构内容|虚构没关系|基于常见校园场景自由创作/.test(r.text))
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
  }
  if (s.candidate && (context.workflow === 'delivery' || hasFictionGrant(s) || explicitWriteBypass(s))) {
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
    const first = await execute({ index: 0, id: 'delivery-audit', name: 'audit', arguments: '{}', status: 'ready' });
    if (first.outcome === 'await_choice') return finish('await_choice');
  }
  let distilledStylePrompt: string | undefined;
  let lastTurnFailureKey = '';
  for (let turn = 1; turn <= 8; turn++) {
    currentTurnFailures = [];
    const currentToolNames = registeredToolNames(s, context.workflow, context.auditState, true, runExecutedTools);
    const currentTools = toolDefinitions(currentToolNames);
    const shouldInjectStyle =
      context.workflow === 'authoring' &&
      s.mode !== 'audit_only' &&
      !s.candidate &&
      currentToolNames.includes('write') &&
      (s.task.requirements.length > 0 ||
        isWritingRequest(latestEditorText(s)) ||
        bypassOrFiction ||
        (Boolean(s.task.objective) && s.task.objective !== '编辑对话' && s.task.objective !== latestEditorText(s)));
    if (shouldInjectStyle && !distilledStylePrompt) {
      distilledStylePrompt = await loadDistilledStylePromptForTopic(
        `${latestEditorText(s)} ${s.task.objective || ''}`.trim()
      );
    }
    let recentMessages = history.slice(-6);
    while (recentMessages.length && recentMessages[0].role === 'tool') recentMessages = recentMessages.slice(1);
    const recent: StreamChatMessage[] = recentMessages.map(message => ({
      role: message.role,
      content: message.content.slice(0, message.role === 'tool' ? 2000 : 4000),
      ...(message.role === 'assistant' && message.toolCalls?.length
        ? { tool_calls: message.toolCalls.map(c => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.arguments } })) }
        : {}),
      ...(message.role === 'tool' && message.toolCallId ? { tool_call_id: message.toolCallId } : {}),
    }));
    const priorConversation: StreamChatMessage[] = (options.chatHistory ?? [])
      .filter(m => m.content.trim().length > 0)
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content.slice(0, 3000) }));
    const userTurnText = buildUserTurnContent(s, context.auditState, context.workflow, runExecutedTools, options.chatHistory);
    const uploadedImages = (s.sessionImages ?? []).filter(img => img.kind === 'uploaded' && img.src.startsWith('data:image/')).slice(-3);
    const userMessageContent: StreamChatMessage['content'] = uploadedImages.length > 0
      ? [
          { type: 'text', text: userTurnText },
          ...uploadedImages.map(img => ({ type: 'image_url' as const, image_url: { url: img.src } })),
        ]
      : userTurnText;
    const messages: StreamChatMessage[] = [
      { role: 'system', content: buildDynamicSystemPrompt(currentTools, shouldInjectStyle ? distilledStylePrompt : undefined) },
      ...priorConversation,
      { role: 'user', content: userMessageContent },
      ...recent,
    ];
    let streamedText = '';
    turnToolBuffer = [];
    const announcedCalls = new Map<number, string>();
    const lastArgLen = new Map<number, number>();
    const turnExecute = (call: StreamToolCall) => {
      const announcedId = announcedCalls.get(call.index);
      return execute(announcedId && announcedId !== call.id ? { ...call, id: announcedId } : call, Boolean(announcedId));
    };
    const result = await stream({ messages, tools: currentTools, tool_choice: 'auto', stream: true, callId: runId + ':turn-' + turn, executeTool: turnExecute, onEvent: events => {
      for (const event of events) {
        if (event.type === 'text') {
          streamedText += event.text;
          if (context.workflow === 'authoring' && s.mode !== 'audit_only' && !auditExecutedThisRun) {
            emit('text.delta', { text: event.text, turn, status: 'streaming' });
          }
        } else if (event.type === 'tool_calls') {
          for (const tc of event.toolCalls) {
            const name = tc.name?.trim();
            if (!name || name === 'submit' || !['write', 'layout', 'audit', 'review', 'search', 'web_search', 'read', 'ask', 'update_context', 'submit'].includes(name)) continue;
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
    } }, options.signal);
    const bufferedTools = turnToolBuffer;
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
    modelCalls.push({ callId: runId + ':turn-' + turn, stage: 'stream', attempt: 1, contractVersion: 'v3', startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), result: result.interrupted ? 'transport_error' : 'ok', acceptedCount: result.interrupted ? 0 : 1, quarantinedCount: 0, errorCodes: result.interrupted ? [result.interrupted] : [], usage: result.usage, latencyMs: result.latencyMs, firstTokenMs: result.firstTokenMs ?? undefined, protocol: 'sse', finishReason: result.finishReason, interrupted: result.interrupted });
    addMessage({ turn, role: 'assistant', content: result.text, toolCalls: result.toolCalls, status: result.interrupted ? 'interrupted' : 'done' });
    for (const toolMsg of bufferedTools) addMessage(toolMsg);
    if (result.text && !streamedText && context.workflow === 'authoring' && s.mode !== 'audit_only' && !auditExecutedThisRun) {
      emit('text.delta', { text: result.text, turn, status: result.interrupted ? 'interrupted' : 'done' });
    }
    if (result.interrupted) return finish('interrupted');
    if (activeBatch(s)) return finish('question');
    if (submittedOutcome(s)) return finish('ready');
    if (auditExecutedThisRun && s.mode === 'audit_only') {
      return finish('audit_completed');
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
    if (context.workflow === 'delivery' && s.candidate && reason !== 'await_choice' && reason !== 'interrupted' && reason !== 'question') {
      if (!context.auditWaiver && context.auditState?.contentHash !== s.candidate.contentHash) {
        const reaudit = await execute({ index: 0, id: 'delivery-reaudit', name: 'audit', arguments: '{}', status: 'ready' });
        if (reaudit.outcome === 'await_choice') return finish('await_choice');
      }
      const auditClean = Boolean(context.auditWaiver) || Boolean(
        context.auditState &&
        context.auditState.contentHash === s.candidate.contentHash &&
        context.auditState.result.parseStatus !== 'failed' &&
        !context.auditState.result.issues.some(i => i.severity === 'high')
      );
      if (auditClean) {
        if (!s.review || !sameInputKey(s.review.inputKey, currentInputKey(s))) {
          await execute({ index: 0, id: 'delivery-review', name: 'review', arguments: '{}', status: 'ready' });
        }
        if (!s.review?.blocking.length && !s.review?.issues.some(i => i.severity === 'blocking') && (!s.layout || s.layout.contentHash !== s.candidate.contentHash)) {
          await execute({ index: 0, id: 'delivery-layout', name: 'layout', arguments: '{}', status: 'ready' });
        }
      }
    }
    const candidate = s.candidate;
    if (context.workflow === 'delivery' && candidate && !submittedOutcome(s) && canHandoff(s).blockers.length === 0) {
      const submitted = await execute({ index: 0, id: 'delivery-submit', name: 'submit', arguments: '{}', status: 'ready' });
      s = submitted.session;
    }
    const auditOnlyReady = context.workflow === 'audit_only' && Boolean(candidate) && Boolean(context.auditState) && context.auditState?.contentHash === candidate?.contentHash && ['ok', 'degraded'].includes(context.auditState?.result.parseStatus ?? '');
    const ready = context.workflow === 'delivery' && submittedOutcome(s) || auditOnlyReady;
    if (context.workflow === 'audit_only' && !auditOnlyReady) reason = 'audit_parse_failed';
    const final = ready ? 'ready' : NEEDS_EDITOR;
    let assistantMessage = findLastMatch(history, m => m.role === 'assistant' && Boolean(m.content.trim()))?.content.trim();
    if (reason === 'interrupted' && !options.signal.aborted && !assistantMessage) {
      assistantMessage = '模型服务连接异常或暂不可用，请稍后重试。';
    }
    if (auditExecutedThisRun && !assistantMessage && s.mode !== 'audit_only' && context.workflow === 'authoring') {
      assistantMessage = '已完成稿件审核，请点击上方审核步骤右侧的「查看报告」查看详细结果。';
    }
    if (context.workflow === 'delivery' && ready && !assistantMessage) {
      const wroteInDelivery = timeline.some(
        e => e.type === 'tool.end' &&
          (e.payload as { result?: { tool?: string; status?: string } }).result?.tool === 'write' &&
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
