import { getAgentRuns, getAnalyticsEvents, type AgentRunRow, type AnalyticsEventRow } from './analytics';
import { getAllAuditRecords } from './auditStorage';
import type { AuditRecord } from '@/types';
import { computeQuality, computeCost, computeOnlineStability, comparePromptVariants, type Pricing } from './analyticsQuality';
import { loadSettings } from './settingsStorage';
import { getDb } from '@/hooks/useDb';

const DELIVERY_EVENTS = new Set(['draft_saved', 'html_copied', 'word_exported']);

export interface AnalyticsMetrics {
  northStarWeeklyDeliveries: number;
  auditFunnel: { submitted: number; completed: number; feedback: number };
  writingFunnel: { submitted: number; ready: number; confirmed: number; delivered: number };
  dropoffs: { code: string; count: number }[];
  quality: ReturnType<typeof computeQuality>;
  cost: ReturnType<typeof computeCost>;
  stability: ReturnType<typeof computeOnlineStability>;
  promptComparisons: ReturnType<typeof comparePromptVariants>;
  sync: {
    successRate: number | null;
    conflictRate: number | null;
    networkFailures: number;
    serviceFailures: number;
    pending: number;
    failureReasons: { code: string; count: number }[];
    devices: { deviceId: string; lastActiveAt: number; runs: number; successes: number; failures: number; rowCount: number; conflictCount: number }[];
  };
}

function computeSyncMetrics(events: AnalyticsEventRow[], pending: number, now: number): AnalyticsMetrics['sync'] {
  const weekStart = now - 7 * 24 * 60 * 60 * 1000;
  const recent = events.filter(event => event.occurred_at >= weekStart && event.occurred_at <= now);
  const completed = recent.filter(event => event.name === 'sync_completed');
  const failed = recent.filter(event => event.name === 'sync_failed');
  const serviceFailed = failed.filter(event => JSON.parse(event.properties_json).errorCode !== 'network_error');
  const failureCounts = new Map<string, number>();
  const devices = new Map<string, AnalyticsMetrics['sync']['devices'][number]>();
  for (const event of [...completed, ...failed]) {
    const properties = JSON.parse(event.properties_json);
    const deviceId = String(properties.deviceId ?? 'unknown');
    const device = devices.get(deviceId) ?? { deviceId, lastActiveAt: 0, runs: 0, successes: 0, failures: 0, rowCount: 0, conflictCount: 0 };
    device.lastActiveAt = Math.max(device.lastActiveAt, event.occurred_at);
    device.runs++;
    if (event.name === 'sync_completed') {
      device.successes++;
      device.rowCount += Number(properties.rowCount) || 0;
      device.conflictCount += Number(properties.conflictCount) || 0;
    } else {
      device.failures++;
      const code = String(properties.errorCode ?? 'sync_failed');
      failureCounts.set(code, (failureCounts.get(code) ?? 0) + 1);
    }
    devices.set(deviceId, device);
  }
  const rowCount = completed.reduce((sum, event) => sum + (Number(JSON.parse(event.properties_json).rowCount) || 0), 0);
  const conflictCount = completed.reduce((sum, event) => sum + (Number(JSON.parse(event.properties_json).conflictCount) || 0), 0);
  return {
    successRate: completed.length + serviceFailed.length ? completed.length / (completed.length + serviceFailed.length) : null,
    conflictRate: rowCount ? conflictCount / rowCount : null,
    networkFailures: failed.length - serviceFailed.length,
    serviceFailures: serviceFailed.length,
    pending,
    failureReasons: [...failureCounts.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
    devices: [...devices.values()].sort((a, b) => b.lastActiveAt - a.lastActiveAt),
  };
}

export function computeAnalyticsMetrics(
  events: AnalyticsEventRow[],
  runs: AgentRunRow[],
  audits: AuditRecord[],
  now = Date.now(),
  pricing?: Pricing,
  syncPending = 0,
): AnalyticsMetrics {
  const sessions = (name: string, flow?: string) => new Set(events.filter(event => event.name === name && (!flow || JSON.parse(event.properties_json).flow === flow)).map(event => event.session_id).filter((id): id is string => !!id));
  const auditSubmitted = sessions('content_submitted', 'audit');
  const writeSubmitted = sessions('content_submitted', 'write');
  const confirmed = sessions('editor_confirmed');
  const delivered = new Set(events.filter(event => DELIVERY_EVENTS.has(event.name)).map(event => event.session_id).filter((id): id is string => !!id));
  const auditCompleted = new Set(audits.filter(audit => audit.sessionId && auditSubmitted.has(audit.sessionId)).map(audit => audit.sessionId!));
  const auditFeedback = new Set(audits.filter(audit => audit.sessionId && auditSubmitted.has(audit.sessionId) && Object.keys(audit.feedback).length > 0).map(audit => audit.sessionId!));
  const ready = new Set(runs.filter(run => run.outcome === 'ready' && writeSubmitted.has(run.session_id)).map(run => run.session_id));
  const writingConfirmed = new Set([...confirmed].filter(id => writeSubmitted.has(id)));
  const writingDelivered = new Set([...delivered].filter(id => writeSubmitted.has(id)));
  const weekStart = now - 7 * 24 * 60 * 60 * 1000;
  const northStar = new Set(events.filter(event => {
    if (event.name !== 'editor_confirmed' || !event.session_id || event.occurred_at < weekStart || event.occurred_at > now || !delivered.has(event.session_id)) return false;
    return events.some(delivery => delivery.session_id === event.session_id && DELIVERY_EVENTS.has(delivery.name) && delivery.occurred_at >= event.occurred_at && delivery.occurred_at <= now);
  }).map(event => event.session_id));
  const dropoffCounts = new Map<string, number>();
  for (const run of runs) {
    if (!run.stop_code) continue;
    dropoffCounts.set(run.stop_code, (dropoffCounts.get(run.stop_code) ?? 0) + 1);
  }
  for (const event of events) {
    if (event.name !== 'audit_failed') continue;
    const code = String(JSON.parse(event.properties_json).errorCode ?? 'audit_failed');
    dropoffCounts.set(code, (dropoffCounts.get(code) ?? 0) + 1);
  }
  return {
    northStarWeeklyDeliveries: northStar.size,
    auditFunnel: { submitted: auditSubmitted.size, completed: auditCompleted.size, feedback: auditFeedback.size },
    writingFunnel: { submitted: writeSubmitted.size, ready: ready.size, confirmed: writingConfirmed.size, delivered: writingDelivered.size },
    dropoffs: [...dropoffCounts.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code)),
    quality: computeQuality(audits, runs),
    cost: computeCost(runs, audits, writingDelivered, pricing),
    stability: computeOnlineStability(audits),
    promptComparisons: comparePromptVariants(runs),
    sync: computeSyncMetrics(events, syncPending, now),
  };
}

export async function getAnalyticsMetrics(range: { startAt?: number; endAt?: number } = {}, now = Date.now()): Promise<AnalyticsMetrics> {
  const [events, runs, allAudits] = await Promise.all([getAnalyticsEvents(range), getAgentRuns(range), getAllAuditRecords()]);
  const audits = allAudits.filter(audit => audit.createdAt >= (range.startAt ?? 0) && audit.createdAt <= (range.endAt ?? Number.MAX_SAFE_INTEGER));
  const settings = await loadSettings();
  let pricing: Pricing | undefined;
  try {
    const value = JSON.parse(settings.pricingJson || 'null') as Partial<Pricing> | null;
    if (value && typeof value.inputPer1k === 'number' && typeof value.outputPer1k === 'number') pricing = value as Pricing;
  } catch { /* invalid pricing stays hidden */ }
  const db = await getDb();
  const syncPending = db.syncStatus ? (await db.syncStatus()).pending : 0;
  return computeAnalyticsMetrics(events, runs, audits, now, pricing, syncPending);
}
