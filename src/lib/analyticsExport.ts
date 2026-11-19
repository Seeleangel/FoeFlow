import { getAgentRuns, getAnalyticsEvents } from './analytics';
import { getAllAuditRecords } from './auditStorage';
import { auditIssueId } from './auditFeedback';
import type { RunReport } from './editorialTypesV3';

export interface AnalyticsRange { startAt?: number; endAt?: number }

function within(value: number, range: AnalyticsRange): boolean {
  return value >= (range.startAt ?? 0) && value <= (range.endAt ?? Number.MAX_SAFE_INTEGER);
}

function csvCell(value: unknown): string {
  return '"' + String(value ?? '').replace(/"/g, '""') + '"';
}

function csvTable(name: string, columns: string[], rows: unknown[][]): string {
  return [`## ${name}`, columns.map(csvCell).join(','), ...rows.map(row => row.map(csvCell).join(','))].join('\n');
}

export async function exportAnalyticsJson(range: AnalyticsRange = {}): Promise<string> {
  const [events, runs] = await Promise.all([getAnalyticsEvents(range), getAgentRuns(range)]);
  return JSON.stringify({ schemaVersion: 1, range, events, runs }, null, 2);
}

export async function exportAnalyticsCsv(range: AnalyticsRange = {}): Promise<string> {
  const [events, runs, audits] = await Promise.all([getAnalyticsEvents(range), getAgentRuns(range), getAllAuditRecords()]);
  const eventRows = events.map(event => [event.event_id, event.name, event.occurred_at, event.session_id, event.run_id, event.audit_id, event.draft_id, event.properties_json]);
  const runRows = runs.map(run => [run.run_id, run.session_id, run.started_at, run.ended_at, run.outcome, run.trigger, run.stop_code, run.input_hash, run.candidate_hash, run.total_tokens, run.latency_ms, run.write_count, run.gate_block_count, run.rework_round]);
  const calls = runs.flatMap(run => {
    if (!run.report_json) return [];
    const report = JSON.parse(run.report_json) as RunReport;
    return report.modelCalls.map(call => [run.run_id, call.callId, call.stage, call.result, call.modelName ?? '', call.responseModelName ?? '', call.latencyMs ?? '', call.usage?.totalTokens ?? '', call.errorCodes.join('|')]);
  });
  const issues = audits.filter(audit => within(audit.createdAt, range)).flatMap(audit => audit.resultJson.issues.map(issue => [
    audit.id, issue.issueId ?? '', issue.ruleId ?? '', issue.severity, audit.feedback[auditIssueId(issue)]?.status ?? 'unmarked',
  ]));
  const daily = new Map<string, Record<string, number>>();
  for (const event of events) {
    const day = new Date(event.occurred_at).toISOString().slice(0, 10);
    const row = daily.get(day) ?? {};
    row[event.name] = (row[event.name] ?? 0) + 1;
    daily.set(day, row);
  }
  const dailyRows = [...daily.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, counts]) => [
    day, counts.content_submitted ?? 0, counts.editor_confirmed ?? 0, counts.draft_saved ?? 0,
    counts.html_copied ?? 0, counts.word_exported ?? 0, counts.audit_failed ?? 0,
  ]);
  return [
    csvTable('events', ['event_id', 'name', 'occurred_at', 'session_id', 'run_id', 'audit_id', 'draft_id', 'properties_json'], eventRows),
    csvTable('agent_runs', ['run_id', 'session_id', 'started_at', 'ended_at', 'outcome', 'trigger', 'stop_code', 'input_hash', 'candidate_hash', 'total_tokens', 'latency_ms', 'write_count', 'gate_block_count', 'rework_round'], runRows),
    csvTable('model_calls', ['run_id', 'call_id', 'stage', 'result', 'model_name', 'response_model_name', 'latency_ms', 'total_tokens', 'error_codes'], calls),
    csvTable('audit_issues', ['audit_id', 'issue_id', 'rule_id', 'severity', 'feedback_status'], issues),
    csvTable('metrics_daily', ['day', 'submissions', 'confirmed', 'draft_saved', 'html_copied', 'word_exported', 'audit_failed'], dailyRows),
  ].join('\n\n') + '\n';
}
