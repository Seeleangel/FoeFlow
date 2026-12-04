import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';

vi.mock('sql.js/dist/sql-wasm.wasm?url', () => ({ default: resolve('node_modules/sql.js/dist/sql-wasm.wasm') }));

class MemoryIndexedDB {
  readonly values = new Map<string, unknown>();
  puts = 0;
  transactions = 0;
  private releaseGate?: () => void;
  private gate?: Promise<void>;

  blockNextGet() {
    this.gate = new Promise<void>(resolve => { this.releaseGate = resolve; });
  }

  releaseNextGet() {
    this.releaseGate?.();
    this.gate = undefined;
  }

  open() {
    const request: Record<string, unknown> = {};
    queueMicrotask(() => {
      request.result = {
        transaction: () => this.transaction(),
      };
      (request.onsuccess as (() => void) | undefined)?.();
    });
    return request;
  }

  private transaction() {
    this.transactions++;
    const tx: Record<string, unknown> = {};
    let completed = false;
    const complete = () => {
      if (completed) return;
      completed = true;
      queueMicrotask(() => (tx.oncomplete as (() => void) | undefined)?.());
    };
    tx.objectStore = () => ({
      get: (key: string) => {
        const request: Record<string, unknown> = {};
        queueMicrotask(async () => {
          if (this.gate) await this.gate;
          request.result = this.values.get(key);
          (request.onsuccess as (() => void) | undefined)?.();
          complete();
        });
        return request;
      },
      put: (value: unknown, key: string) => {
        this.values.set(key, value);
        this.puts++;
        complete();
        return {};
      },
    });
    return tx;
  }
}

const originalIndexedDB = globalThis.indexedDB;
const OriginalBroadcastChannel = globalThis.BroadcastChannel;

afterEach(() => {
  vi.useRealTimers();
  Object.assign(globalThis, { indexedDB: originalIndexedDB, BroadcastChannel: OriginalBroadcastChannel });
});

describe('browserDb cached writes', () => {
  it('should coalesce writes into one snapshot and reuse the parsed database for reads', async () => {
    const storage = new MemoryIndexedDB();
    Object.assign(globalThis, {
      indexedDB: storage,
      BroadcastChannel: class { addEventListener() {} postMessage() {} },
    });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const db = await openBrowserDb('write-coalescing');
    vi.useFakeTimers();
    await db.execute('CREATE TABLE entries (id TEXT)');
    await db.execute('INSERT INTO entries (id) VALUES (?)', ['a']);
    await db.execute('INSERT INTO entries (id) VALUES (?)', ['b']);
    expect(storage.puts).toBe(0);
    await vi.advanceTimersByTimeAsync(30);
    expect(storage.puts).toBe(1);

    const transactions = storage.transactions;
    expect(await db.select('SELECT * FROM entries ORDER BY id')).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(await db.select('SELECT COUNT(*) AS count FROM entries')).toEqual([{ count: 2 }]);
    expect(storage.transactions).toBe(transactions);
  });

  it('should replay pending operations on the latest snapshot from another tab', async () => {
    const storage = new MemoryIndexedDB();
    Object.assign(globalThis, {
      indexedDB: storage,
      BroadcastChannel: class { addEventListener() {} postMessage() {} },
    });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const first = await openBrowserDb('shared-workspace');
    vi.useFakeTimers();
    await first.execute('CREATE TABLE entries (id TEXT)');
    await vi.advanceTimersByTimeAsync(30);

    const second = await openBrowserDb('shared-workspace');
    await first.execute('INSERT INTO entries (id) VALUES (?)', ['first']);
    await second.execute('INSERT INTO entries (id) VALUES (?)', ['second']);
    await vi.advanceTimersByTimeAsync(30);

    const verifier = await openBrowserDb('shared-workspace');
    expect(await verifier.select('SELECT id FROM entries ORDER BY id')).toEqual([{ id: 'first' }, { id: 'second' }]);
  });

  it('should drain writes arriving during an in-flight flush before close', async () => {
    const storage = new MemoryIndexedDB();
    Object.assign(globalThis, {
      indexedDB: storage,
      BroadcastChannel: class { addEventListener() {} postMessage() {} },
    });
    const { openBrowserDb } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    const db = await openBrowserDb('close-during-flush');
    vi.useFakeTimers();
    await db.execute('CREATE TABLE entries (id TEXT)');
    storage.blockNextGet();
    await vi.advanceTimersByTimeAsync(30);

    await db.execute('INSERT INTO entries (id) VALUES (?)', ['late-write']);
    const closing = db.flush();
    storage.releaseNextGet();
    await closing;

    expect(storage.puts).toBe(2);
    const verifier = await openBrowserDb('close-during-flush');
    expect(await verifier.select('SELECT * FROM entries')).toEqual([{ id: 'late-write' }]);
  });

  it('should refuse importing another account workspace and survive snapshots lacking settings during scrubLocalApiKeys', async () => {
    const storage = new MemoryIndexedDB();
    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs({ locateFile: file => resolve('node_modules/sql.js/dist', file) });
    const otherDb = new SQL.Database();
    otherDb.run('CREATE TABLE user_articles (id TEXT PRIMARY KEY, title TEXT)');
    otherDb.run('INSERT INTO user_articles VALUES (?, ?)', ['a1', 'secret']);
    storage.values.set('sqlite:account-a', otherDb.export());
    otherDb.close();
    const myDb = new SQL.Database();
    myDb.run('CREATE TABLE user_articles (id TEXT PRIMARY KEY, title TEXT)');
    storage.values.set('sqlite:account-b', myDb.export());
    myDb.close();
    storage.open = () => {
      const request: Record<string, unknown> = {};
      queueMicrotask(() => {
        request.result = {
          close() {},
          transaction: () => {
            const baseTx = (storage as unknown as { transaction(): Record<string, unknown> }).transaction();
            const origObjectStore = baseTx.objectStore as () => Record<string, unknown>;
            baseTx.objectStore = () => ({
              ...origObjectStore(),
              getAllKeys: () => {
                const req: Record<string, unknown> = {};
                queueMicrotask(() => {
                  req.result = [...storage.values.keys()];
                  (req.onsuccess as (() => void) | undefined)?.();
                });
                return req;
              },
            });
            return baseTx;
          },
        };
        (request.onsuccess as (() => void) | undefined)?.();
      });
      return request;
    };
    Object.assign(globalThis, {
      indexedDB: storage,
      BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} },
    });
    const { listImportableWorkspaces, importLegacyWorkspace, scrubLocalApiKeys } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    expect(await listImportableWorkspaces('account-b')).toEqual([]);
    await expect(importLegacyWorkspace('account-b', 'sqlite:account-a')).rejects.toThrow();
    await expect(scrubLocalApiKeys()).resolves.toBeUndefined();
  });

  it('should scrub both apiKey and imapAuthCode without exporting clean snapshots', async () => {
    const storage = new MemoryIndexedDB();
    const initSqlJs = (await import('sql.js')).default;
    const SQL = await initSqlJs({ locateFile: file => resolve('node_modules/sql.js/dist', file) });

    const dirtyDb = new SQL.Database();
    dirtyDb.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    dirtyDb.run("INSERT INTO settings VALUES ('apiKey', 'sk-legacy'), ('imapAuthCode', 'imap-secret'), ('modelName', 'ecnu-max')");
    storage.values.set('sqlite:dirty-ws', dirtyDb.export());
    dirtyDb.close();

    const cleanDb = new SQL.Database();
    cleanDb.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    cleanDb.run("INSERT INTO settings VALUES ('modelName', 'ecnu-max')");
    storage.values.set('sqlite:clean-ws', cleanDb.export());
    cleanDb.close();

    storage.open = () => {
      const request: Record<string, unknown> = {};
      queueMicrotask(() => {
        request.result = {
          close() {},
          transaction: () => {
            const baseTx = (storage as unknown as { transaction(): Record<string, unknown> }).transaction();
            const origObjectStore = baseTx.objectStore as () => Record<string, unknown>;
            baseTx.objectStore = () => ({
              ...origObjectStore(),
              getAllKeys: () => {
                const req: Record<string, unknown> = {};
                queueMicrotask(() => {
                  req.result = [...storage.values.keys()];
                  (req.onsuccess as (() => void) | undefined)?.();
                });
                return req;
              },
            });
            return baseTx;
          },
        };
        (request.onsuccess as (() => void) | undefined)?.();
      });
      return request;
    };
    Object.assign(globalThis, {
      indexedDB: storage,
      BroadcastChannel: class { addEventListener() {} postMessage() {} close() {} },
    });

    const { scrubLocalApiKeys, mergeWorkspaceDatabases } = await vi.importActual<typeof import('@/lib/browserDb')>('@/lib/browserDb');
    await scrubLocalApiKeys();

    // Only dirty-ws should trigger a store.put; clean-ws avoids redundant export.
    expect(storage.puts).toBe(1);

    const verifiedDirty = new SQL.Database(storage.values.get('sqlite:dirty-ws') as Uint8Array);
    expect(verifiedDirty.exec('SELECT key, value FROM settings ORDER BY key')[0]?.values).toEqual([['modelName', 'ecnu-max']]);
    verifiedDirty.close();

    const mergeFrom = new SQL.Database();
    mergeFrom.run('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    mergeFrom.run("INSERT INTO settings VALUES ('apiKey', 'sk-legacy'), ('imapAuthCode', 'imap-secret'), ('modelName', 'ecnu-max')");
    const mergeTo = new SQL.Database();
    mergeWorkspaceDatabases(mergeTo, mergeFrom);
    expect(mergeFrom.exec('SELECT key FROM settings')[0]?.values).toEqual([['modelName']]);
    mergeFrom.close();
    mergeTo.close();
  });
});
