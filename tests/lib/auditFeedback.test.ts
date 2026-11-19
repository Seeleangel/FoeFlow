import { describe, expect, it } from 'vitest';
import { aggregateAuditFeedback, auditIssueId, migrateAuditFeedback, updateIssueFeedback, withAuditIssueIds } from '../../src/lib/auditFeedback';
import type { AuditIssue, AuditRecord } from '../../src/types';

const issue = (ruleId: string | null, message = '问题'): AuditIssue => ({ ruleId, dimension: 'text', severity: 'medium', message, suggestion: '建议' });
const record = (id: string, issues: AuditIssue[], feedback: AuditRecord['feedback']): AuditRecord => ({
  id, inputType: 'text', inputContent: '正文', resultJson: { issues, parseStatus: 'ok' }, usage: null, latencyMs: null, modelName: null, feedback, createdAt: 1,
});

describe('audit feedback', () => {
  it('should mark, reject with a reason, and undo feedback by stable issueId', () => {
    const id = auditIssueId(issue('typo'));
    const accepted = updateIssueFeedback({}, id, 'accepted');
    const rejected = updateIssueFeedback(accepted, id, 'rejected', '误判');
    expect(accepted[id]).toEqual({ status: 'accepted' });
    expect(rejected[id]).toEqual({ status: 'rejected', reason: '误判' });
    expect(updateIssueFeedback(rejected, id)).toEqual({});
  });

  it('should give duplicate issues independent occurrence ids and feedback counts', () => {
    const [first, second] = withAuditIssueIds([issue('typo'), issue('typo')]);
    expect(first.issueId).not.toBe(second.issueId);
    const feedback = updateIssueFeedback({}, first.issueId!, 'accepted');
    const stats = aggregateAuditFeedback([record('duplicates', [first, second], feedback)]);
    expect(stats[0]).toMatchObject({ ruleId: 'typo', accepted: 1, rejected: 0 });
    expect(feedback[second.issueId!]).toBeUndefined();
  });

  it('should migrate legacy index arrays without misattaching reordered or missing issues', () => {
    const first = issue('typo', '第一处');
    const second = issue('sensitive_words', '第二处');
    const migrated = migrateAuditFeedback([{ status: 'accepted' }, { status: 'rejected', reason: '误判' }], [first, second]);
    const reordered = record('a', [second, first], migrated);
    expect(aggregateAuditFeedback([reordered])).toEqual([
      { ruleId: 'sensitive_words', accepted: 0, rejected: 1, acceptanceRate: 0, rejectionRate: 1, reasons: ['误判'] },
      { ruleId: 'typo', accepted: 1, rejected: 0, acceptanceRate: 1, rejectionRate: 0, reasons: [] },
    ]);
    const orphan = migrateAuditFeedback([{ status: 'accepted' }], []);
    expect(orphan['legacy-index-0']).toEqual({ status: 'accepted' });
    expect(aggregateAuditFeedback([record('orphan', [], orphan)])).toEqual([]);
  });

  it('should return empty stats for empty data and completely unmarked records', () => {
    expect(aggregateAuditFeedback([])).toEqual([]);
    expect(aggregateAuditFeedback([record('a', [issue('typo')], {})])).toEqual([]);
  });

  it('should aggregate rates and rejection reasons by ruleId', () => {
    const typo = issue('typo');
    const sensitive = issue('sensitive_words');
    const unknown = issue(null);
    const stats = aggregateAuditFeedback([
      record('a', [typo, sensitive], { [auditIssueId(typo)]: { status: 'accepted' }, [auditIssueId(sensitive)]: { status: 'rejected', reason: '不是风险' } }),
      record('b', [typo, unknown], { [auditIssueId(typo)]: { status: 'rejected', reason: '修辞' }, [auditIssueId(unknown)]: { status: 'accepted' } }),
    ]);
    expect(stats).toEqual([
      { ruleId: 'sensitive_words', accepted: 0, rejected: 1, acceptanceRate: 0, rejectionRate: 1, reasons: ['不是风险'] },
      { ruleId: 'typo', accepted: 1, rejected: 1, acceptanceRate: 0.5, rejectionRate: 0.5, reasons: ['修辞'] },
      { ruleId: null, accepted: 1, rejected: 0, acceptanceRate: 1, rejectionRate: 0, reasons: [] },
    ]);
  });
});
