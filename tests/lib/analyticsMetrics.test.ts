import { describe, expect, it } from 'vitest';
import { computeAnalyticsMetrics } from '../../src/lib/analyticsMetrics';
import type { AgentRunRow, AnalyticsEventRow } from '../../src/lib/analytics';
import type { AuditRecord } from '../../src/types';

const now = Date.parse('2026-01-08T00:00:00.000Z');
const event = (name: string, sessionId: string, occurredAt: number, properties: Record<string, unknown> = {}): AnalyticsEventRow => ({
  event_id: `${name}-${sessionId}-${occurredAt}`, name: name as AnalyticsEventRow['name'], occurred_at: occurredAt,
  workspace_id: 'w', app_session_id: 'app', session_id: sessionId, run_id: null, audit_id: null, draft_id: null,
  schema_version: 1, properties_json: JSON.stringify(properties),
});
const run = (sessionId: string, outcome: string, stopCode: string | null = null): AgentRunRow => ({
  run_id: `run-${sessionId}-${outcome}`, session_id: sessionId, started_at: now - 100, ended_at: now, outcome, trigger: 'user', stop_code: stopCode,
  input_hash: 'input', candidate_hash: 'candidate', prompt_hashes_json: '{}', models_json: '[]', contract_version: 'v3', app_version: '0.1.1',
  total_tokens: 0, latency_ms: 0, write_count: 0, gate_block_count: 0, rework_round: 0, report_json: '{}',
});
const audit = (sessionId: string, feedback: AuditRecord['feedback']): AuditRecord => ({
  id: `audit-${sessionId}`, inputType: 'text', inputContent: 'not exported', resultJson: { issues: [] }, usage: null, latencyMs: null, modelName: null,
  feedback, sessionId, inputHash: 'hash', promptHash: 'prompt', createdAt: now - 50,
});

describe('analytics metric definitions', () => {
  it('should count funnel stages and north-star sessions with the documented denominators', () => {
    const events = [
      event('content_submitted', 'audit-a', now - 90, { flow: 'audit' }),
      event('content_submitted', 'audit-b', now - 90, { flow: 'audit' }),
      event('content_submitted', 'audit-c', now - 90, { flow: 'audit' }),
      event('content_submitted', 'write-a', now - 90, { flow: 'write' }),
      event('content_submitted', 'write-b', now - 90, { flow: 'write' }),
      event('content_submitted', 'write-c', now - 90, { flow: 'write' }),
      event('editor_confirmed', 'write-a', now - 60),
      event('editor_confirmed', 'write-b', now - 60),
      event('html_copied', 'write-a', now - 50),
      event('audit_failed', 'audit-c', now - 40, { errorCode: 'network_error' }),
      event('editor_confirmed', 'old', now - 8 * 24 * 60 * 60 * 1000),
      event('html_copied', 'old', now - 40),
    ];
    const runs = [run('write-a', 'ready'), run('write-b', 'ready'), run('write-c', 'stopped', 'audit_unresolved')];
    const audits = [audit('audit-a', { 'issue-1': { status: 'accepted' } }), audit('audit-b', {})];
    const metrics = computeAnalyticsMetrics(events, runs, audits, now);
    expect(metrics.northStarWeeklyDeliveries).toBe(1);
    expect(metrics.auditFunnel).toEqual({ submitted: 3, completed: 2, feedback: 1 });
    expect(metrics.writingFunnel).toEqual({ submitted: 3, ready: 2, confirmed: 2, delivered: 1 });
    expect(metrics.dropoffs).toEqual([
      { code: 'audit_unresolved', count: 1 },
      { code: 'network_error', count: 1 },
    ]);
  });

  it('should aggregate sync health by device without user growth metrics', () => {
    const events = [
      event('sync_completed', 'sync-a', now - 30, { deviceId: 'device-a', rowCount: 10, conflictCount: 1 }),
      event('sync_failed', 'sync-b', now - 20, { deviceId: 'device-a', errorCode: 'network_error' }),
      event('sync_failed', 'sync-service', now - 15, { deviceId: 'device-a', errorCode: 'sync_push_failed' }),
      event('sync_completed', 'sync-c', now - 10, { deviceId: 'device-b', rowCount: 20, conflictCount: 0 }),
      event('sync_failed', 'sync-old', now - 8 * 24 * 60 * 60 * 1000, { deviceId: 'device-old', errorCode: 'sync_push_failed' }),
    ];
    const metrics = computeAnalyticsMetrics(events, [], [], now, undefined, 3);
    expect(metrics.sync.successRate).toBe(2 / 3);
    expect(metrics.sync.conflictRate).toBe(1 / 30);
    expect(metrics.sync.pending).toBe(3);
    expect(metrics.sync.networkFailures).toBe(1);
    expect(metrics.sync.serviceFailures).toBe(1);
    expect(metrics.sync.failureReasons).toEqual([{ code: 'network_error', count: 1 }, { code: 'sync_push_failed', count: 1 }]);
    expect(metrics.sync.devices).toEqual([
      { deviceId: 'device-b', lastActiveAt: now - 10, runs: 1, successes: 1, failures: 0, rowCount: 20, conflictCount: 0 },
      { deviceId: 'device-a', lastActiveAt: now - 15, runs: 3, successes: 1, failures: 2, rowCount: 10, conflictCount: 1 },
    ]);
  });

  it('should count only audit-only sessions in the audit funnel', () => {
    const events = [
      event('content_submitted', 'write-session', now - 90, { flow: 'write' }),
      event('content_submitted', 'audit-session', now - 80, { flow: 'audit' }),
    ];
    const audits = [audit('write-session', {}), audit('audit-session', { 'issue-1': { status: 'accepted' } })];
    const metrics = computeAnalyticsMetrics(events, [], audits, now);
    expect(metrics.auditFunnel).toEqual({ submitted: 1, completed: 1, feedback: 1 });
  });
});
