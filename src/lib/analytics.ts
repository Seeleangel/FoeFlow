import { getDb } from '@/hooks/useDb';
import { currentWebWorkspace } from './webWorkspace';
import { hashText, stableJson } from './editorialTypes';
import { EDITORIAL_STAGE_PROMPTS } from './editorialPrompts';
import { DEFAULT_PROMPTS } from './promptStorage';
import type { RunReport } from './editorialTypesV3';
import type { ToolResult } from './editorialTypes';

export const APP_VERSION = '0.1.1';
const APP_SESSION_ID = crypto.randomUUID();
export const appSessionId = () => APP_SESSION_ID;
export const contentHash = (value: string) => hashText(value);

const EVENT_FIELDS = {
  app_opened: ['appVersion'],
  page_viewed: ['page'],
  content_submitted: ['flow', 'inputType', 'inputHash', 'charCount', 'sessionId'],
  audit_failed: ['inputType', 'inputHash', 'errorCode', 'sessionId'],
  editor_confirmed: ['contentHash', 'sessionId'],
  draft_saved: ['mode', 'contentHash', 'sessionId', 'draftId'],
  html_copied: ['contentHash', 'sessionId'],
  word_exported: ['contentHash', 'sessionId'],
  sync_completed: ['deviceId', 'rowCount', 'conflictCount'],
  sync_failed: ['deviceId', 'errorCode'],
} as const;
type EventName = keyof typeof EVENT_FIELDS;
type Primitive = string | number | boolean | null;

export interface AnalyticsEventRow {
  event_id: string;
  name: EventName;
  occurred_at: number;
  workspace_id: string | null;
  app_session_id: string;
  session_id: string | null;
  run_id: string | null;
  audit_id: string | null;
  draft_id: string | null;
  schema_version: number;
  properties_json: string;
}

export async function track(name: EventName, properties: Record<string, Primitive> = {}): Promise<void> {
  const allowed = new Set<string>(EVENT_FIELDS[name]);
  const clean = Object.fromEntries(Object.entries(properties).filter(([key]) => allowed.has(key)));
  const eventId = crypto.randomUUID();
  const db = await getDb();
  await db.execute(
    `INSERT INTO analytics_events (
      event_id, name, occurred_at, workspace_id, app_session_id, session_id, run_id, audit_id, draft_id, schema_version, properties_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      eventId, name, Date.now(), currentWebWorkspace(), APP_SESSION_ID,
      properties.sessionId ?? null, properties.runId ?? null, properties.auditId ?? null, properties.draftId ?? null,
      1, JSON.stringify(clean),
    ],
    { table: 'analytics_events', ids: [eventId], deleted: false },
  );
}

export interface AgentRunRow {
  run_id: string;
  session_id: string;
  started_at: number;
  ended_at: number | null;
  outcome: string;
  trigger: string;
  stop_code: string | null;
  input_hash: string;
  candidate_hash: string | null;
  prompt_hashes_json: string;
  models_json: string;
  contract_version: string;
  app_version: string;
  total_tokens: number;
  latency_ms: number;
  write_count: number;
  gate_block_count: number;
  rework_round: number;
  report_json: string;
}

function promptHashes(toolSchemas?: Record<string, unknown>): string {
  return JSON.stringify({
    ...Object.fromEntries(Object.entries(EDITORIAL_STAGE_PROMPTS).map(([stage, prompt]) => [stage, hashText(prompt)])),
    auditTemplate: hashText(DEFAULT_PROMPTS.auditPrompt),
    ...(toolSchemas ? { toolSchemas: hashText(stableJson(toolSchemas)) } : {}),
  });
}

export async function startAgentRun(input: { runId: string; sessionId: string; startedAt: number; inputHash: string; candidateHash: string | null; trigger: string; toolSchemas?: Record<string, unknown> }): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO agent_runs (
      run_id, session_id, started_at, ended_at, outcome, trigger, stop_code, input_hash, candidate_hash,
      prompt_hashes_json, models_json, contract_version, app_version, total_tokens, latency_ms, write_count, gate_block_count, rework_round, report_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [input.runId, input.sessionId, input.startedAt, null, 'needs_editor', input.trigger, null, input.inputHash, input.candidateHash,
      promptHashes(input.toolSchemas), '[]', 'v3', APP_VERSION, 0, 0, 0, 0, 0, ''],
    { table: 'agent_runs', ids: [input.runId], deleted: false },  );
}

export async function finishAgentRun(report: RunReport, input: { inputHash: string; candidateHash: string | null; gateBlockCount: number; trigger: string; toolSchemas?: Record<string, unknown> }): Promise<void> {
  const modelNames = [...new Set(report.modelCalls.flatMap(call => [call.modelName, call.responseModelName].filter((name): name is string => !!name)))];
  const tokens = report.modelCalls.reduce((sum, call) => sum + (call.usage?.totalTokens ?? 0), 0);
  const measuredLatency = report.modelCalls.reduce((sum, call) => sum + (call.latencyMs ?? 0), 0);
  const latency = measuredLatency || Math.max(0, Date.parse(report.endedAt) - Date.parse(report.startedAt));
  const writeCount = report.timeline
    ? report.timeline.filter(event => event.type === 'tool.end' && (event.payload as { result?: ToolResult }).result?.tool === 'write' && (event.payload as { result?: ToolResult }).result?.status === 'progress' && (event.payload as { result?: ToolResult }).result?.code === 'candidate_updated').length
    : report.modelCalls.filter(call => call.stage === 'write' && call.result === 'ok').length;
  const db = await getDb();
  await db.execute(
    `UPDATE agent_runs SET
      ended_at = ?, outcome = ?, trigger = ?, stop_code = ?, input_hash = ?, candidate_hash = ?, prompt_hashes_json = ?, models_json = ?,
      contract_version = ?, app_version = ?, total_tokens = ?, latency_ms = ?, write_count = ?, gate_block_count = ?, rework_round = ?, report_json = ?
    WHERE run_id = ?`,
    [Date.parse(report.endedAt), report.outcome, input.trigger, report.stop?.code ?? null, input.inputHash, input.candidateHash,
      promptHashes(input.toolSchemas), JSON.stringify(modelNames), 'v3', APP_VERSION, tokens, latency, writeCount, input.gateBlockCount,
      Math.max(0, writeCount - 1), stableJson(report), report.runId],
    { table: 'agent_runs', ids: [report.runId], deleted: false },
  );
}

export async function getAnalyticsEvents(range: { startAt?: number; endAt?: number } = {}): Promise<AnalyticsEventRow[]> {
  const db = await getDb();
  const start = range.startAt ?? 0;
  const end = range.endAt ?? Number.MAX_SAFE_INTEGER;
  return db.select<AnalyticsEventRow[]>('SELECT * FROM analytics_events WHERE occurred_at >= ? AND occurred_at <= ? ORDER BY occurred_at', [start, end]);
}

export async function getAgentRuns(range: { startAt?: number; endAt?: number } = {}): Promise<AgentRunRow[]> {
  const db = await getDb();
  const start = range.startAt ?? 0;
  const end = range.endAt ?? Number.MAX_SAFE_INTEGER;
  return db.select<AgentRunRow[]>('SELECT * FROM agent_runs WHERE started_at >= ? AND started_at <= ? ORDER BY started_at', [start, end]);
}
