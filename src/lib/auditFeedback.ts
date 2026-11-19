import type { AuditIssue, AuditRecord } from '@/types';

function fingerprint(issue: AuditIssue): string {
  if (issue.issueId) return issue.issueId.split('#')[0];
  const source = JSON.stringify([issue.ruleId ?? '', issue.dimension, issue.severity, issue.location ?? '', issue.message, issue.suggestion]);
  let hash = 2166136261;
  for (let index = 0; index < source.length; index++) hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  return 'issue-' + (hash >>> 0).toString(16);
}

export function auditIssueId(issue: AuditIssue, occurrence = 1): string {
  if (issue.issueId?.includes('#')) return issue.issueId;
  return `${fingerprint(issue)}#${occurrence}`;
}

export function withAuditIssueIds(issues: AuditIssue[]): AuditIssue[] {
  const occurrences = new Map<string, number>();
  return issues.map(issue => {
    const base = fingerprint(issue);
    const occurrence = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, occurrence);
    return { ...issue, issueId: `${base}#${occurrence}` };
  });
}

export function migrateAuditFeedback(value: unknown, issues: AuditIssue[]): AuditRecord['feedback'] {
  const ids = withAuditIssueIds(issues).map(issue => issue.issueId!);
  if (Array.isArray(value)) {
    const migrated: AuditRecord['feedback'] = {};
    value.forEach((feedback, index) => {
      if (!feedback) return;
      migrated[ids[index] ?? `legacy-index-${index}`] = feedback;
    });
    return migrated;
  }
  if (!value || typeof value !== 'object') return {};
  const migrated: AuditRecord['feedback'] = {};
  for (const [key, feedback] of Object.entries(value)) {
    const index = ids.findIndex(id => id === key || id.split('#')[0] === key);
    migrated[index >= 0 ? ids[index] : key] = feedback;
  }
  return migrated;
}

export function updateIssueFeedback(
  feedback: AuditRecord['feedback'],
  issueId: string,
  status?: 'accepted' | 'rejected',
  reason?: string,
  reasonCode?: AuditRecord['feedback'][string]['reasonCode'],
): AuditRecord['feedback'] {
  const next = { ...feedback };
  if (status) next[issueId] = { status, ...(status === 'rejected' && (reasonCode ?? feedback[issueId]?.reasonCode) ? { reasonCode: reasonCode ?? feedback[issueId]?.reasonCode } : {}), ...(status === 'rejected' && reason?.trim() ? { reason } : {}) };
  else delete next[issueId];
  return next;
}

export interface AuditFeedbackStats {
  ruleId: string | null;
  accepted: number;
  rejected: number;
  acceptanceRate: number;
  rejectionRate: number;
  reasons: string[];
  reasonCodes?: Record<string, number>;
}

export function aggregateAuditFeedback(records: AuditRecord[]): AuditFeedbackStats[] {
  const grouped = new Map<string, { ruleId: string | null; accepted: number; rejected: number; reasons: string[]; reasonCodes: Record<string, number> }>();
  for (const record of records) {
    const issues = new Map(withAuditIssueIds(record.resultJson.issues).map(issue => [issue.issueId!, issue]));
    for (const [issueId, feedback] of Object.entries(record.feedback)) {
      const issue = issues.get(issueId);
      if (!issue) continue;
      const ruleId = issue.ruleId ?? null;
      const key = ruleId ?? 'unassigned';
      const group = grouped.get(key) ?? { ruleId, accepted: 0, rejected: 0, reasons: [], reasonCodes: {} };
      if (feedback.status === 'accepted') group.accepted++;
      else {
        group.rejected++;
        if (feedback.reason?.trim()) group.reasons.push(feedback.reason);
        if (feedback.reasonCode) group.reasonCodes[feedback.reasonCode] = (group.reasonCodes[feedback.reasonCode] ?? 0) + 1;
      }
      grouped.set(key, group);
    }
  }
  return [...grouped.values()].map(group => {
    const total = group.accepted + group.rejected;
    const { reasonCodes, ...rest } = group;
    return { ...rest, acceptanceRate: group.accepted / total, rejectionRate: group.rejected / total, ...(Object.keys(reasonCodes).length ? { reasonCodes } : {}) };
  }).sort((a, b) => Number(a.ruleId === null) - Number(b.ruleId === null) || String(a.ruleId).localeCompare(String(b.ruleId)));
}
