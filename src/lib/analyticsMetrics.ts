import { getAgentRuns, getAnalyticsEvents, type AgentRunRow, type AnalyticsEventRow } from './analytics';
import { getAllAuditRecords } from './auditStorage';
import type { AuditRecord } from '@/types';
import { computeQuality, computeCost, computeOnlineStability, comparePromptVariants, type Pricing } from './analyticsQuality';
import { loadSettings } from './settingsStorage';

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
}

export function computeAnalyticsMetrics(
  events: AnalyticsEventRow[],
  runs: AgentRunRow[],
  audits: AuditRecord[],
  now = Date.now(),
  pricing?: Pricing,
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
  return computeAnalyticsMetrics(events, runs, audits, now, pricing);
}
