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
    }
    target.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['same', '相同', '正文']);
    target.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['conflict', '云端标题', '云端正文']);
    target.run('INSERT INTO settings VALUES (?, ?)', ['modelName', 'cloud-model']);
    source.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['same', '相同', '正文']);
    source.run('INSERT INTO user_articles VALUES (?, ?, ?)', ['conflict', '旧版标题', '旧版正文']);
    source.run('INSERT INTO settings VALUES (?, ?)', ['modelName', 'legacy-model']);
    source.run('INSERT INTO settings VALUES (?, ?)', ['apiKey', 'must-not-import']);
    source.run('INSERT INTO style_templates VALUES (?, ?, ?)', ['builtin', '内置', 'built-in']);

    const { mergeWorkspaceDatabases } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    mergeWorkspaceDatabases(target, source);
    mergeWorkspaceDatabases(target, source);
    expect(target.exec('SELECT COUNT(*) FROM user_articles WHERE id = \'same\'')[0].values).toEqual([[1]]);
    expect(target.exec('SELECT COUNT(*) FROM user_articles WHERE id = \'conflict\'')[0].values).toEqual([[1]]);
    expect(target.exec('SELECT COUNT(*) FROM user_articles WHERE title = \'旧版标题\'')[0].values).toEqual([[1]]);
    expect(target.exec('SELECT value FROM settings WHERE key = \'modelName\'')[0].values).toEqual([['cloud-model']]);
    expect(target.exec('SELECT COUNT(*) FROM settings WHERE key = \'apiKey\'')[0].values).toEqual([[0]]);
    expect(target.exec('SELECT COUNT(*) FROM style_templates')[0].values).toEqual([[0]]);
    expect(source.exec('SELECT COUNT(*) FROM settings WHERE key = \'apiKey\'')[0].values).toEqual([[0]]);
    expect(source.exec('SELECT COUNT(*) FROM user_articles WHERE title = \'旧版标题\'')[0].values).toEqual([[1]]);
  });
});
