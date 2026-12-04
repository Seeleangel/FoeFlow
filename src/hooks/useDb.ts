import { seedBuiltinTemplates } from '@/lib/seedTemplates';
import { currentWebWorkspace } from '@/lib/webWorkspace';

interface WorkspaceDb {
  select<T>(query: string, bindValues?: unknown[]): Promise<T>;
  execute(query: string, bindValues?: unknown[], meta?: { table: string; ids: string[]; deleted?: boolean }): Promise<unknown>;
  executeDurable?(query: string, bindValues?: unknown[], options?: { requireModified?: number; meta?: { table: string; ids: string[]; deleted?: boolean } }): Promise<{ rowsAffected: number }>;
  flush?(): Promise<void>;
  sync?(): Promise<{ deviceId: string; rowCount: number; conflictCount: number }>;
  resolveConflict?(table: string, rowId: string, useLocal: boolean): Promise<void>;
  syncStatus?(): Promise<{ pending: number; conflicts: number; lastSyncedAt: number | null; deviceId: string | null }>;
  syncConflicts?(): Promise<{ table: string; id: string }[]>;
}

let dbInstance: Promise<WorkspaceDb> | undefined;

export function getDb(): Promise<WorkspaceDb> {
  const workspace = currentWebWorkspace();
  if (!workspace) return Promise.reject(new Error('请先登录工作区'));
  return dbInstance ??= import('@/lib/browserDb').then(({ openBrowserDb }) => openBrowserDb(workspace))
    .catch((error) => {
      dbInstance = undefined;
      throw error;
    });
}

export async function initDb(): Promise<void> {
  try {
    console.log('[DB] Starting initialization...');
    const db = await getDb();
    console.log('[DB] Running migrations...');
    const migrations = [
      `CREATE TABLE IF NOT EXISTS style_templates (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        source_type TEXT NOT NULL,
        structure_json TEXT,
        form_schema TEXT,
        co_creation_prompt TEXT,
        sample_snippets TEXT,
        created_at INTEGER,
        updated_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS user_articles (
        id TEXT PRIMARY KEY,
        title TEXT,
        source_url TEXT,
        content TEXT,
        template_id TEXT,
        tags TEXT,
        created_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS audit_records (
        id TEXT PRIMARY KEY,
        input_type TEXT NOT NULL,
        input_content TEXT,
        result_json TEXT,
        usage_json TEXT,
        latency_ms INTEGER,
        model_name TEXT,
        feedback_json TEXT,
        session_id TEXT,
        input_hash TEXT,
        prompt_hash TEXT,
        created_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS analytics_events (
        event_id TEXT PRIMARY KEY,
        name TEXT,
        occurred_at INTEGER,
        workspace_id TEXT,
        app_session_id TEXT,
        session_id TEXT,
        run_id TEXT,
        audit_id TEXT,
        draft_id TEXT,
        schema_version INTEGER,
        properties_json TEXT
      )`,
      `CREATE INDEX IF NOT EXISTS idx_analytics_events_name_time ON analytics_events (name, occurred_at)`,
      `CREATE INDEX IF NOT EXISTS idx_analytics_events_session_time ON analytics_events (session_id, occurred_at)`,
      `CREATE TABLE IF NOT EXISTS agent_runs (
        run_id TEXT PRIMARY KEY,
        session_id TEXT,
        started_at INTEGER,
        ended_at INTEGER,
        outcome TEXT,
        trigger TEXT,
        stop_code TEXT,
        input_hash TEXT,
        candidate_hash TEXT,
        prompt_hashes_json TEXT,
        models_json TEXT,
        contract_version TEXT,
        app_version TEXT,
        total_tokens INTEGER,
        latency_ms INTEGER,
        write_count INTEGER,
        gate_block_count INTEGER,
        rework_round INTEGER,
        report_json TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS golden_candidates (
        audit_id TEXT PRIMARY KEY,
        session_id TEXT,
        added_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS sync_outbox (
        mutation_id TEXT PRIMARY KEY,
        table_name TEXT NOT NULL,
        row_id TEXT NOT NULL,
        base_rev INTEGER NOT NULL,
        data_json TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE TABLE IF NOT EXISTS sync_meta (
        cursor INTEGER NOT NULL DEFAULT 0,
        device_id TEXT NOT NULL,
        last_synced_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS sync_row_revs (
        table_name TEXT NOT NULL,
        row_id TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 0,
        deleted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY(table_name,row_id)
      )`,
      `CREATE TABLE IF NOT EXISTS sync_conflicts (
        table_name TEXT NOT NULL,
        row_id TEXT NOT NULL,
        cloud_rev INTEGER NOT NULL,
        cloud_json TEXT NOT NULL,
        PRIMARY KEY(table_name,row_id)
      )`,
      `CREATE TABLE IF NOT EXISTS generated_drafts (
        id TEXT PRIMARY KEY,
        template_id TEXT,
        mode TEXT NOT NULL,
        params_json TEXT,
        content_html TEXT,
        content_text TEXT,
        created_at INTEGER
      )`,
      `CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      )`,
      `CREATE TABLE IF NOT EXISTS imap_emails (
        id TEXT PRIMARY KEY,
        uid INTEGER NOT NULL,
        subject TEXT,
        sender TEXT,
        date TEXT,
        is_read INTEGER DEFAULT 0,
        created_at INTEGER
      )`,
    ];
    for (const migration of migrations) {
      await db.execute(migration);
    }
    const auditColumns = await db.select<{ name: string }[]>('PRAGMA table_info(audit_records)');
    const auditColumnNames = new Set(auditColumns.map((column) => column.name));
    if (!auditColumnNames.has('usage_json')) await db.execute('ALTER TABLE audit_records ADD COLUMN usage_json TEXT');
    if (!auditColumnNames.has('latency_ms')) await db.execute('ALTER TABLE audit_records ADD COLUMN latency_ms INTEGER');
    if (!auditColumnNames.has('model_name')) await db.execute('ALTER TABLE audit_records ADD COLUMN model_name TEXT');
    if (!auditColumnNames.has('feedback_json')) await db.execute('ALTER TABLE audit_records ADD COLUMN feedback_json TEXT');
    if (!auditColumnNames.has('session_id')) await db.execute('ALTER TABLE audit_records ADD COLUMN session_id TEXT');
    if (!auditColumnNames.has('input_hash')) await db.execute('ALTER TABLE audit_records ADD COLUMN input_hash TEXT');
    if (!auditColumnNames.has('prompt_hash')) await db.execute('ALTER TABLE audit_records ADD COLUMN prompt_hash TEXT');
    const goldenColumns = await db.select<{ name: string }[]>('PRAGMA table_info(golden_candidates)');
    if (!goldenColumns.some(column => column.name === 'session_id')) await db.execute('ALTER TABLE golden_candidates ADD COLUMN session_id TEXT');
    const conflictColumns = await db.select<{ name: string }[]>('PRAGMA table_info(sync_conflicts)');
    if (!conflictColumns.some(column => column.name === 'cloud_rev')) await db.execute('ALTER TABLE sync_conflicts ADD COLUMN cloud_rev INTEGER DEFAULT 0');
    console.log('[DB] Migrations complete, seeding templates...');
    await seedBuiltinTemplates();
    console.log('[DB] Initialization complete!');
  } catch (error) {
    console.error('[DB] Initialization failed:', error);
    throw error;
  }
}
