import { buildAuditPrompt } from './apiClient';
import { saveAuditRecord } from './auditStorage';
import { applyFactPatch } from './editorialFacts';
import { applyTaskPatch } from './editorialTask';
import { applyRequirementGate } from './editorialRequirementsGate';
import { allowedActions, canHandoff } from './editorialController';
import { applyToolEvents } from './editorialState';
import { buildQuestion, deriveGaps } from './editorialGaps';
import { parseDraftArtifact } from './editorialDocument';
import { makePublicDocument } from './editorialOutput';
import { createFreeLayoutStamp } from './freeLayout';
import { parseAuditResult } from './auditParser';
import { DEFAULT_PROMPTS } from './promptStorage';
import { AUDIT_RULE_IDS, type AuditRecord } from '@/types';
import { localSourcePort, readSourceDocument, recordSourceConsumption, type SourcePort } from './editorialSources';
import { currentInputKey, DEFAULT_RUN_BUDGET, hashText, ReviewStampSchema, type AuditToolResult, type EditorialSession, type ToolResult } from './editorialTypes';
import type { ModelCallRecord } from './editorialTypesV3';
import type { StreamToolCall } from './streamChat';

export interface ToolExecutionContext {
  runId: string; workflow: 'authoring' | 'delivery' | 'audit_only'; sources?: SourcePort;
  modelText: (stage: 'audit' | 'review' | 'layout', data: Record<string, unknown>) => Promise<{ content: string; modelCall: ModelCallRecord }>;
  onAuditRecord?: (record: AuditRecord) => Promise<void>;
  auditState?: { contentHash: string; result: AuditToolResult };
  auditWaiver?: { reason: string };
}
export interface ToolExecution { session: EditorialSession; result: ToolResult; payload?: unknown; auditState?: ToolExecutionContext['auditState']; outcome?: 'question' | 'await_choice' | 'ready'; modelCall?: ModelCallRecord }
const result = (tool: ToolResult['tool'], status: ToolResult['status'], code: string, audit?: AuditToolResult): ToolResult => ({ tool, status, code, changedIds: [], events: [], allowedNext: [], diagnostics: [], ...(audit ? { audit } : {}) });
const forbidden = (session: EditorialSession, tool: ToolResult['tool'] | 'update_context', code = 'mode_forbidden'): ToolExecution => ({ session, result: result(tool === 'update_context' ? 'read' : tool, 'rejected', code) });

export function registeredToolNames(session: EditorialSession, workflow: ToolExecutionContext['workflow']): string[] {
  if (session.mode === 'audit_only' || workflow === 'audit_only') return ['audit', 'read', 'ask'];
  if (workflow === 'authoring') return ['update_context', 'search', 'read', 'write', 'ask'];
  return ['audit', 'review', 'layout', 'write', 'read', 'ask', 'submit'];
}

export async function executeAgentTool(session: EditorialSession, call: StreamToolCall, context: ToolExecutionContext): Promise<ToolExecution> {
  const tool = call.name as ToolResult['tool'] | 'update_context';
  if (session.mode === 'audit_only' || context.workflow === 'audit_only') {
    if (!['audit', 'read', 'ask'].includes(tool)) return forbidden(session, tool);
  } else if (!registeredToolNames(session, context.workflow).includes(tool)) return forbidden(session, tool, 'unknown_tool');
  const args = call.parsedArguments && typeof call.parsedArguments === 'object' && !Array.isArray(call.parsedArguments) ? call.parsedArguments as Record<string, unknown> : {};
  if (tool === 'search') {
    const sources = await (context.sources ?? localSourcePort).search(String(args.query ?? session.task.objective), new AbortController().signal);
    return { session, result: result('search', sources.length ? 'progress' : 'no_progress', sources.length ? 'search_completed' : 'search_empty'), payload: sources };
  }
  if (tool === 'read') {
    const loaded = await readSourceDocument(session, String(args.documentId ?? ''), new AbortController().signal, context.sources ?? localSourcePort);
    if (loaded.events.length) session = applyToolEvents(session, loaded.events);
    if (loaded.loadedSources?.length) {
      const consumed = recordSourceConsumption(session, loaded.loadedSources, 'brief', JSON.stringify(loaded.loadedSources.map(item => session.evidence.find(e => e.id === item.evidenceId)?.text ?? '')));
      if (consumed.events.length) session = applyToolEvents(session, consumed.events);
      loaded.events = [...loaded.events, ...consumed.events];
    }
    return { session, result: loaded, payload: loaded.loadedSources ?? [] };
  }
  if (tool === 'update_context') {
    if (args.factPatch) session = applyFactPatch(session, args.factPatch as never);
    if (args.taskPatch) session = applyTaskPatch(session, args.taskPatch as never);
    const gated = applyRequirementGate(session); if (gated !== session) session = gated;
    return { session, result: result('read', 'progress', 'context_updated') };
  }
  if (tool === 'ask') {
    const question = buildQuestion(session, Array.isArray(args.gapIds) ? args.gapIds.map(String) : deriveGaps(session).filter(gap => gap.blocking && gap.state === 'open').map(gap => gap.id));
    session = applyToolEvents(session, [{ type: 'question_recorded', question, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('ask', 'progress', 'waiting_editor'), payload: question, outcome: 'question' };
  }
  if (tool === 'write') {
    if (context.auditWaiver) return forbidden(session, tool, 'audit_waiver_locked');
    const gated = applyRequirementGate(session); if (gated !== session) session = gated;
    if (!allowedActions(session, DEFAULT_RUN_BUDGET, undefined, false, true).includes('write')) {
      return { session, result: result('write', 'rejected', 'blocking_gaps'), outcome: 'question' };
    }
    const artifact = parseDraftArtifact(JSON.stringify(args), { id: 'candidate', revision: (session.candidate?.revision ?? 0) + 1, claims: session.claims }).artifact;
    if (!artifact) return forbidden(session, tool, 'invalid_artifact');
    session = applyToolEvents(session, [{ type: 'candidate_updated', artifact, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('write', 'progress', 'candidate_updated') };
  }
  if (tool === 'audit') {
    if (!session.candidate) return forbidden(session, tool, 'audit_requires_candidate');
    if (context.auditState?.contentHash === session.candidate.contentHash) return { session, result: result('audit', 'no_progress', 'audit_reused', context.auditState.result), auditState: context.auditState };
    const prompt = await buildAuditPrompt(session.candidate.title + '\n' + session.candidate.bodyMarkdown, [...AUDIT_RULE_IDS], DEFAULT_PROMPTS.auditPrompt);
    const response = await context.modelText('audit', { prompt });
    const parsed = parseAuditResult(response.content);
    const audit: AuditToolResult = {
      parseStatus: parsed.parseStatus ?? 'ok', issues: parsed.issues.map(issue => ({ ruleId: issue.ruleId ?? null, severity: issue.severity, excerpt: (issue.location || issue.message).slice(0, 2000), message: issue.message.slice(0, 2000), suggestion: issue.suggestion.slice(0, 2000) })),
      filteredOutCount: parsed.filteredOutCount ?? 0, usage: response.modelCall.usage ?? null, latencyMs: response.modelCall.latencyMs ?? null,
      modelName: response.modelCall.modelName ?? null, responseModelName: response.modelCall.responseModelName ?? null,
    };
    await (context.onAuditRecord ?? saveAuditRecord)({
      id: `audit-${context.runId}-${hashText(session.candidate.contentHash).slice(0, 12)}`, inputType: 'text', inputContent: session.candidate.title + '\n' + session.candidate.bodyMarkdown,
      resultJson: parsed, usage: audit.usage, latencyMs: audit.latencyMs, modelName: audit.modelName, feedback: {}, sessionId: session.sessionId,
      inputHash: session.candidate.contentHash, promptHash: hashText(prompt), createdAt: Date.now(),
    });
    const auditState = { contentHash: session.candidate.contentHash, result: audit };
    const high = audit.parseStatus !== 'failed' && audit.issues.some(issue => issue.severity === 'high');
    return { session, result: result('audit', audit.parseStatus === 'failed' ? 'failed' : 'progress', audit.parseStatus === 'failed' ? 'audit_parse_failed' : 'audit_recorded', audit), auditState, outcome: high ? 'await_choice' : undefined, modelCall: response.modelCall };
  }
  if (tool === 'review' || tool === 'layout') {
    if (!session.candidate) return forbidden(session, tool, 'candidate_required');
    if (context.auditWaiver) {
      session = applyToolEvents(session, [{ type: 'agent_diagnostic_recorded', diagnostic: { owner: 'delivery:audit_waiver', code: 'audit_high_waived', message: context.auditWaiver.reason, refs: [] }, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    } else if (!context.auditState || context.auditState.contentHash !== session.candidate.contentHash) return forbidden(session, tool, 'audit_required');
    else if (context.auditState.result.parseStatus === 'failed') return forbidden(session, tool, 'audit_parse_failed');
    else if (context.auditState.result.issues.some(issue => issue.severity === 'high')) return forbidden(session, tool, 'audit_unresolved');
  }
  if (tool === 'review') {
    const response = await context.modelText('review', { artifact: session.candidate, task: session.task });
    const stamp = ReviewStampSchema.parse({ blocking: [], notes: [], issues: [], ...JSON.parse(response.content), inputKey: currentInputKey(session) });
    session = applyToolEvents(session, [{ type: 'review_recorded', review: stamp, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('review', 'progress', 'review_recorded'), modelCall: response.modelCall };
  }
  if (tool === 'layout') {
    const document = makePublicDocument(session).document;
    if (!document) return forbidden(session, tool, 'invalid_artifact');
    const response = await context.modelText('layout', { document });
    const stamp = createFreeLayoutStamp(response.content, document).layout;
    session = applyToolEvents(session, [{ type: 'layout_recorded', layout: stamp, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('layout', 'progress', 'layout_recorded'), modelCall: response.modelCall };
  }
  if (tool === 'submit') {
    const gate = canHandoff(session);
    if (gate.blockers.length) return forbidden(session, tool, 'delivery_gate_blocked');
    session = applyToolEvents(session, [{ type: 'gate_recorded', gate, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }, { type: 'handoff_ready', sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('submit', 'progress', 'handoff_ready'), outcome: 'ready' };
  }
  return forbidden(session, tool);
}

export function toolDefinitions(names: string[]) {
  const parameters = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
  const definitions: Record<string, { name: string; description: string; parameters: Record<string, unknown> }> = {
    update_context: { name: 'update_context', description: '更新已读取素材的事实投影', parameters: parameters({ factPatch: { type: 'object' }, taskPatch: { type: 'object' } }) },
    search: { name: 'search', description: '搜索工作台素材', parameters: parameters({ query: { type: 'string' } }, ['query']) },
    read: { name: 'read', description: '读取指定工作台文档并生成读取记录', parameters: parameters({ documentId: { type: 'string' } }, ['documentId']) },
    write: { name: 'write', description: '以结构化参数写入候选稿，不接受自然语言正文', parameters: parameters({ title: { type: 'string' }, bodyMarkdown: { type: 'string' } }, ['title', 'bodyMarkdown']) },
    ask: { name: 'ask', description: '合并询问缺失信息', parameters: parameters({ gapIds: { type: 'array', items: { type: 'string' } } }, ['gapIds']) },
    audit: { name: 'audit', description: '审核当前候选稿', parameters: parameters({}) },
    review: { name: 'review', description: '独立交付审稿', parameters: parameters({}) },
    layout: { name: 'layout', description: '为通过审核的候选稿排版', parameters: parameters({}) },
    submit: { name: 'submit', description: '完成交付门', parameters: parameters({}) },
  };
  return names.map(name => ({ type: 'function' as const, function: definitions[name] })).filter(tool => !!tool.function);
}
