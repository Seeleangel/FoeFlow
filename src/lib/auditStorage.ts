import { getDb } from '@/hooks/useDb';
import { migrateAuditFeedback, withAuditIssueIds } from './auditFeedback';
import type { AuditRecord } from '@/types';

export interface AuditRecordRow {
  id: string;
  input_type: string;
  input_content: string;
  result_json: string;
  usage_json?: string | null;
  latency_ms?: number | null;
  model_name?: string | null;
  feedback_json?: string | null;
  session_id?: string | null;
  input_hash?: string | null;
  prompt_hash?: string | null;
  created_at: number;
}

function mapRowToRecord(row: AuditRecordRow): AuditRecord {
  let resultJson: AuditRecord['resultJson'] = { issues: [] };
  try {
    const parsed = JSON.parse(row.result_json || '{"issues":[]}');
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.issues)) {
      resultJson = parsed;
    }
  } catch {
    // ignore parse error, use default
  }
  resultJson = { ...resultJson, issues: withAuditIssueIds(resultJson.issues) };
  let usage: AuditRecord['usage'] = null;
  try {
    usage = row.usage_json ? JSON.parse(row.usage_json) : null;
  } catch {
    // ignore invalid legacy metadata
  }
  let feedback: AuditRecord['feedback'] = {};
  try {
    feedback = migrateAuditFeedback(row.feedback_json ? JSON.parse(row.feedback_json) : {}, resultJson.issues);
  } catch {
    // ignore invalid legacy feedback
  }
  return {
    id: row.id,
    inputType: row.input_type as AuditRecord['inputType'],
    inputContent: row.input_content,
    resultJson,
    usage,
    latencyMs: row.latency_ms ?? null,
    modelName: row.model_name ?? null,
    feedback,
    sessionId: row.session_id ?? null,
    inputHash: row.input_hash ?? null,
    promptHash: row.prompt_hash ?? null,
    createdAt: row.created_at,
  };
}

export async function getAllAuditRecords(): Promise<AuditRecord[]> {
  const db = await getDb();
  const rows = await db.select<AuditRecordRow[]>(
    'SELECT * FROM audit_records ORDER BY created_at DESC'
  );
  return rows.map(mapRowToRecord);
}

export async function saveAuditRecord(record: AuditRecord): Promise<void> {
  const db = await getDb();
  await db.execute(
    `INSERT INTO audit_records (
      id, input_type, input_content, result_json, usage_json, latency_ms, model_name, feedback_json, session_id, input_hash, prompt_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      record.id,
      record.inputType,
      record.inputContent,
      JSON.stringify(record.resultJson),
      record.usage ? JSON.stringify(record.usage) : null,
      record.latencyMs,
      record.modelName,
      JSON.stringify(record.feedback),
      record.sessionId,
      record.inputHash,
      record.promptHash,
      record.createdAt,
    ],
    { table: 'audit_records', ids: [record.id], deleted: false },
  );
  await db.flush?.();
}

export async function updateAuditFeedback(id: string, feedback: AuditRecord['feedback']): Promise<void> {
  const db = await getDb();
  await db.execute('UPDATE audit_records SET feedback_json = ? WHERE id = ?', [JSON.stringify(feedback), id], { table: 'audit_records', ids: [id], deleted: false });
  await db.flush?.();
}

export async function deleteAuditRecord(id: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM audit_records WHERE id = ?', [id], { table: 'audit_records', ids: [id], deleted: true });
}

// ── 审核输入草稿（切换页面后恢复） ──

export interface AuditDraft {
  inputMode: 'text' | 'xiemi' | 'screenshot';
  textContent: string;
  xiemiUrl: string;
}

const DRAFT_KEY = 'audit_draft';

export async function loadAuditDraft(): Promise<AuditDraft | null> {
  const db = await getDb();
  const rows = await db.select<{ value: string }[]>(
    'SELECT value FROM settings WHERE key = ?',
    [DRAFT_KEY]
  );
  if (rows.length === 0) return null;
  try {
    return JSON.parse(rows[0].value) as AuditDraft;
  } catch {
    return null;
  }
}

export async function saveAuditDraft(draft: AuditDraft): Promise<void> {
  const db = await getDb();
  await db.execute(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
    [DRAFT_KEY, JSON.stringify(draft)]
  );
}
