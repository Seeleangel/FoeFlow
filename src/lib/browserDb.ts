import initSqlJs, { type Database, type SqlValue } from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'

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
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(`foeflow-db:${workspace}`)
  channel?.addEventListener('message', () => {
    if (pending.length || flushing) return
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
          for (const operation of batch) operation(db)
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
    })().finally(() => { flushing = undefined })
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
    execute(query: string, values?: unknown[]) {
      return execute((db) => { db.run(query, values as SqlValue[] | undefined); return { rowsAffected: db.getRowsModified() } })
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

export async function importLegacyWorkspace(workspace: string): Promise<void> {
  const [SQL, storage] = await Promise.all([sqlite(), openStorage()])
  const key = `sqlite:${workspace}`
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = storage.transaction(STORE, 'readwrite')
      const store = tx.objectStore(STORE)
      const snapshot = store.get(LEGACY_KEY)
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
          const tables = to.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0]?.values ?? []
          const hasContent = tables.some(([name]) => {
            const safeName = String(name).replace(/"/g, '""')
            const filter = name === 'style_templates' ? " WHERE source_type <> 'built-in'" : ''
            return to!.exec(`SELECT 1 FROM "${safeName}"${filter} LIMIT 1`).length > 0
          })
          if (hasContent) throw new Error('请先在空工作区导入旧版资料；现有资料未被覆盖。')
          from = new SQL.Database(snapshot.result)
          if (from.exec("SELECT name FROM sqlite_master WHERE name='settings'").length) {
            from.run("DELETE FROM settings WHERE key='apiKey' OR key LIKE 'imap%'")
          }
          store.put(from.export(), key)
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
  } finally {
    storage.close()
  }
}
