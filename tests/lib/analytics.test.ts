import { beforeEach, describe, expect, it, vi } from 'vitest';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { resolve } from 'node:path';
import { initDb } from '@/hooks/useDb';
import { track, startAgentRun, finishAgentRun, getAnalyticsEvents, getAgentRuns } from '../../src/lib/analytics';
import { exportAnalyticsCsv, exportAnalyticsJson } from '../../src/lib/analyticsExport';
import type { RunReport } from '../../src/lib/editorialTypesV3';

let database: Database | undefined;
vi.mock('@/lib/seedTemplates', () => ({ seedBuiltinTemplates: vi.fn() }));
vi.mock('@/lib/browserDb', () => ({
  openBrowserDb: vi.fn(async () => ({
    async execute(query: string, values?: unknown[]) { database!.run(query, values as SqlValue[] | undefined); return { rowsAffected: database!.getRowsModified() }; },
    async select<T>(query: string, values?: unknown[]) {
      const statement = database!.prepare(query, values as SqlValue[] | undefined);
      try {
        const rows: Record<string, SqlValue>[] = [];
        while (statement.step()) rows.push(statement.getAsObject());
        return rows as T;
      } finally { statement.free(); }
    },
  })),
}));

function report(runId: string, outcome: RunReport['outcome']): RunReport {
  return {
    runId, startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:00:01.000Z', outcome,
    modelCalls: [{ callId: 'call-1', stage: 'write', attempt: 1, contractVersion: 'v3', startedAt: '2026-01-01T00:00:00.000Z', endedAt: '2026-01-01T00:00:01.000Z', result: 'ok', acceptedCount: 1, quarantinedCount: 0, errorCodes: [], usage: { promptTokens: 4, completionTokens: 6, totalTokens: 10 }, latencyMs: 1000, modelName: 'request-model', responseModelName: 'response-model' }],
    agentDiagnostics: [],
  };
}

describe('analytics persistence and export', () => {
  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: file => resolve('node_modules/sql.js/dist', file) });
    database = new SQL.Database();
    await initDb();
  });

  it('should persist privacy-safe events and separate multiple agent runs, then export them', async () => {
    await track('content_submitted', { flow: 'write', inputType: 'text', inputHash: 'hash-a', charCount: 12, sessionId: 'session-a', text: 'SECRET-BODY' });
    await startAgentRun({ runId: 'run-a', sessionId: 'session-a', startedAt: 1, inputHash: 'input-a', candidateHash: null, trigger: 'user' });
    await finishAgentRun(report('run-a', 'ready'), { inputHash: 'input-a', candidateHash: 'candidate-a', gateBlockCount: 0, trigger: 'user' });
    await startAgentRun({ runId: 'run-b', sessionId: 'session-a', startedAt: 2, inputHash: 'input-b', candidateHash: null, trigger: 'user' });
    await finishAgentRun(report('run-b', 'stopped'), { inputHash: 'input-b', candidateHash: 'candidate-b', gateBlockCount: 1, trigger: 'user' });

    const events = await getAnalyticsEvents();
    expect(events).toHaveLength(1);
    expect(events[0].properties_json).toContain('hash-a');
    expect(events[0].properties_json).not.toContain('SECRET-BODY');
    const runs = await getAgentRuns();
    expect(runs.map(run => run.run_id)).toEqual(['run-a', 'run-b']);
    expect(runs[0].outcome).toBe('ready');
    expect(runs[0].total_tokens).toBe(10);
    expect(JSON.parse(runs[0].report_json).modelCalls[0].responseModelName).toBe('response-model');

    const json = JSON.parse(await exportAnalyticsJson());
    expect(json.events).toHaveLength(1);
    expect(json.runs).toHaveLength(2);
    const csv = await exportAnalyticsCsv();
    for (const table of ['events', 'agent_runs', 'model_calls', 'audit_issues', 'metrics_daily']) expect(csv).toContain(`## ${table}`);
    expect(csv).toContain('response-model');
    expect(csv).not.toContain('SECRET-BODY');
    const future = JSON.parse(await exportAnalyticsJson({ startAt: Date.now() + 100000 }));
    expect(future.events).toEqual([]);
    expect(future.runs).toEqual([]);
  });

  it('should persist only sync device ids and counters', async () => {
    await track('sync_completed', { deviceId: 'device-a', rowCount: 12, conflictCount: 2, text: 'SECRET-BODY' });
    const events = await getAnalyticsEvents();
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0].properties_json)).toEqual({ deviceId: 'device-a', rowCount: 12, conflictCount: 2 });
    expect(events[0].properties_json).not.toContain('SECRET-BODY');
  });
});
