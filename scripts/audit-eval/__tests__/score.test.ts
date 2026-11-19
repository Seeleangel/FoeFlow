import { describe, expect, it } from 'vitest';
import { compareReports, scoreAuditRuns, type AuditReport, type AuditRun, type GoldenArticle } from '../score';

const article = (id: string, expectedIssues: GoldenArticle['expectedIssues'] = []): GoldenArticle => ({
  id,
  title: id,
  text: `正文 ${id} 错别 敏感词`,
  expectedIssues,
});

const run = (articleId: string, result: AuditRun['result'], overrides: Partial<AuditRun> = {}): AuditRun => ({
  articleId,
  result,
  error: null,
  usage: null,
  latencyMs: null,
  modelName: 'test-model',
  responseModelName: 'test-model',
  attempts: 1,
  ...overrides,
});

const report = (metrics: AuditReport['metrics']): AuditReport => ({
  schemaVersion: 1,
  createdAt: '2026-01-01',
  mode: 'mock',
  prompt: { id: 'test', sha256: 'prompt', year: 2026 },
  goldenSha256: 'golden',
  settings: { modelName: 'test', responseModelNames: ['test'], apiUrl: 'https://example.test', concurrency: 1, retries: 0, temperature: 0.2, maxTokens: 100 },
  metrics,
  badCases: [],
  runs: [],
});

describe('audit evaluation scoring', () => {
  it('should score recall and false positives per rule and count null ruleIds separately', () => {
    const articles = [
      article('A', [{ ruleId: 'typo', severity: 'high', excerpt: '错别', note: '人工错字' }]),
      article('B'),
    ];
    const runs = [
      run('A', { parseStatus: 'ok', issues: [
        { ruleId: 'typo', dimension: 'text', severity: 'high', message: '错别', suggestion: '改' },
        { ruleId: null, dimension: 'text', severity: 'low', message: '无归属', suggestion: '查' },
      ] }, { latencyMs: 10, usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 } }),
      run('B', { parseStatus: 'degraded', issues: [
        { ruleId: 'sensitive_words', dimension: 'compliance', severity: 'high', message: '敏感词', suggestion: '删' },
      ] }, { latencyMs: 20 }),
    ];
    const { metrics, badCases } = scoreAuditRuns(articles, runs);
    expect(metrics.perRule.typo).toMatchObject({ expected: 1, matched: 1, recall: 1, falsePositives: 0, negativeOpportunities: 1 });
    expect(metrics.perRule.sensitive_words).toMatchObject({ expected: 0, recall: null, falsePositives: 1, negativeOpportunities: 2, falsePositiveRate: 0.5 });
    expect(metrics.unassignedRuleIds).toBe(1);
    expect(metrics.unassignedRuleIdRatio).toBe(1 / 3);
    expect(metrics.unassignedFalsePositives).toBe(1);
    expect(metrics.falsePositives).toBe(2);
    expect(metrics.averageLatencyMs).toBe(15);
    expect(metrics.p95LatencyMs).toBe(20);
    expect(metrics.tokens).toEqual({ prompt: 10, completion: 2, total: 12, reported: 1 });
    expect(badCases.map((item) => item.type)).toEqual(['unassigned_false_positive', 'false_positive']);
  });

  it('should count format-failed expected issues as missed and retain null zero-denominator rates', () => {
    const articles = [article('A', [{ ruleId: 'typo', severity: 'high', excerpt: '错别', note: '人工错字' }])];
    const { metrics, badCases } = scoreAuditRuns(articles, [
      run('A', { parseStatus: 'failed', rawResponse: 'broken', issues: [] }),
    ]);
    expect(metrics.parseStatus).toEqual({ ok: 0, degraded: 0, failed: 1 });
    expect(metrics.formatFailureRate).toBe(1);
    expect(metrics.expectedIssuesEvaluated).toBe(1);
    expect(metrics.perRule.typo.expected).toBe(1);
    expect(metrics.perRule.typo.recall).toBe(0);
    expect(metrics.perRule.typo.negativeOpportunities).toBe(0);
    expect(metrics.perRule.typo.falsePositiveRate).toBeNull();
    expect(metrics.averageLatencyMs).toBeNull();
    expect(badCases).toEqual([
      expect.objectContaining({ type: 'format_failed', articleId: 'A', excerpt: 'broken' }),
      expect.objectContaining({ type: 'missed', articleId: 'A', ruleId: 'typo' }),
    ]);
  });

  it('should dilute recall when one of two articles has a format failure', () => {
    const expected = [{ ruleId: 'typo', severity: 'high' as const, excerpt: '错别', note: '人工错字' }];
    const { metrics } = scoreAuditRuns([article('A', expected), article('B', expected)], [
      run('A', { parseStatus: 'failed', rawResponse: 'broken', issues: [] }),
      run('B', { parseStatus: 'ok', issues: [{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '错别', message: '发现错字', suggestion: '改' }] }),
    ]);
    expect(metrics.perRule.typo).toMatchObject({ expected: 2, matched: 1, recall: 0.5 });
  });

  it('should require normalized excerpt matches and isolate wrong locations', () => {
    const expected = [{ ruleId: 'date_consistency', severity: 'high' as const, excerpt: '4 月18日（星期五）', note: '星期错误' }];
    const articles = [
      { ...article('A', expected), text: '活动定于4 月18日（星期五），地点随后通知。' },
      { ...article('B', expected), text: '活动定于4 月18日（星期五），地点随后通知。' },
    ];
    const { metrics, badCases } = scoreAuditRuns(articles, [
      run('A', { parseStatus: 'ok', issues: [{ ruleId: 'date_consistency', dimension: 'content', severity: 'high', location: '地点随后通知', message: '日期有误', suggestion: '核对' }] }),
      run('B', { parseStatus: 'ok', issues: [{ ruleId: 'date_consistency', dimension: 'content', severity: 'high', location: '4月18日(星期五)', message: '星期有误', suggestion: '核对' }] }),
    ]);
    expect(metrics.perRule.date_consistency).toMatchObject({ expected: 2, matched: 1, recall: 0.5 });
    expect(badCases.map((item) => item.type).sort()).toEqual(['missed', 'wrong_location']);
  });

  it('should count extra same-rule issues as false positives in both metrics and bad cases', () => {
    const articles = [article('A', [{ ruleId: 'typo', severity: 'high', excerpt: '错别', note: '人工错字' }])];
    const issues = [
      { ruleId: 'typo', dimension: 'text' as const, severity: 'high' as const, location: '错别', message: '错字一', suggestion: '改' },
      { ruleId: 'typo', dimension: 'text' as const, severity: 'low' as const, location: '错别', message: '错字二', suggestion: '再改' },
    ];
    const { metrics, badCases } = scoreAuditRuns(articles, [run('A', { parseStatus: 'ok', issues })]);
    expect(metrics.perRule.typo.matched).toBe(1);
    expect(metrics.perRule.typo.falsePositives).toBe(1);
    expect(badCases.filter((item) => item.type === 'false_positive')).toHaveLength(1);
  });

  it('should reject comparisons across different golden sets', () => {
    const before = report(scoreAuditRuns([article('A')], [run('A', { parseStatus: 'ok', issues: [] })]).metrics);
    const after = { ...before, goldenSha256: 'different' };
    expect(() => compareReports(before, after)).toThrow('golden_mismatch');
  });

  it('should count request failures as misses but keep them out of the format denominator', () => {
    const expected = [{ ruleId: 'typo', severity: 'high' as const, excerpt: '错别', note: '人工错字' }];
    const { metrics, badCases } = scoreAuditRuns([article('A', expected)], [run('A', null, { error: 'HTTP_500' })]);
    expect(metrics.requestFailures).toBe(1);
    expect(metrics.evaluatedArticles).toBe(0);
    expect(metrics.formatFailureRate).toBeNull();
    expect(metrics.unassignedRuleIdRatio).toBeNull();
    expect(metrics.perRule.typo.recall).toBe(0);
    expect(metrics.stability.missedAtLeastOnceRate).toBe(1);
    expect(badCases.map(item => item.type)).toEqual(['request_failed', 'missed']);
  });

  it('should calculate report deltas for comparison mode', () => {
    const before = scoreAuditRuns([article('A', [{ ruleId: 'typo', severity: 'high', excerpt: '错别', note: '人工错字' }])], [run('A', { parseStatus: 'ok', issues: [] })]);
    const after = scoreAuditRuns([article('A', [{ ruleId: 'typo', severity: 'high', excerpt: '错别', note: '人工错字' }])], [run('A', { parseStatus: 'ok', issues: [{ ruleId: 'typo', dimension: 'text', severity: 'high', message: '错别', suggestion: '改' }] })]);
    const comparison = compareReports(report(before.metrics), report(after.metrics));
    expect(comparison.rules.find((rule) => rule.ruleId === 'typo')?.recallDelta).toBe(1);
    expect(comparison.formatFailureRateDelta).toBe(0);
  });

  it('should degrade repeat stability to single-run behavior when N=1', () => {
    const expected = [{ ruleId: 'typo', severity: 'high' as const, excerpt: '错别', note: '人工错字' }];
    const { metrics, badCases } = scoreAuditRuns([article('A', expected)], [
      run('A', { parseStatus: 'ok', issues: [{ ruleId: 'typo', dimension: 'text', severity: 'high', message: '错别', suggestion: '改' }] }, { repeatIndex: 1 }),
    ]);
    expect(metrics.articles).toBe(1);
    expect(metrics.runCount).toBe(1);
    expect(metrics.stability).toMatchObject({ comparedArticles: 0, consistentArticleRate: null, averageJaccard: null, missedAtLeastOnceRate: 0, emptyResultRate: 0, inconsistentArticles: 0 });
    expect(metrics.stability.perRule.typo.fluctuationRate).toBe(0);
    expect(badCases.filter(item => item.type === 'unstable')).toEqual([]);
  });

  it('should report full consistency for identical repeat rule sets', () => {
    const expected = [{ ruleId: 'typo', severity: 'high' as const, excerpt: '错别', note: '人工错字' }];
    const repeated = [1, 2, 3].map(repeatIndex => run('A', { parseStatus: 'ok', issues: [{ ruleId: 'typo', dimension: 'text', severity: 'high', message: '错别', suggestion: '改' }] }, { repeatIndex }));
    const { metrics, badCases } = scoreAuditRuns([article('A', expected)], repeated);
    expect(metrics.runCount).toBe(3);
    expect(metrics.stability).toMatchObject({ consistentArticleRate: 1, averageJaccard: 1, inconsistentArticles: 0, missedAtLeastOnceRate: 0 });
    expect(badCases.filter(item => item.type === 'unstable')).toEqual([]);
  });

  it('should report disjoint repeat rule sets as fully inconsistent with per-rule fluctuation', () => {
    const { metrics, badCases } = scoreAuditRuns([article('A')], [
      run('A', { parseStatus: 'ok', issues: [{ ruleId: 'typo', dimension: 'text', severity: 'high', message: '错别', suggestion: '改' }] }, { repeatIndex: 1 }),
      run('A', { parseStatus: 'ok', issues: [{ ruleId: 'sensitive_words', dimension: 'compliance', severity: 'high', message: '敏感词', suggestion: '删' }] }, { repeatIndex: 2 }),
    ]);
    expect(metrics.stability).toMatchObject({ consistentArticleRate: 0, averageJaccard: 0, inconsistentArticles: 1 });
    expect(metrics.stability.perRule.typo).toMatchObject({ flippedArticles: 1, opportunities: 1, fluctuationRate: 1 });
    expect(metrics.stability.perRule.sensitive_words.fluctuationRate).toBe(1);
    expect(badCases.find(item => item.type === 'unstable')?.note).toContain('相对R1');
  });

  it('should count empty results and at-least-once misses when repeats are mixed', () => {
    const expected = [{ ruleId: 'typo', severity: 'high' as const, excerpt: '错别', note: '人工错字' }];
    const { metrics, badCases } = scoreAuditRuns([article('A', expected)], [
      run('A', { parseStatus: 'ok', issues: [] }, { repeatIndex: 1 }),
      run('A', { parseStatus: 'ok', issues: [{ ruleId: 'typo', dimension: 'text', severity: 'high', message: '错别', suggestion: '改' }] }, { repeatIndex: 2 }),
    ]);
    expect(metrics.stability).toMatchObject({ emptyResults: 1, evaluatedAnnotatedRuns: 2, emptyResultRate: 0.5, missedAtLeastOnceRate: 1, consistentArticleRate: 0, averageJaccard: 0 });
    expect(badCases.some(item => item.type === 'unstable')).toBe(true);
  });

  it('should expose filtered empty results separately from dangerous empty results', () => {
    const expected = [{ ruleId: 'typo', severity: 'high' as const, excerpt: '错别', note: '人工错字' }];
    const { metrics } = scoreAuditRuns([article('A', expected)], [
      run('A', { parseStatus: 'ok', issues: [], filteredOutCount: 1, unknownValueCount: 2 }, { repeatIndex: 1 }),
    ]);
    expect(metrics.filteredOutCount).toBe(1);
    expect(metrics.unknownValueCount).toBe(2);
    expect(metrics.stability).toMatchObject({ emptyResults: 1, emptyFilteredResults: 1, emptyResultRate: 1 });
  });

  it('should warn on repeat mismatches and compare stability rates', () => {
    const before = report(scoreAuditRuns([article('A')], [
      run('A', { parseStatus: 'ok', issues: [] }, { repeatIndex: 1 }),
      run('A', { parseStatus: 'ok', issues: [] }, { repeatIndex: 2 }),
    ]).metrics);
    const after = {
      ...report(scoreAuditRuns([article('A')], [
        run('A', { parseStatus: 'ok', issues: [] }, { repeatIndex: 1 }),
        run('A', { parseStatus: 'ok', issues: [{ ruleId: 'typo', dimension: 'text', severity: 'low', message: '乱报', suggestion: '改' }] }, { repeatIndex: 2 }),
      ]).metrics),
      settings: { ...report(scoreAuditRuns([], []).metrics).settings, repeat: 2 },
    };
    const comparison = compareReports(before, after);
    expect(comparison.warnings).toHaveLength(1);
    expect(comparison.consistentArticleRateDelta).toBe(-1);
  });
});
