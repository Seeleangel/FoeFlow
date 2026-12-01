import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'
import { captureMutation, syncWorkspace, resolveConflict, syncStatus, syncConflicts, type MutationMeta } from './syncClient'

const STORE = 'workspace'
const LEGACY_KEY = 'sqlite'
const LEGACY_OWNER = 'legacy-owner'
const FLUSH_DELAY_MS = 25
const sqlite = () => initSqlJs({ locateFile: () => wasmUrl })

function openStorage(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('foeflow-web', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

type Operation<T> = (db: Database) => T

export async function openBrowserDb(workspace: string) {
  const key = `sqlite:${workspace}`
  const [SQL, storage] = await Promise.all([
    sqlite(),
    openStorage(),
  ])
  storage.onversionchange = () => storage.close()

  let cache: Database | undefined
  let cachePromise: Promise<Database> | undefined
  let pending: Operation<unknown>[] = []
  let flushTimer: ReturnType<typeof setTimeout> | undefined
  let flushing: Promise<void> | undefined
  let dirtyFromChannel = false
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(`foeflow-db:${workspace}`)
  channel?.addEventListener('message', () => {
    if (pending.length || flushing) {
      dirtyFromChannel = true
      return
    }
    cache?.close()
    cache = undefined
    cachePromise = undefined
  })

  function loadCache(): Promise<Database> {
    if (cache) return Promise.resolve(cache)
    return cachePromise ??= new Promise((resolve, reject) => {
      const tx = storage.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(key)
      request.onsuccess = () => {
        cache = new SQL.Database(request.result)
        resolve(cache)
      }
      request.onerror = () => reject(request.error)
      tx.onerror = () => reject(tx.error)
    })
  }

  function flushBatch(): Promise<void> {
    const batch = pending.splice(0)
    return new Promise<void>((resolve, reject) => {
      const tx = storage.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      let db: Database | undefined
      let failure: unknown
      const request = store.get(key)
      request.onsuccess = () => {
        try {
          // Replay every optimistic operation on the latest snapshot so another
          // tab's committed writes are never replaced by a stale local cache.
          db = new SQL.Database(request.result)
          for (const operation of batch) {
            try {
              db.run('SAVEPOINT foeflow_op')
              operation(db)
              db.run('RELEASE SAVEPOINT foeflow_op')
            } catch (opErr) {
              try { db.run('ROLLBACK TO SAVEPOINT foeflow_op'); db.run('RELEASE SAVEPOINT foeflow_op'); } catch { /* ignore */ }
              console.error('[browserDb] isolated failed operation:', opErr)
            }
          }
          store.put(db.export(), key)
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
      tx.oncomplete = () => {
        try {
          for (const operation of pending) operation(db!)
          const nextCache = db!
          cache?.close()
          cache = nextCache
          db = undefined
          cachePromise = Promise.resolve(nextCache)
          channel?.postMessage('committed')
          resolve()
        } catch (error) {
          failure = error
          reject(error)
        }
      }
      tx.onabort = () => {
        pending = [...batch, ...pending]
        db?.close()
        reject(failure ?? tx.error ?? new Error('浏览器未能保存工作区'))
      }
    })
  }

  function flush(): Promise<void> {
    if (flushing) return flushing
    flushing = (async () => {
      while (pending.length) await flushBatch()
    })().finally(() => {
      flushing = undefined
      if (dirtyFromChannel && !pending.length) {
        dirtyFromChannel = false
        cache?.close()
        cache = undefined
        cachePromise = undefined
      }
    })
    return flushing
  }

  function scheduleFlush() {
    if (flushing) return
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = setTimeout(() => {
      flushTimer = undefined
      flush().catch(error => console.error('[browserDb] flush failed:', error))
    }, FLUSH_DELAY_MS)
  }

  const flushOnHide = () => { flush().catch(error => console.error('[browserDb] flush failed:', error)) }
  window.addEventListener('pagehide', flushOnHide)
  document.addEventListener('visibilitychange', flushOnHide)

  function execute<T>(operation: Operation<T>): Promise<T> {
    return loadCache().then(db => {
      const result = operation(db)
      pending.push(operation as Operation<unknown>)
      scheduleFlush()
      return result
    })
  }

  return {
    flush,
    sync: async () => {
      await flush();
      const db = await loadCache();
      try {
        const report = await syncWorkspace(db, operation => {
          operation(db);
          pending.push(operation as Operation<unknown>);
        });
        await flush();
        return report;
      } catch (error) {
        await flush();
        throw error;
      }
    },
    resolveConflict: async (table: string, rowId: string, useLocal: boolean) => {
      await flush();
      const db = await loadCache();
      await resolveConflict(db, table, rowId, useLocal, operation => {
        operation(db);
        pending.push(operation as Operation<unknown>);
      });
      await flush();
    },
    syncStatus: async () => syncStatus(await loadCache()),
    syncConflicts: async () => syncConflicts(await loadCache()),
    execute(query: string, values?: unknown[], meta?: MutationMeta) {
      return execute((db) => { db.run(query, values as SqlValue[] | undefined); if (meta) captureMutation(db, meta); return { rowsAffected: db.getRowsModified() } })
    },
    select<T>(query: string, values?: unknown[]) {
      return loadCache().then(db => {
        const statement = db.prepare(query, values as SqlValue[] | undefined)
        try {
          const rows: Record<string, SqlValue>[] = []
          while (statement.step()) rows.push(statement.getAsObject())
          return rows as T
        } finally {
          statement.free()
        }
      })
    },
  }
}

export async function hasLegacyWorkspace(): Promise<boolean> {
  const storage = await openStorage()
  try {
    return await new Promise((resolve, reject) => {
      const tx = storage.transaction(STORE)
      const store = tx.objectStore(STORE)
      const snapshot = store.get(LEGACY_KEY)
      const owner = store.get(LEGACY_OWNER)
      tx.oncomplete = () => resolve(Boolean(snapshot.result && !owner.result))
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    storage.close()
  }
}

function copyId(row: Record<string, SqlValue>): string {
  const source = JSON.stringify(row);
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++) hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  return 'import-' + (hash >>> 0).toString(16);
}

export function mergeWorkspaceDatabases(to: Database, from: Database): void {
  from.run("DELETE FROM settings WHERE key = 'apiKey'");
  const tables = from.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0]?.values ?? [];
  for (const [name] of tables) {
    const table = String(name);
    if (['settings', 'imap_emails', 'golden_candidates'].includes(table)) continue;
    const sourceColumns = from.exec(`PRAGMA table_info("${table}")`)[0]?.values.map(row => String(row[1])) ?? [];
    const targetColumns = to.exec(`PRAGMA table_info("${table}")`)[0]?.values.map(row => String(row[1])) ?? [];
    const columns = sourceColumns.filter(column => targetColumns.includes(column));
    if (!columns.length) continue;
    const rows = from.prepare(`SELECT ${columns.map(column => `"${column}"`).join(',')} FROM "${table}"`);
    try {
      while (rows.step()) {
        const row = rows.getAsObject() as Record<string, SqlValue>;
        if (table === 'style_templates' && row.source_type === 'built-in') continue;
        const primaryKey = ['id', 'run_id', 'event_id', 'audit_id'].find(column => targetColumns.includes(column));
        const existing = primaryKey ? to.prepare(`SELECT ${columns.map(column => `"${column}"`).join(',')} FROM "${table}" WHERE ${primaryKey} = ?`).get([row[primaryKey]]) : undefined;
        if (existing && JSON.stringify(existing) === JSON.stringify(row)) continue;
        if (primaryKey) row[primaryKey] = copyId(row);
        const placeholders = columns.map(() => '?').join(',');
        to.run(`INSERT OR IGNORE INTO "${table}" (${columns.map(column => `"${column}"`).join(',')}) VALUES (${placeholders})`, columns.map(column => row[column]));
      }
    } finally {
      rows.free();
    }
  }
}

export async function scrubLocalApiKeys(): Promise<void> {
  const [SQL, storage] = await Promise.all([sqlite(), openStorage()]);
  try {
    const keys = await new Promise<string[]>((resolve, reject) => {
      const tx = storage.transaction(STORE);
      const request = tx.objectStore(STORE).getAllKeys();
      request.onsuccess = () => resolve(request.result.map(String).filter(key => key === LEGACY_KEY || key.startsWith('sqlite:')));
      request.onerror = () => reject(request.error);
    });
    for (const key of keys) {
      const tx = storage.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const snapshot = store.get(key);
      await new Promise<void>((resolve, reject) => {
        snapshot.onsuccess = () => {
          try {
            const db = new SQL.Database(snapshot.result);
            db.run("DELETE FROM settings WHERE key = 'apiKey'");
            store.put(db.export(), key);
            db.close();
            resolve();
          } catch (error) { reject(error); }
        };
        snapshot.onerror = () => reject(snapshot.error);
      });
    }
  } finally {
    storage.close();
  }
}

export async function listImportableWorkspaces(currentWorkspace: string): Promise<{ key: string; label: string }[]> {
  const storage = await openStorage();
  try {
    return await new Promise((resolve, reject) => {
      const tx = storage.transaction(STORE);
      const request = tx.objectStore(STORE).getAllKeys();
      request.onsuccess = () => {
        const keys = request.result.map(String).filter(key => key === LEGACY_KEY || key.startsWith('sqlite:') && key !== `sqlite:${currentWorkspace}`);
        resolve(keys.map(key => ({ key, label: key === LEGACY_KEY ? '未登录旧快照' : key.slice(7) })));
      };
      request.onerror = () => reject(request.error);
    });
  } finally {
    storage.close();
  }
}

export async function importLegacyWorkspace(workspace: string, sourceKey = LEGACY_KEY): Promise<void> {
  const [SQL, storage] = await Promise.all([sqlite(), openStorage()])
  const key = `sqlite:${workspace}`
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = storage.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const snapshot = store.get(sourceKey)
      const owner = store.get(LEGACY_OWNER)
      const current = store.get(key)
      let failure: unknown
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(failure ?? tx.error)
      // Requests on this transaction finish in order; this callback runs while
      // the transaction is active and writes the copy and claim together.
      current.onsuccess = () => {
        let from: Database | undefined
        let to: Database | undefined
        try {
          if (!snapshot.result || sourceKey === LEGACY_KEY && owner.result) throw new Error('此浏览器没有可导入的旧版工作区。')
          to = new SQL.Database(current.result)
          from = new SQL.Database(snapshot.result)
          from.run("DELETE FROM settings WHERE key = 'apiKey'")
          mergeWorkspaceDatabases(to, from)
          store.put(to.export(), key)
          if (sourceKey === LEGACY_KEY) store.put(workspace, LEGACY_OWNER)
        } catch (error) {
          failure = error
          tx.abort()
        } finally {
          to?.close()
          from?.close()
        }
      }
    })
  } finally {
    storage.close()
  }
}
