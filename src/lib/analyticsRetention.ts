import { getDb } from '@/hooks/useDb';

export const RETENTION = {
  eventDays: 180,
  eventLimit: 10000,
  runDays: 365,
  runLimit: 2000,
  auditLimit: 1000,
} as const;

export async function enforceRetention(now = Date.now()): Promise<void> {
  const db = await getDb();
  console.warn('[analytics] 保留策略清理前请先导出本地数据。');
  await db.execute('DELETE FROM analytics_events WHERE occurred_at < ?', [now - RETENTION.eventDays * 86400000]);
  await db.execute(`DELETE FROM analytics_events WHERE event_id IN (
    SELECT event_id FROM analytics_events ORDER BY occurred_at DESC LIMIT -1 OFFSET ?
  )`, [RETENTION.eventLimit]);
  await db.execute('DELETE FROM agent_runs WHERE started_at < ?', [now - RETENTION.runDays * 86400000]);
  await db.execute(`DELETE FROM agent_runs WHERE run_id IN (
    SELECT run_id FROM agent_runs ORDER BY started_at DESC LIMIT -1 OFFSET ?
  )`, [RETENTION.runLimit]);
}

export async function retainAuditRecords(limit = RETENTION.auditLimit): Promise<void> {
  const db = await getDb();
  await db.execute(`DELETE FROM audit_records WHERE id IN (
    SELECT id FROM audit_records ORDER BY created_at DESC LIMIT -1 OFFSET ?
  )`, [limit]);
  await db.execute('DELETE FROM golden_candidates WHERE audit_id NOT IN (SELECT id FROM audit_records)');
}

export async function deleteBusinessSession(sessionId: string): Promise<void> {
  const db = await getDb();
  await db.execute('DELETE FROM analytics_events WHERE session_id = ?', [sessionId]);
  await db.execute('DELETE FROM agent_runs WHERE session_id = ?', [sessionId]);
  await db.execute('DELETE FROM golden_candidates WHERE session_id = ? OR audit_id IN (SELECT id FROM audit_records WHERE session_id = ?)', [sessionId, sessionId]);
  await db.execute('DELETE FROM audit_records WHERE session_id = ?', [sessionId]);
}

export async function setGoldenCandidate(auditId: string, included: boolean): Promise<void> {
  const db = await getDb();
  if (included) await db.execute('INSERT OR REPLACE INTO golden_candidates (audit_id, session_id, added_at) SELECT id, session_id, ? FROM audit_records WHERE id = ?', [Date.now(), auditId]);
  else await db.execute('DELETE FROM golden_candidates WHERE audit_id = ?', [auditId]);
}

export async function getGoldenCandidateIds(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.select<{ audit_id: string }[]>('SELECT audit_id FROM golden_candidates');
  return rows.map(row => row.audit_id);
}
