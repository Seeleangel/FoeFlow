import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';

vi.mock('sql.js/dist/sql-wasm.wasm?url', () => ({ default: resolve('node_modules/sql.js/dist/sql-wasm.wasm') }));

class Storage {
  values = new Map<string, unknown>();
  private gate?: Promise<void>;
  private release?: () => void;
  blockNextGet() { this.gate = new Promise<void>(resolve => { this.release = resolve; }); }
  releaseNextGet() { this.release?.(); this.gate = undefined; }
  open() {
    const request: Record<string, unknown> = {};
    queueMicrotask(() => { request.result = { transaction: () => this.transaction() }; (request.onsuccess as (() => void) | undefined)?.(); });
    return request;
  }
  private transaction() {
    const tx: Record<string, unknown> = {};
    let completed = false;
    const complete = () => { if (!completed) { completed = true; queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.()); } };
    tx.objectStore = () => ({
      get: (key: string) => {
        const request: Record<string, unknown> = {};
        queueMicrotask(async () => {
          if (this.gate) await this.gate;
          request.result = this.values.get(key); (request.onsuccess as (() => void) | undefined)?.(); complete(); });
        return request;
      },
      put: (value: unknown, key: string) => { this.values.set(key, value); complete(); return {}; },
    });
    return tx;
  }
}

const originalIndexedDB = globalThis.indexedDB;
const OriginalBroadcastChannel = globalThis.BroadcastChannel;
afterEach(() => { Object.assign(globalThis, { indexedDB: originalIndexedDB, BroadcastChannel: OriginalBroadcastChannel }); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('offline outbox synchronization', () => {
  it('should replay without duplicates, retain offline writes, and exclude secrets', async () => {
    const storage = new Storage();
    Object.assign(globalThis, { indexedDB: storage, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const db = await openBrowserDb('sync-workspace');
    await db.execute('CREATE TABLE generated_drafts (id TEXT PRIMARY KEY, content_text TEXT, mode TEXT)');
    await db.execute('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    await db.execute('CREATE TABLE sync_outbox (mutation_id TEXT PRIMARY KEY, table_name TEXT, row_id TEXT, base_rev INTEGER, data_json TEXT, deleted INTEGER)');
    await db.execute('CREATE TABLE sync_meta (cursor INTEGER, device_id TEXT, last_synced_at INTEGER)');
    await db.execute('CREATE TABLE sync_row_revs (table_name TEXT, row_id TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY(table_name,row_id))');
    await db.execute('CREATE TABLE sync_conflicts (table_name TEXT, row_id TEXT, cloud_json TEXT, PRIMARY KEY(table_name,row_id))');
    await db.execute('INSERT INTO generated_drafts (id,content_text,mode) VALUES (?,?,?)', ['draft-1', 'offline', 'generator-draft'], { table: 'generated_drafts', ids: ['draft-1'], deleted: false });
    await db.execute('INSERT INTO settings (key,value) VALUES (?,?)', ['apiKey', 'must-not-sync']);
    expect((await db.select('SELECT COUNT(*) AS count FROM sync_outbox'))[0].count).toBe(1);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await expect(db.sync!()).rejects.toThrow();
    expect((await db.select('SELECT COUNT(*) AS count FROM sync_outbox'))[0].count).toBe(1);

    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      if (options?.method === 'POST') {
        const body = JSON.parse(String(options.body));
        expect(body.batchId).toMatch(/^batch-[0-9a-f]{8}$/);
        return new Response(JSON.stringify({ batchId: body.batchId, changes: body.changes.map((change: { table: string; id: string; data: Record<string, unknown>; deleted: boolean }, index: number) => ({ table: change.table, id: change.id, rev: 1, cursor: index + 1, data: { ...change.data, unknown_future_col: 'ignored' }, deleted: change.deleted })), conflicts: [], copies: [], cursor: body.changes.length }));
      }
      return new Response(JSON.stringify({ changes: [], cursor: 0, hasMore: false }));
    }));
    await db.sync!();
    expect((await db.select('SELECT COUNT(*) AS count FROM sync_outbox'))[0].count).toBe(0);
    expect((await db.select('SELECT rev FROM sync_row_revs WHERE table_name = \'generated_drafts\''))[0].rev).toBe(1);
    await db.sync!();
    expect((await db.select('SELECT COUNT(*) AS count FROM generated_drafts'))[0].count).toBe(1);
  });

  it('should retain conflicts until resolution and use the actual cloud revision', async () => {
    const storage = new Storage();
    Object.assign(globalThis, { indexedDB: storage, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const db = await openBrowserDb('conflict-workspace');
    await db.execute('CREATE TABLE generated_drafts (id TEXT PRIMARY KEY, content_text TEXT, mode TEXT)');
    await db.execute('CREATE TABLE sync_outbox (mutation_id TEXT PRIMARY KEY, table_name TEXT, row_id TEXT, base_rev INTEGER, data_json TEXT, deleted INTEGER)');
    await db.execute('CREATE TABLE sync_meta (cursor INTEGER, device_id TEXT, last_synced_at INTEGER)');
    await db.execute('CREATE TABLE sync_row_revs (table_name TEXT, row_id TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY(table_name,row_id))');
    await db.execute('CREATE TABLE sync_conflicts (table_name TEXT, row_id TEXT, cloud_rev INTEGER, cloud_json TEXT, PRIMARY KEY(table_name,row_id))');
    await db.execute('INSERT INTO generated_drafts VALUES (?,?,?)', ['draft-conflict', 'local', 'generator-draft'], { table: 'generated_drafts', ids: ['draft-conflict'], deleted: false });
    await db.execute('INSERT INTO sync_conflicts VALUES (?,?,?,?)', ['generated_drafts', 'draft-conflict', 7, '{"id":"draft-conflict","content_text":"cloud"}']);
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      const body = JSON.parse(String(options?.body));
      expect(body.changes[0].baseRev).toBe(7);
      return new Response(JSON.stringify({ batchId: body.batchId, changes: [{ table: 'generated_drafts', id: 'draft-conflict', rev: 8, data: body.changes[0].data, deleted: false }], conflicts: [], copies: [], cursor: 8 }));
    }));
    await db.resolveConflict!('generated_drafts', 'draft-conflict', true);
    expect((await db.select('SELECT rev FROM sync_row_revs WHERE table_name = \'generated_drafts\''))[0].rev).toBe(8);
    expect((await db.select('SELECT COUNT(*) AS count FROM sync_outbox'))[0].count).toBe(0);

    await db.execute('UPDATE generated_drafts SET content_text = ? WHERE id = ?', ['new-local', 'draft-conflict'], { table: 'generated_drafts', ids: ['draft-conflict'], deleted: false });
    await db.execute('INSERT INTO sync_conflicts VALUES (?,?,?,?)', ['generated_drafts', 'draft-conflict', 8, '{"id":"draft-conflict","content_text":"cloud-kept"}']);
    await db.resolveConflict!('generated_drafts', 'draft-conflict', false);
    expect((await db.select('SELECT content_text FROM generated_drafts WHERE id = ?', ['draft-conflict']))[0].content_text).toBe('cloud-kept');
    expect((await db.select('SELECT COUNT(*) AS count FROM sync_outbox'))[0].count).toBe(0);
  });

  it('should enqueue explicit id-plus-mode and time-based batch deletions', async () => {
    const storage = new Storage();
    Object.assign(globalThis, { indexedDB: storage, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const db = await openBrowserDb('delete-workspace');
    await db.execute('CREATE TABLE generated_drafts (id TEXT PRIMARY KEY, content_text TEXT, mode TEXT)');
    await db.execute('CREATE TABLE analytics_events (event_id TEXT PRIMARY KEY, occurred_at INTEGER)');
    await db.execute('CREATE TABLE sync_outbox (mutation_id TEXT PRIMARY KEY, table_name TEXT, row_id TEXT, base_rev INTEGER, data_json TEXT, deleted INTEGER)');
    await db.execute('CREATE TABLE sync_row_revs (table_name TEXT, row_id TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY(table_name,row_id))');
    await db.execute('INSERT INTO generated_drafts VALUES (?,?,?)', ['draft-delete', 'x', 'generator-draft'], { table: 'generated_drafts', ids: ['draft-delete'], deleted: false });
    await db.execute('DELETE FROM generated_drafts WHERE id = ? AND mode = ?', ['draft-delete', 'generator-draft'], { table: 'generated_drafts', ids: ['draft-delete'], deleted: true });
    await db.execute('INSERT INTO analytics_events VALUES (?,?)', ['old-event', 1], { table: 'analytics_events', ids: ['old-event'], deleted: false });
    await db.execute('DELETE FROM analytics_events WHERE occurred_at < ?', [100], { table: 'analytics_events', ids: ['old-event'], deleted: true });
    const rows = await db.select('SELECT table_name,row_id,deleted FROM sync_outbox WHERE deleted = 1 ORDER BY table_name');
    expect(rows).toEqual([
      { table_name: 'analytics_events', row_id: 'old-event', deleted: 1 },
      { table_name: 'generated_drafts', row_id: 'draft-delete', deleted: 1 },
    ]);
  });

  it('should preserve another tab write arriving during sync', async () => {
    const storage = new Storage();
    Object.assign(globalThis, { indexedDB: storage, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const first = await openBrowserDb('concurrent-workspace');
    await first.execute('CREATE TABLE generated_drafts (id TEXT PRIMARY KEY, content_text TEXT, mode TEXT)');
    await first.execute('CREATE TABLE sync_outbox (mutation_id TEXT PRIMARY KEY, table_name TEXT, row_id TEXT, base_rev INTEGER, data_json TEXT, deleted INTEGER)');
    await first.execute('CREATE TABLE sync_meta (cursor INTEGER, device_id TEXT, last_synced_at INTEGER)');
    await first.execute('CREATE TABLE sync_row_revs (table_name TEXT, row_id TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY(table_name,row_id))');
    await first.execute('CREATE TABLE sync_conflicts (table_name TEXT, row_id TEXT, cloud_rev INTEGER, cloud_json TEXT, PRIMARY KEY(table_name,row_id))');
    await first.execute('INSERT INTO generated_drafts VALUES (?,?,?)', ['first', 'A', 'generator-draft'], { table: 'generated_drafts', ids: ['first'], deleted: false });
    vi.useFakeTimers();
    await vi.advanceTimersByTimeAsync(30);
    const second = await openBrowserDb('concurrent-workspace');
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      if (options?.method !== 'POST') return new Response(JSON.stringify({ changes: [], cursor: 0, hasMore: false }));
      await gate;
      const body = JSON.parse(String(options.body));
      return new Response(JSON.stringify({ batchId: body.batchId, changes: body.changes.map((change: { table: string; id: string; data: Record<string, unknown>; deleted: boolean }, index: number) => ({ table: change.table, id: change.id, rev: 1, cursor: index + 1, data: change.data, deleted: change.deleted })), conflicts: [], copies: [], cursor: body.changes.length }));
    }));
    const syncing = first.sync!();
    await second.execute('INSERT INTO generated_drafts VALUES (?,?,?)', ['second', 'B', 'generator-draft'], { table: 'generated_drafts', ids: ['second'], deleted: false });
    await second.execute('UPDATE generated_drafts SET content_text = ? WHERE id = ?', ['A-new', 'first'], { table: 'generated_drafts', ids: ['first'], deleted: false });
    await vi.advanceTimersByTimeAsync(30);
    release();
    await syncing;
    const verifier = await openBrowserDb('concurrent-workspace');
    expect((await verifier.select('SELECT COUNT(*) AS count FROM generated_drafts'))[0].count).toBe(2);
    expect(await verifier.select('SELECT content_text FROM generated_drafts WHERE id = ?', ['first'])).toEqual([{ content_text: 'A-new' }]);
    expect(await verifier.select('SELECT row_id FROM sync_outbox ORDER BY row_id')).toEqual([{ row_id: 'first' }, { row_id: 'second' }]);
  });

  it('should coalesce outbox mutations chronologically by rowid and not advance sync_row_revs on conflicted rows', async () => {
    const storage = new Storage();
    Object.assign(globalThis, { indexedDB: storage, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const db = await openBrowserDb('order-and-rev-workspace');
    await db.execute('CREATE TABLE generated_drafts (id TEXT PRIMARY KEY, content_text TEXT, mode TEXT)');
    await db.execute('CREATE TABLE user_articles (id TEXT PRIMARY KEY, title TEXT, content TEXT)');
    await db.execute('CREATE TABLE sync_outbox (mutation_id TEXT PRIMARY KEY, table_name TEXT, row_id TEXT, base_rev INTEGER, data_json TEXT, deleted INTEGER)');
    await db.execute('CREATE TABLE sync_meta (cursor INTEGER, device_id TEXT, last_synced_at INTEGER)');
    await db.execute('CREATE TABLE sync_row_revs (table_name TEXT, row_id TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY(table_name,row_id))');
    await db.execute('CREATE TABLE sync_conflicts (table_name TEXT, row_id TEXT, cloud_rev INTEGER, cloud_json TEXT, PRIMARY KEY(table_name,row_id))');

    // Insert older mutation with lexicographically LARGER UUID ('zzzz...') and newer mutation with SMALLER UUID ('0000...')
    await db.execute('INSERT INTO generated_drafts VALUES (?,?,?)', ['draft-order', 'latest-v2', 'generator-draft']);
    await db.execute('INSERT INTO sync_outbox VALUES (?,?,?,?,?,?)', ['zzzz-older', 'generated_drafts', 'draft-order', 0, JSON.stringify({ id: 'draft-order', content_text: 'older-v1', mode: 'generator-draft' }), 0]);
    await db.execute('INSERT INTO sync_outbox VALUES (?,?,?,?,?,?)', ['0000-newer', 'generated_drafts', 'draft-order', 0, JSON.stringify({ id: 'draft-order', content_text: 'latest-v2', mode: 'generator-draft' }), 0]);

    // Conflicted non-draft row at local rev 1
    await db.execute('INSERT INTO user_articles VALUES (?,?,?)', ['art-1', 'local-title', 'local']);
    await db.execute('INSERT INTO sync_row_revs VALUES (?,?,?,?)', ['user_articles', 'art-1', 1, 0]);
    await db.execute('INSERT INTO sync_outbox VALUES (?,?,?,?,?,?)', ['mut-art-1', 'user_articles', 'art-1', 1, JSON.stringify({ id: 'art-1', title: 'local-title', content: 'local' }), 0]);

    let pushedDraftText = '';
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      if (options?.method === 'POST') {
        const body = JSON.parse(String(options.body));
        pushedDraftText = body.changes.find((c: { id: string }) => c.id === 'draft-order')?.data?.content_text ?? '';
        return new Response(JSON.stringify({
          batchId: body.batchId,
          changes: [{ table: 'generated_drafts', id: 'draft-order', rev: 1, cursor: 1, data: { id: 'draft-order', content_text: pushedDraftText, mode: 'generator-draft' }, deleted: false }],
          conflicts: [{ table: 'user_articles', id: 'art-1', baseRev: 2, cloud: { id: 'art-1', title: 'cloud-title', content: 'cloud' }, deleted: false }],
          copies: [],
          cursor: 2,
        }));
      }
      return new Response(JSON.stringify({
        changes: [{ table: 'user_articles', id: 'art-1', rev: 2, cursor: 2, data: { id: 'art-1', title: 'cloud-title', content: 'cloud' }, deleted: false }],
        cursor: 2,
        hasMore: false,
      }));
    }));

    await db.sync!();
    expect(pushedDraftText).toBe('latest-v2');
    expect((await db.select('SELECT content_text FROM generated_drafts WHERE id = ?', ['draft-order']))[0].content_text).toBe('latest-v2');
    // Conflicted row must retain rev=1 so subsequent local edit does not silently overwrite cloud rev=2
    expect((await db.select('SELECT rev FROM sync_row_revs WHERE table_name = ? AND row_id = ?', ['user_articles', 'art-1']))[0].rev).toBe(1);
    expect((await db.select('SELECT title FROM user_articles WHERE id = ?', ['art-1']))[0].title).toBe('local-title');
  });

  it('should push more than 500 deleted rows in separate batches', async () => {
    const storage = new Storage();
    Object.assign(globalThis, { indexedDB: storage, BroadcastChannel: class { addEventListener() {} postMessage() {} } });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const db = await openBrowserDb('batch-workspace');
    await db.execute('CREATE TABLE generated_drafts (id TEXT PRIMARY KEY, content_text TEXT, mode TEXT)');
    await db.execute('CREATE TABLE sync_outbox (mutation_id TEXT PRIMARY KEY, table_name TEXT, row_id TEXT, base_rev INTEGER, data_json TEXT, deleted INTEGER)');
    await db.execute('CREATE TABLE sync_meta (cursor INTEGER, device_id TEXT, last_synced_at INTEGER)');
    await db.execute('CREATE TABLE sync_row_revs (table_name TEXT, row_id TEXT, rev INTEGER, deleted INTEGER, PRIMARY KEY(table_name,row_id))');
    const ids = Array.from({ length: 501 }, (_, index) => `draft-${index}`);
    await db.execute(`WITH RECURSIVE numbers(value) AS (SELECT 0 UNION ALL SELECT value + 1 FROM numbers WHERE value < 500)
      INSERT INTO generated_drafts SELECT 'draft-' || value, 'old', 'generator-draft' FROM numbers`, [], { table: 'generated_drafts', ids, deleted: true });
    const batchSizes: number[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url, options) => {
      if (options?.method !== 'POST') return new Response(JSON.stringify({ changes: [], cursor: 0, hasMore: false }));
      const body = JSON.parse(String(options.body));
      batchSizes.push(body.changes.length);
      return new Response(JSON.stringify({ batchId: body.batchId, changes: body.changes.map((change: { table: string; id: string; data: Record<string, unknown>; deleted: boolean }, index: number) => ({ table: change.table, id: change.id, rev: 1, cursor: index + 1, data: change.data, deleted: change.deleted })), conflicts: [], copies: [], cursor: body.changes.length }));
    }));
    await db.sync!();
    expect(batchSizes).toEqual([500, 1]);
    expect((await db.select('SELECT COUNT(*) AS count FROM sync_outbox'))[0].count).toBe(0);
  });
});
