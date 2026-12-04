import type { Database, SqlValue } from 'sql.js';
import { currentWebWorkspace } from './webWorkspace';

const IDS: Record<string, string> = {
  user_articles: 'id', generated_drafts: 'id', audit_records: 'id', style_templates: 'id',
  golden_candidates: 'audit_id', analytics_events: 'event_id', agent_runs: 'run_id', settings: 'key',
};
const SETTING_KEYS = new Set(['modelName', 'brandColor', 'enabledAuditRules', 'hasSeenWelcome', 'pricingJson', 'agentRuntime', 'fastModelName', 'layoutModelName', 'editorialProfileMd']);
const FORBIDDEN_SYNC_FIELDS = new Set(['apiKey', 'imapAuthCode', 'audit_draft', 'generator-session', 'imap_emails', 'account_id', 'accountId', 'workspace_id', 'workspaceId', 'authCode', 'password_hash', 'sealed_config']);
const withoutForbiddenSyncFields = (data: Record<string, unknown>) => Object.fromEntries(Object.entries(data).filter(([key]) => !FORBIDDEN_SYNC_FIELDS.has(key)));

function one(db: Database, query: string, values: SqlValue[]): Record<string, SqlValue> | undefined {
  const statement = db.prepare(query, values);
  try { return statement.step() ? statement.getAsObject() : undefined; }
  finally { statement.free(); }
}

export interface MutationMeta { table: string; ids: string[]; deleted?: boolean }

export function captureMutation(db: Database, meta: MutationMeta): void {
  const idKey = IDS[meta.table];
  if (!idKey) return;
  for (const rowId of meta.ids) {
    if (meta.table === 'settings' && !SETTING_KEYS.has(rowId) && !rowId.startsWith('prompt.')) continue;
    const revRow = one(db, 'SELECT rev FROM sync_row_revs WHERE table_name=? AND row_id=?', [meta.table, rowId]) as unknown as { rev: number } | undefined;
    const data = one(db, `SELECT * FROM "${meta.table}" WHERE ${idKey} = ?`, [rowId]);
    if (meta.table === 'style_templates' && data?.source_type === 'built-in') continue;
    if (meta.table === 'generated_drafts' && data?.mode === 'generator-session') continue;
    const syncData = withoutForbiddenSyncFields(data ?? { [idKey]: rowId });
    db.run('INSERT INTO sync_outbox (mutation_id,table_name,row_id,base_rev,data_json,deleted) VALUES (?,?,?,?,?,?)', [
      crypto.randomUUID(), meta.table, rowId, revRow?.rev ?? 0, JSON.stringify(syncData), meta.deleted ? 1 : 0,
    ]);
  }
}

interface Change { table: string; id: string; baseRev: number; data: Record<string, unknown>; deleted: boolean; force?: boolean }
interface SyncResponse { batchId: string; changes: { table: string; id: string; rev: number; data: Record<string, unknown>; deleted: boolean }[]; conflicts: { table: string; id: string; cloud: Record<string, unknown>; baseRev: number; deleted?: boolean }[]; copies: { table: string; from: string; id: string; data: Record<string, unknown>; deleted: boolean }[]; cursor: number }

function batchId(mutationIds: string[]): string {
  const source = mutationIds.sort().join('|');
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++) hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  return 'batch-' + (hash >>> 0).toString(16).padStart(8, '0');
}

async function request(path: string, body?: unknown): Promise<Response> {
  const workspace = currentWebWorkspace();
  return fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(workspace ? { 'X-FoeFlow-Workspace': workspace } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin',
  });
}

type Writer = (operation: (db: Database) => void) => void;

export async function syncWorkspace(db: Database, writer: Writer = operation => operation(db)): Promise<{ deviceId: string; rowCount: number; conflictCount: number }> {
  const meta = one(db, 'SELECT cursor,device_id FROM sync_meta LIMIT 1', []) as unknown as { cursor: number; device_id: string | null } | undefined;
  const deviceId = meta?.device_id ?? crypto.randomUUID();
  if (!meta?.device_id) {
    writer(target => target.run('DELETE FROM sync_meta'));
    writer(target => target.run('INSERT INTO sync_meta (cursor,device_id,last_synced_at) VALUES (?,?,?)', [meta?.cursor ?? 0, deviceId, null]));
  }
  const pending = db.prepare('SELECT * FROM sync_outbox ORDER BY rowid ASC');
  const latest = new Map<string, { mutation_id: string; table_name: string; row_id: string; base_rev: number; data_json: string; deleted: number }>();
  const mutationIdsByRow = new Map<string, string[]>();
  while (pending.step()) {
    const row = pending.getAsObject() as unknown as { mutation_id: string; table_name: string; row_id: string; base_rev: number; data_json: string; deleted: number };
    const key = `${row.table_name}:${row.row_id}`;
    latest.set(key, row);
    const ids = mutationIdsByRow.get(key) ?? [];
    ids.push(row.mutation_id);
    mutationIdsByRow.set(key, ids);
  }
  pending.free();
  const rows = [...latest.values()];
  const acknowledged = new Map<string, Set<string>>();
  let rowCount = 0;
  let conflictCount = 0;
  for (let offset = 0; offset < rows.length; ) {
    const batchRows: typeof rows = [];
    let batchBytes = 0;
    while (offset < rows.length && batchRows.length < 500) {
      const candidate = rows[offset];
      const size = candidate.data_json.length + 128;
      if (batchRows.length > 0 && batchBytes + size > 4 * 1024 * 1024) break;
      batchRows.push(candidate);
      batchBytes += size;
      offset++;
    }
    const mutationIds = batchRows.flatMap(row => mutationIdsByRow.get(`${row.table_name}:${row.row_id}`) ?? []);
    const changes: Change[] = batchRows.map(row => ({ table: row.table_name, id: row.row_id, baseRev: row.base_rev, data: withoutForbiddenSyncFields(JSON.parse(row.data_json)), deleted: !!row.deleted }));
    const response = await request('/foeflow/sync/push', { batchId: batchId(mutationIds), deviceId, changes });
    if (!response.ok) throw new Error('sync_push_failed');
    const result = await response.json() as SyncResponse;
    rowCount += batchRows.length;
    conflictCount += result.conflicts.length + result.copies.length;
    for (const conflict of result.conflicts) {
      const storedCloud = conflict.deleted ? { ...conflict.cloud, __deleted: true } : conflict.cloud;
      writer(target => target.run('INSERT OR REPLACE INTO sync_conflicts (table_name,row_id,cloud_rev,cloud_json) VALUES (?,?,?,?)', [conflict.table, conflict.id, conflict.baseRev, JSON.stringify(storedCloud)]));
    }
    const confirmed = new Set([...result.changes.map(change => `${change.table}:${change.id}`), ...result.copies.map(copy => `${copy.table}:${copy.from}`)]);
    for (const key of confirmed) {
      const ids = mutationIdsByRow.get(key) ?? [];
      const acknowledgedIds = acknowledged.get(key) ?? new Set<string>();
      for (const mutationId of ids) {
        acknowledgedIds.add(mutationId);
        writer(target => target.run('DELETE FROM sync_outbox WHERE mutation_id=?', [mutationId]));
      }
      acknowledged.set(key, acknowledgedIds);
    }
    for (const change of result.changes) applyMirror(db, change.table, change.id, change.rev, change.data, change.deleted, writer, acknowledged.get(`${change.table}:${change.id}`));
  }
  let cursor = meta?.cursor ?? 0;
  for (;;) {
    const response = await request(`/foeflow/sync/pull?cursor=${cursor}&limit=500`);
    if (!response.ok) throw new Error('sync_pull_failed');
    const page = await response.json() as unknown as { changes: { table: string; id: string; rev: number; cursor: number; data: Record<string, unknown>; deleted: boolean }[]; cursor: number; hasMore: boolean };
    for (const change of page.changes) {
      applyMirror(db, change.table, change.id, change.rev, change.data, change.deleted, writer, acknowledged.get(`${change.table}:${change.id}`));
      cursor = Math.max(cursor, change.cursor);
    }
    if (!page.hasMore) break;
  }
  writer(target => target.run('DELETE FROM sync_meta'));
  writer(target => target.run('INSERT INTO sync_meta (cursor,device_id,last_synced_at) VALUES (?,?,?)', [cursor, deviceId, Date.now()]));
  return { deviceId, rowCount, conflictCount };
}

function applyMirror(db: Database, table: string, rowId: string, rev: number, data: Record<string, unknown>, deleted: boolean, write: Writer, acknowledgedIds?: Set<string>, force = false): void {
  const idKey = IDS[table];
  if (!idKey) return;
  const validCols: Set<string> = deleted
    ? new Set()
    : new Set((db.exec(`PRAGMA table_info("${table}")`)[0]?.values ?? []).map(row => String(row[1])));
  write(target => {
    let pending = false;
    if (!force) {
      const statement = target.prepare('SELECT mutation_id FROM sync_outbox WHERE table_name=? AND row_id=?', [table, rowId]);
      try {
        while (statement.step()) {
          if (!acknowledgedIds?.has(String(statement.getAsObject().mutation_id))) { pending = true; break; }
        }
      } finally { statement.free(); }
    }
    if (pending) return;
    if (deleted) {
      target.run(`DELETE FROM "${table}" WHERE ${idKey} = ?`, [rowId]);
    } else {
      const targetCols = new Set(
        (target.exec(`PRAGMA table_info("${table}")`)[0]?.values ?? []).map(row => String(row[1]))
      );
      const columns = Object.keys(data).filter(col => targetCols.has(col) || validCols.has(col));
      if (!columns.includes(idKey)) return;
      const sql = `INSERT OR REPLACE INTO "${table}" (${columns.map(column => `"${column}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`;
      target.run(sql, columns.map(column => data[column] as SqlValue));
    }
    target.run('INSERT OR REPLACE INTO sync_row_revs (table_name,row_id,rev,deleted) VALUES (?,?,?,?)', [table, rowId, rev, deleted ? 1 : 0]);
  });
}

export async function resolveConflict(db: Database, table: string, rowId: string, useLocal: boolean, writer: Writer = operation => operation(db)): Promise<void> {
  const conflict = one(db, 'SELECT cloud_rev,cloud_json FROM sync_conflicts WHERE table_name=? AND row_id=?', [table, rowId]) as unknown as { cloud_rev: number; cloud_json: string } | undefined;
  if (!conflict) return;
  if (useLocal) {
    const outboxStmt = db.prepare('SELECT mutation_id,base_rev,data_json,deleted FROM sync_outbox WHERE table_name=? AND row_id=? ORDER BY rowid ASC', [table, rowId]);
    const acknowledgedIds = new Set<string>();
    let localRow: { mutation_id: string; base_rev: number; data_json: string; deleted: number } | undefined;
    try {
      while (outboxStmt.step()) {
        const row = outboxStmt.getAsObject() as unknown as { mutation_id: string; base_rev: number; data_json: string; deleted: number };
        acknowledgedIds.add(String(row.mutation_id));
        localRow = row;
      }
    } finally {
      outboxStmt.free();
    }
    if (!localRow) throw new Error('conflict_missing');
    const localDataJson = String(localRow.data_json ?? '{}');
    const localDeleted = Boolean(localRow.deleted);
    const metaRow = one(db, 'SELECT device_id FROM sync_meta LIMIT 1', []);
    const deviceId = typeof metaRow?.device_id === 'string' && metaRow.device_id ? metaRow.device_id : crypto.randomUUID();
    const response = await request('/foeflow/sync/push', { batchId: batchId([table, rowId, String(conflict.cloud_rev), localDataJson]), deviceId, changes: [{ table, id: rowId, baseRev: conflict.cloud_rev, data: withoutForbiddenSyncFields(JSON.parse(localDataJson)), deleted: localDeleted, force: true }] });
    if (!response.ok) throw new Error('sync_resolve_failed');
    const result = await response.json() as SyncResponse;
    for (const mutationId of acknowledgedIds) {
      writer(target => target.run('DELETE FROM sync_outbox WHERE mutation_id=?', [mutationId]));
    }
    for (const change of result.changes) applyMirror(db, change.table, change.id, change.rev, change.data, change.deleted, writer, acknowledgedIds, false);
  } else {
    const rawCloud = JSON.parse(conflict.cloud_json) as Record<string, unknown>;
    const isDeleted = !!rawCloud.__deleted;
    const cloud = Object.fromEntries(Object.entries(rawCloud).filter(([key]) => key !== '__deleted'));
    writer(target => target.run('DELETE FROM sync_outbox WHERE table_name=? AND row_id=?', [table, rowId]));
    applyMirror(db, table, rowId, conflict.cloud_rev, cloud, isDeleted, writer, undefined, true);
  }
  writer(target => target.run('DELETE FROM sync_conflicts WHERE table_name=? AND row_id=?', [table, rowId]));
}

export async function syncConflicts(db: Database) {
  const statement = db.prepare('SELECT table_name,row_id FROM sync_conflicts');
  const rows: { table_name: string; row_id: string }[] = [];
  while (statement.step()) rows.push(statement.getAsObject() as unknown as { table_name: string; row_id: string });
  statement.free();
  return rows.map(row => ({ table: row.table_name, id: row.row_id }));
}

export async function syncStatus(db: Database) {
  const pending = one(db, 'SELECT COUNT(*) AS count FROM sync_outbox', []) as unknown as { count: number };
  const conflicts = one(db, 'SELECT COUNT(*) AS count FROM sync_conflicts', []) as unknown as { count: number };
  const meta = one(db, 'SELECT last_synced_at,device_id FROM sync_meta LIMIT 1', []) as unknown as { last_synced_at: number | null; device_id: string | null } | undefined;
  return { pending: pending.count, conflicts: conflicts.count, lastSyncedAt: meta?.last_synced_at ?? null, deviceId: meta?.device_id ?? null };
}
