import { describe, expect, it, vi } from 'vitest';
import initSqlJs from 'sql.js';
import { resolve } from 'node:path';

describe('local workspace merge import', () => {
  it('should skip identical rows, copy conflicts, and preserve settings and source snapshots', async () => {
    const SQL = await initSqlJs({ locateFile: file => resolve('node_modules/sql.js/dist', file) });
    const target = new SQL.Database();
    const source = new SQL.Database();
    for (const db of [target, source]) {
      db.run('CREATE TABLE user_articles (id TEXT PRIMARY KEY, title TEXT, content TEXT)');
      db.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
      db.run('CREATE TABLE style_templates (id TEXT PRIMARY KEY, name TEXT, source_type TEXT)');
      db.run('CREATE TABLE sync_meta (cursor INTEGER, device_id TEXT, last_synced_at INTEGER)');
      db.run('CREATE TABLE sync_outbox (mutation_id TEXT PRIMARY KEY, table_name TEXT, row_id TEXT, base_rev INTEGER, data_json TEXT, deleted INTEGER)');
      db.run('CREATE TABLE sync_row_revs (table_name TEXT, row_id TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY(table_name,row_id))');
      db.run('CREATE TABLE sync_conflicts (table_name TEXT, row_id TEXT, cloud_rev INTEGER, cloud_json TEXT, PRIMARY KEY(table_name,row_id))');
    }
    target.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['same', '相同', '正文']);
    target.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['conflict', '云端标题', '云端正文']);
    target.run('INSERT INTO settings VALUES (?, ?)', ['modelName', 'cloud-model']);
    source.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['same', '相同', '正文']);
    source.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['conflict', '旧版标题', '旧版正文']);
    source.run('INSERT INTO settings VALUES (?, ?)', ['modelName', 'legacy-model']);
    source.run('INSERT INTO settings VALUES (?, ?)', ['apiKey', 'must-not-import']);
    source.run('INSERT INTO style_templates VALUES (?, ?, ?)', ['builtin', '内置', 'built-in']);
    source.run('INSERT INTO sync_meta VALUES (?, ?, ?)', [9999, 'other-dev', 123]);
    source.run('INSERT INTO sync_outbox VALUES (?, ?, ?, ?, ?, ?)', ['m1', 'user_articles', 'conflict', 0, '{}', 0]);
    source.run('INSERT INTO sync_row_revs VALUES (?, ?, ?, ?)', ['user_articles', 'conflict', 5, 0]);
    source.run('INSERT INTO sync_conflicts VALUES (?, ?, ?, ?)', ['user_articles', 'conflict', 6, '{}']);

    const { mergeWorkspaceDatabases } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    mergeWorkspaceDatabases(target, source);
    mergeWorkspaceDatabases(target, source);
    expect(target.exec('SELECT COUNT(*) FROM user_articles WHERE id = \'same\'')[0].values).toEqual([[1]]);
    expect(target.exec('SELECT COUNT(*) FROM user_articles WHERE id = \'conflict\'')[0].values).toEqual([[1]]);
    expect(target.exec('SELECT COUNT(*) FROM user_articles WHERE title = \'旧版标题\'')[0].values).toEqual([[1]]);
    expect(target.exec('SELECT value FROM settings WHERE key = \'modelName\'')[0].values).toEqual([['cloud-model']]);
    expect(target.exec('SELECT COUNT(*) FROM settings WHERE key = \'apiKey\'')[0].values).toEqual([[0]]);
    expect(target.exec('SELECT COUNT(*) FROM style_templates')[0].values).toEqual([[0]]);
    expect(target.exec('SELECT COUNT(*) FROM sync_meta')[0].values).toEqual([[0]]);
    expect(target.exec('SELECT COUNT(*) FROM sync_outbox')[0].values).toEqual([[0]]);
    expect(target.exec('SELECT COUNT(*) FROM sync_row_revs')[0].values).toEqual([[0]]);
    expect(target.exec('SELECT COUNT(*) FROM sync_conflicts')[0].values).toEqual([[0]]);
    expect(source.exec('SELECT COUNT(*) FROM settings WHERE key = \'apiKey\'')[0].values).toEqual([[0]]);
    expect(source.exec('SELECT COUNT(*) FROM user_articles WHERE title = \'旧版标题\'')[0].values).toEqual([[1]]);
  });
});
