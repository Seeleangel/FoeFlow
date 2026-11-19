import { describe, expect, it, vi } from 'vitest';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';
import { resolve } from 'node:path';
import { initDb } from '@/hooks/useDb';

let database: Database | undefined;

vi.mock('@/lib/platform', () => ({ isWebApp: true }));
vi.mock('@/lib/webWorkspace', () => ({ currentWebWorkspace: () => 'migration-test' }));
vi.mock('@/lib/seedTemplates', () => ({ seedBuiltinTemplates: vi.fn() }));
vi.mock('@/lib/browserDb', () => ({
  openBrowserDb: vi.fn(async () => ({
    execute(query: string, values?: unknown[]) {
      database!.run(query, values as SqlValue[] | undefined);
      return { rowsAffected: database!.getRowsModified() };
    },
    select<T>(query: string, values?: unknown[]) {
      const statement = database!.prepare(query, values as SqlValue[] | undefined);
      try {
        const rows: Record<string, SqlValue>[] = [];
        while (statement.step()) rows.push(statement.getAsObject());
        return rows as T;
      } finally {
        statement.free();
      }
    },
  })),
}));

describe('audit_records migration with real SQL.js', () => {
  it('should add metadata columns without changing legacy rows', async () => {
    const SQL = await initSqlJs({ locateFile: (file) => resolve('node_modules/sql.js/dist', file) });
    database = new SQL.Database();
    database.run(`CREATE TABLE audit_records (
      id TEXT PRIMARY KEY,
      input_type TEXT NOT NULL,
      input_content TEXT,
      result_json TEXT,
      created_at INTEGER
    )`);
    database.run(
      'INSERT INTO audit_records (id, input_type, input_content, result_json, created_at) VALUES (?, ?, ?, ?, ?)',
      ['legacy', 'text', '旧原文', '{"issues":[{"message":"旧问题"}]}', 123],
    );

    await initDb();

    const columns = database.exec('PRAGMA table_info(audit_records)')[0].values.map((row) => row[1]);
    expect(columns).toEqual(expect.arrayContaining(['usage_json', 'latency_ms', 'model_name', 'feedback_json', 'session_id', 'input_hash', 'prompt_hash']));
    const rows = database.exec('SELECT id, input_content, result_json, created_at, usage_json, latency_ms, model_name, feedback_json, session_id, input_hash, prompt_hash FROM audit_records')[0].values;
    expect(rows).toEqual([['legacy', '旧原文', '{"issues":[{"message":"旧问题"}]}', 123, null, null, null, null, null, null, null]]);
    const tables = database.exec("SELECT name FROM sqlite_master WHERE type='table' AND name IN ('analytics_events','agent_runs')")[0].values.map(row => row[0]);
    expect(tables.sort()).toEqual(['agent_runs', 'analytics_events']);
    database.close();
    database = undefined;
  });
});
