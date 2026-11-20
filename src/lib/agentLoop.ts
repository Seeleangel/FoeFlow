import { streamChat, type StreamChatRequest, type StreamToolCall } from './streamChat';
import { startEditorialRun } from './editorialState';
import { executeAgentTool, registeredToolNames, toolDefinitions, type ToolExecutionContext } from './agentExecutor';
import { activeBatch, questionProjection } from './editorialTurnState';
import { canHandoff } from './editorialController';
import { applyEditorTaskPatch } from './editorialTask';
import { taskContractValid } from './editorialContract';
import { startAgentRun, finishAgentRun } from './analytics';
import { EDITORIAL_STAGE_PROMPTS } from './editorialPrompts';
import { hashText, stableJson, type EditorialOutcome, type EditorialSession } from './editorialTypes';
import type { AgentMessage, AgentRunEvent, ModelCallRecord, RunReport } from './editorialTypesV3';
import type { ControllerOptions } from './editorialController';

export interface AgentLoopOptions extends Omit<ControllerOptions, 'model'> {
  workflow?: ControllerOptions['workflow'];
  stream?: (request: StreamChatRequest, signal: AbortSignal) => Promise<Awaited<ReturnType<typeof streamChat>>>;
  auditSeed?: ToolExecutionContext['auditState'];
  auditWaiver?: ToolExecutionContext['auditWaiver'];
  onRunEvent?: (event: AgentRunEvent) => void;
}

function latestEditorText(s: EditorialSession): string {
  return [...s.evidence].reverse().find(record => record.kind === 'editor_message')?.text.slice(0, 4000) ?? '';
}
const NEEDS_EDITOR: RunReport['outcome'] = 'needs_editor';
function projection(s: EditorialSession) {
  return { sessionId: s.sessionId, mode: s.mode, task: s.task, claims: s.claims, candidate: s.candidate, gaps: s.gaps.filter(gap => gap.blocking) };
}

/** Thin tool-call loop. Chat deltas are messages only; only structured tool results can mutate EditorialSession. */
export async function runAgentLoop(options: AgentLoopOptions): Promise<EditorialOutcome> {
  const stream = options.stream ?? streamChat, runId = options.runId ?? 'loop-' + crypto.randomUUID(), startedAt = Date.now();
  let s = startEditorialRun(options.session, runId);
  if (!taskContractValid(s)) {
    const evidence = [...s.evidence].reverse().find(record => record.kind === 'editor_message');
    if (evidence) {
      const refs = [{ evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text }];
      s = applyEditorTaskPatch(s, { baseRevision: s.task.revision, refs, objective: s.task.objective || latestEditorText(s) || '编辑对话', intents: ['inform'], criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] });
    }
  }
  const history: AgentMessage[] = [], timeline: AgentRunEvent[] = [], modelCalls: ModelCallRecord[] = [];
  let seq = 0;
  const report = (outcome: RunReport['outcome']): RunReport => ({ runId, startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), outcome, modelCalls: [...modelCalls], agentDiagnostics: [...(s.agentDiagnostics ?? [])], timeline: [...timeline], writeMetricVersion: 'tool_result_v1' });
  const emit = (type: AgentRunEvent['type'], payload: unknown) => {
    const event: AgentRunEvent = { seq: ++seq, type, payload };
    timeline.push(event); s.lastRun = report(NEEDS_EDITOR); options.onRunEvent?.(event); options.onCheckpoint?.(structuredClone(s));
  };
  const addMessage = (message: Omit<AgentMessage, 'id' | 'sessionId' | 'runId'>) => {
    const full: AgentMessage = { ...message, id: 'message-' + crypto.randomUUID(), sessionId: s.sessionId, runId };
    history.push(full); return full;
  };
  const context: ToolExecutionContext = {
    runId, workflow: options.workflow ?? (options.session.mode === 'audit_only' ? 'audit_only' : 'authoring'), sources: options.sources,
    auditState: options.auditSeed, auditWaiver: options.auditWaiver,
    onAuditRecord: options.onAuditRecord,
    modelText: async (stage, data) => {
      const result = await stream({ messages: [{ role: 'system', content: EDITORIAL_STAGE_PROMPTS[stage] }, { role: 'user', content: stableJson(data) }], tool_choice: 'auto', stream: true, callId: runId + ':' + stage + ':' + modelCalls.length }, options.signal);
      const modelCall: ModelCallRecord = { callId: runId + ':' + stage + ':' + modelCalls.length, stage, attempt: 1, contractVersion: 'v3', startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), result: result.interrupted ? 'transport_error' : 'ok', acceptedCount: result.interrupted ? 0 : 1, quarantinedCount: 0, errorCodes: result.interrupted ? [result.interrupted] : [], usage: result.usage, latencyMs: result.latencyMs, firstTokenMs: result.firstTokenMs ?? undefined, protocol: 'sse', finishReason: result.finishReason, interrupted: result.interrupted };
      modelCalls.push(modelCall);
      return { content: result.text, modelCall };
    },
  };
  const toolSchemas = { tools: toolDefinitions(registeredToolNames(s, context.workflow)) };
  const inputHash = hashText(stableJson({ evidence: options.session.evidence, task: options.session.task }));
  await startAgentRun({ runId, sessionId: s.sessionId, startedAt, inputHash, candidateHash: s.candidate?.contentHash ?? null, trigger: options.resumeFromStop ? 'resume' : 'user', toolSchemas }).catch(error => console.error('[analytics] agent run start failed:', error));
  const execute = async (call: StreamToolCall) => {
    emit('tool.start', { call });
    const execution = await executeAgentTool(s, call, context);
    s = execution.session; context.auditState = execution.auditState ?? context.auditState;
    if (execution.modelCall && !modelCalls.some(record => record.callId === execution.modelCall!.callId)) modelCalls.push(execution.modelCall);
    emit('tool.end', { call, result: execution.result, payload: execution.payload });
    options.onToolResult?.(execution.result);
    addMessage({ turn: seq, role: 'tool', toolCallId: call.id, content: stableJson({ result: execution.result, payload: execution.payload }), status: 'done' });
    return execution;
  };
  if (context.workflow === 'delivery' && s.candidate && !context.auditState && !context.auditWaiver) {
    const first = await execute({ index: 0, id: 'delivery-audit', name: 'audit', arguments: '{}', status: 'ready' });
    if (first.outcome === 'await_choice') return finish('await_choice');
  }
  for (let turn = 1; turn <= 8; turn++) {
    const recent = history.slice(-6).map(message => ({ role: message.role, content: message.content.slice(0, message.role === 'tool' ? 2000 : 4000) }));
    const messages = [
      { role: 'system' as const, content: '你是通用编辑 Agent。自然语言只用于对话；需要改变候选稿时必须调用结构化工具。工具结果返回后继续，直到可以给用户自然语言回复。' },
      { role: 'user' as const, content: stableJson({ session: projection(s), latestInstruction: latestEditorText(s) }) },
      ...recent,
    ];
    let streamedText = '';
    const result = await stream({ messages, tools: toolSchemas.tools, tool_choice: 'auto', stream: true, callId: runId + ':turn-' + turn, executeTool: execute, onEvent: events => {
      for (const event of events) if (event.type === 'text') { streamedText += event.text; emit('text.delta', { text: event.text, turn, status: 'streaming' }); }
    } }, options.signal);
    modelCalls.push({ callId: runId + ':turn-' + turn, stage: 'stream', attempt: 1, contractVersion: 'v3', startedAt: new Date(startedAt).toISOString(), endedAt: new Date().toISOString(), result: result.interrupted ? 'transport_error' : 'ok', acceptedCount: result.interrupted ? 0 : 1, quarantinedCount: 0, errorCodes: result.interrupted ? [result.interrupted] : [], usage: result.usage, latencyMs: result.latencyMs, firstTokenMs: result.firstTokenMs ?? undefined, protocol: 'sse', finishReason: result.finishReason, interrupted: result.interrupted });
    addMessage({ turn, role: 'assistant', content: result.text, toolCalls: result.toolCalls, status: result.interrupted ? 'interrupted' : 'done' });
    if (result.text && !streamedText) emit('text.delta', { text: result.text, turn, status: result.interrupted ? 'interrupted' : 'done' });
    if (result.interrupted) return finish('interrupted');
    if (!result.toolCalls.length) return finish(result.text ? 'natural_response' : undefined);
  }
  return finish('no_progress');

  async function finish(reason?: string): Promise<EditorialOutcome> {
    const batch = activeBatch(s);
    if (batch) {
      s.lastRun = report(NEEDS_EDITOR); emit('run.end', { reason: 'question' });
      return { type: 'question', session: s, question: questionProjection(batch) };
    }
    const candidate = s.candidate;
    if (context.workflow === 'delivery' && candidate && canHandoff(s).blockers.length === 0) {
      const submitted = await execute({ index: 0, id: 'delivery-submit', name: 'submit', arguments: '{}', status: 'ready' });
      s = submitted.session;
    }
    const auditOnlyReady = context.workflow === 'audit_only' && !!candidate && context.auditState?.contentHash === candidate.contentHash && ['ok', 'degraded'].includes(context.auditState.result.parseStatus);
    const ready = context.workflow === 'delivery' && submittedOutcome(s) || auditOnlyReady;
    if (context.workflow === 'audit_only' && !auditOnlyReady) reason = 'audit_parse_failed';
    const final = ready ? 'ready' : NEEDS_EDITOR;
    s.phase = ready ? 'pending_confirmation' : 'waiting_input';
    s.lastRun = report(final); emit('run.end', { reason: reason ?? final, candidateHash: s.candidate?.contentHash ?? null });
    await finishAgentRun(report(final), { inputHash, candidateHash: s.candidate?.contentHash ?? null, gateBlockCount: canHandoff(s).blockers.length, trigger: options.resumeFromStop ? 'resume' : 'user', toolSchemas }).catch(error => console.error('[analytics] agent run finish failed:', error));
    if (s.candidate && ready) return { type: 'draft', session: s, artifact: s.candidate, handoff: { status: 'pending' } };
    if (s.candidate && context.workflow !== 'audit_only') return { type: 'draft', session: s, artifact: s.candidate, handoff: { status: 'pending' } };
    return { type: 'incomplete', session: s, reason: reason ?? 'no_candidate' };
  }
}
function submittedOutcome(s: EditorialSession): boolean { return s.phase === 'pending_confirmation' || s.phase === 'confirmed'; }
