import { beforeEach, describe, expect, it, vi } from 'vitest';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { resolve } from 'node:path';
import { initDb } from '@/hooks/useDb';
import { deleteBusinessSession, enforceRetention, retainAuditRecords, setGoldenCandidate } from '../../src/lib/analyticsRetention';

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

describe('analytics retention and cascade deletion', () => {
  beforeEach(async () => {
    const SQL = await initSqlJs({ locateFile: file => resolve('node_modules/sql.js/dist', file) });
    database = new SQL.Database();
    await initDb();
  });

  it('should remove expired rows and cascade session data without deleting drafts', async () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    database!.run('INSERT INTO analytics_events (event_id, name, occurred_at) VALUES (?, ?, ?)', ['old', 'app_opened', now - 181 * 86400000]);
    database!.run('INSERT INTO analytics_events (event_id, name, occurred_at, session_id) VALUES (?, ?, ?, ?)', ['new', 'app_opened', now, 'session-a']);
    database!.run('INSERT INTO agent_runs (run_id, session_id, started_at) VALUES (?, ?, ?)', ['old-run', 'session-a', now - 366 * 86400000]);
    database!.run('INSERT INTO agent_runs (run_id, session_id, started_at) VALUES (?, ?, ?)', ['new-run', 'session-a', now]);
    database!.run('INSERT INTO audit_records (id, input_type, session_id, created_at) VALUES (?, ?, ?, ?)', ['audit-a', 'text', 'session-a', 1]);
    database!.run('INSERT INTO audit_records (id, input_type, session_id, created_at) VALUES (?, ?, ?, ?)', ['audit-b', 'text', 'session-b', 2]);
    await setGoldenCandidate('audit-a', true);
    await setGoldenCandidate('audit-b', true);
    database!.run('INSERT INTO generated_drafts (id, mode) VALUES (?, ?)', ['draft-a', 'generator-draft']);

    await enforceRetention(now);
    expect(database!.exec('SELECT event_id FROM analytics_events')[0].values).toEqual([['new']]);
    expect(database!.exec('SELECT run_id FROM agent_runs')[0].values).toEqual([['new-run']]);
    await retainAuditRecords(1);
    expect(database!.exec('SELECT id FROM audit_records')[0].values).toEqual([['audit-b']]);

    await deleteBusinessSession('session-a');
    expect(database!.exec('SELECT event_id FROM analytics_events WHERE session_id = \'session-a\'')[0]?.values ?? []).toEqual([]);
    expect(database!.exec('SELECT run_id FROM agent_runs WHERE session_id = \'session-a\'')[0]?.values ?? []).toEqual([]);
    expect(database!.exec('SELECT audit_id FROM golden_candidates')[0].values).toEqual([['audit-b']]);
    expect(database!.exec('SELECT id FROM generated_drafts')[0].values).toEqual([['draft-a']]);
  });
});
