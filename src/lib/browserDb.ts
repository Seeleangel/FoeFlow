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

function hasTable(db: Database, table: string): boolean {
  const stmt = db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?");
  try {
    stmt.bind([table]);
    return stmt.step();
  } finally {
    stmt.free();
  }
}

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
  let syncingCount = 0
  let activeSync: Promise<void> | undefined
  let dirtyFromChannel = false
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(`foeflow-db:${workspace}`)
  channel?.addEventListener('message', () => {
    if (pending.length || flushing || syncingCount > 0) {
      dirtyFromChannel = true
      return
    }
    cache?.close()
    cache = undefined
    cachePromise = undefined
  })

  function loadCache(): Promise<Database> {
    if (cache) return Promise.resolve(cache)
    return cachePromise ??= new Promise<Database>((resolve, reject) => {
      const tx = storage.transaction(STORE, 'readonly')
      const request = tx.objectStore(STORE).get(key)
      request.onsuccess = () => {
        try {
          cache = new SQL.Database(request.result)
          resolve(cache)
        } catch (error) {
          reject(error)
        }
      }
      request.onerror = () => reject(request.error ?? new Error('db_load_failed'))
      tx.onerror = () => reject(tx.error ?? new Error('db_load_failed'))
      tx.onabort = () => reject(tx.error ?? new Error('db_load_aborted'))
    }).catch((error) => {
      cachePromise = undefined
      throw error
    })
  }

  function applyIsolated(db: Database, operation: Operation<unknown>) {
    try {
      db.run('SAVEPOINT foeflow_op')
      operation(db)
      db.run('RELEASE SAVEPOINT foeflow_op')
    } catch (opErr) {
      try { db.run('ROLLBACK TO SAVEPOINT foeflow_op'); db.run('RELEASE SAVEPOINT foeflow_op'); } catch { /* ignore */ }
      console.error('[browserDb] isolated failed operation:', opErr)
    }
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
          for (const operation of batch) applyIsolated(db, operation)
          store.put(db.export(), key)
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
      request.onerror = () => {
        failure = request.error
      }
      tx.oncomplete = () => {
        try {
          for (const operation of pending) applyIsolated(db!, operation)
          const nextCache = db!
          cache?.close()
          cache = nextCache
          db = undefined
          cachePromise = Promise.resolve(nextCache)
          channel?.postMessage('committed')
          resolve()
        } catch (error) {
          db?.close()
          db = undefined
          failure = error
          reject(error)
        }
      }
      tx.onabort = () => {
        pending = [...batch, ...pending]
        db?.close()
        db = undefined
        scheduleFlush(250)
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
      if (dirtyFromChannel && !pending.length && syncingCount === 0) {
        dirtyFromChannel = false
        cache?.close()
        cache = undefined
        cachePromise = undefined
      }
    })
    return flushing
  }

  function scheduleFlush(delayMs = FLUSH_DELAY_MS) {
    if (flushing || syncingCount > 0) return
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = setTimeout(() => {
      flushTimer = undefined
      flush().catch(error => console.error('[browserDb] flush failed:', error))
    }, delayMs)
  }

  const flushOnHide = () => {
    if (syncingCount > 0) return
    flush().catch(error => console.error('[browserDb] flush failed:', error))
  }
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

  async function executeDurable(
    query: string,
    values?: unknown[],
    options?: { requireModified?: number; meta?: MutationMeta },
  ): Promise<{ rowsAffected: number }> {
    await flush()
    return new Promise<{ rowsAffected: number }>((resolve, reject) => {
      const tx = storage.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      let db: Database | undefined
      let rowsAffected = 0
      let failure: unknown
      const request = store.get(key)
      request.onsuccess = () => {
        try {
          db = new SQL.Database(request.result)
          db.run(query, values as SqlValue[] | undefined)
          rowsAffected = db.getRowsModified()
          if (options?.requireModified !== undefined && rowsAffected !== options.requireModified) {
            throw new Error('stale_persistence')
          }
          if (options?.meta) captureMutation(db, options.meta)
          store.put(db.export(), key)
        } catch (error) {
          failure = error
          try { tx.abort() } catch { /* ignore */ }
        }
      }
      request.onerror = () => { failure = request.error }
      tx.oncomplete = () => {
        try {
          for (const operation of pending) applyIsolated(db!, operation)
          const nextCache = db!
          cache?.close()
          cache = nextCache
          db = undefined
          cachePromise = Promise.resolve(nextCache)
          channel?.postMessage('committed')
          resolve({ rowsAffected })
        } catch (error) {
          db?.close()
          db = undefined
          reject(error)
        }
      }
      tx.onabort = () => {
        db?.close()
        db = undefined
        reject(failure ?? tx.error ?? new Error('浏览器未能保存工作区'))
      }
    })
  }

  async function runExclusiveSync<T>(task: () => Promise<T>): Promise<T> {
    while (activeSync) await activeSync
    let release!: () => void
    const current = new Promise<void>(resolve => { release = resolve })
    activeSync = current
    syncingCount++
    if (flushTimer) {
      clearTimeout(flushTimer)
      flushTimer = undefined
    }
    try {
      await flush()
      return await task()
    } finally {
      syncingCount--
      try {
        await flush()
      } catch (flushErr) {
        console.error('[browserDb] post-sync flush failed:', flushErr)
      }
      if (dirtyFromChannel && !pending.length && syncingCount === 0) {
        dirtyFromChannel = false
        cache?.close()
        cache = undefined
        cachePromise = undefined
      }
      if (activeSync === current) activeSync = undefined
      release()
    }
  }

  return {
    flush,
    sync: () => runExclusiveSync(async () => {
      const db = await loadCache();
      return syncWorkspace(db, operation => {
        operation(db);
        pending.push(operation as Operation<unknown>);
      });
    }),
    resolveConflict: (table: string, rowId: string, useLocal: boolean) => runExclusiveSync(async () => {
      const db = await loadCache();
      await resolveConflict(db, table, rowId, useLocal, operation => {
        operation(db);
        pending.push(operation as Operation<unknown>);
      });
    }),
    syncStatus: async () => syncStatus(await loadCache()),
    syncConflicts: async () => syncConflicts(await loadCache()),
    execute(query: string, values?: unknown[], meta?: MutationMeta) {
      return execute((db) => { db.run(query, values as SqlValue[] | undefined); if (meta) captureMutation(db, meta); return { rowsAffected: db.getRowsModified() } })
    },
    executeDurable,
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
  if (hasTable(from, 'settings')) from.run("DELETE FROM settings WHERE key IN ('apiKey', 'imapAuthCode')");
  const tables = from.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0]?.values ?? [];
  for (const [name] of tables) {
    const table = String(name);
    if (['settings', 'imap_emails', 'golden_candidates', 'sync_meta', 'sync_outbox', 'sync_row_revs', 'sync_conflicts'].includes(table)) continue;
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
        let existing: Record<string, SqlValue> | undefined;
        if (primaryKey) {
          const stmt = to.prepare(`SELECT ${columns.map(column => `"${column}"`).join(',')} FROM "${table}" WHERE ${primaryKey} = ?`);
          try {
            stmt.bind([row[primaryKey]]);
            if (stmt.step()) existing = stmt.getAsObject() as Record<string, SqlValue>;
          } finally {
            stmt.free();
          }
        }
        if (existing) {
          if (columns.every(col => existing![col] === row[col])) continue;
          if (primaryKey) {
            const newId = copyId(row);
            row[primaryKey] = newId;
            if (table === 'generated_drafts' && row.mode === 'generator-session' && typeof row.params_json === 'string') {
              try {
                const parsed = JSON.parse(row.params_json) as Record<string, unknown>;
                if (parsed.editorialSession && typeof parsed.editorialSession === 'object') {
                  (parsed.editorialSession as Record<string, unknown>).sessionId = newId;
                  row.params_json = JSON.stringify(parsed);
                }
              } catch { /* ignore malformed params_json */ }
            }
          }
        }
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
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = storage.transaction(STORE, 'readwrite');
          const store = tx.objectStore(STORE);
          const snapshot = store.get(key);
          let failure: unknown;
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(failure ?? tx.error);
          tx.onabort = () => reject(failure ?? tx.error ?? new Error('scrub_aborted'));
          snapshot.onsuccess = () => {
            let db: Database | undefined;
            try {
              if (!snapshot.result) return;
              db = new SQL.Database(snapshot.result);
              if (hasTable(db, 'settings')) {
                db.run("DELETE FROM settings WHERE key IN ('apiKey', 'imapAuthCode')");
                if (db.getRowsModified() > 0) {
                  store.put(db.export(), key);
                }
              }
            } catch (error) {
              failure = error;
              try { tx.abort(); } catch { /* ignore */ }
            } finally {
              db?.close();
            }
          };
          snapshot.onerror = () => { failure = snapshot.error; };
        });
      } catch (error) {
        console.warn('[browserDb] skipped scrubbing snapshot:', key, error);
      }
    }
  } finally {
    storage.close();
  }
}

export async function listImportableWorkspaces(_currentWorkspace: string): Promise<{ key: string; label: string }[]> {
  return (await hasLegacyWorkspace())
    ? [{ key: LEGACY_KEY, label: '未登录旧快照' }]
    : [];
}

export async function importLegacyWorkspace(workspace: string, sourceKey = LEGACY_KEY): Promise<void> {
  if (sourceKey !== LEGACY_KEY) throw new Error('仅支持导入未登录旧快照。');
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
          if (!snapshot.result || owner.result) throw new Error('此浏览器没有可导入的旧版工作区。')
          to = new SQL.Database(current.result)
          from = new SQL.Database(snapshot.result)
          mergeWorkspaceDatabases(to, from)
          store.put(to.export(), key)
          store.put(workspace, LEGACY_OWNER)
        } catch (error) {
          failure = error
          tx.abort()
        } finally {
          to?.close()
          from?.close()
        }
      }
    })
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(`foeflow-db:${workspace}`)
      channel.postMessage('committed')
      channel.close()
    }
  } finally {
    storage.close()
  }
}
