import { AUDIT_RULE_IDS, type AuditIssue, type AuditResult, type AuditUsage } from '@/types';

export interface GoldenIssue {
  ruleId: string;
  severity: AuditIssue['severity'];
  excerpt: string;
  note: string;
}

export interface GoldenArticle {
  id: string;
  title: string;
  text: string;
  expectedIssues: GoldenIssue[];
}

export interface AuditRun {
  articleId: string;
  repeatIndex?: number;
  result: AuditResult | null;
  error: string | null;
  usage: AuditUsage | null;
  latencyMs: number | null;
  modelName: string | null;
  responseModelName: string | null;
  attempts: number;
}

export interface RuleMetric {
  expected: number;
  matched: number;
  recall: number | null;
  falsePositives: number;
  negativeOpportunities: number;
  falsePositiveRate: number | null;
}

export interface StabilityMetrics {
  comparedArticles: number;
  consistentArticleRate: number | null;
  averageJaccard: number | null;
  inconsistentArticles: number;
  annotatedArticles: number;
  missedArticles: number;
  missedAtLeastOnceRate: number | null;
  evaluatedAnnotatedRuns: number;
  emptyResults: number;
  emptyFilteredResults: number;
  emptyResultRate: number | null;
  perRule: Record<string, { flippedArticles: number; opportunities: number; fluctuationRate: number }>;
}

export interface AuditMetrics {
  articles: number;
  runCount: number;
  evaluatedArticles: number;
  requestFailures: number;
  expectedIssuesEvaluated: number;
  predictedIssues: number;
  filteredOutCount: number;
  unknownValueCount: number;
  falsePositives: number;
  unassignedFalsePositives: number;
  parseStatus: { ok: number; degraded: number; failed: number };
  formatFailureRate: number | null;
  unassignedRuleIds: number;
  unassignedRuleIdRatio: number | null;
  averageLatencyMs: number | null;
  p95LatencyMs: number | null;
  tokens: { prompt: number; completion: number; total: number; reported: number };
  perRule: Record<string, RuleMetric>;
  stability: StabilityMetrics;
}

export interface BadCase {
  type: 'missed' | 'false_positive' | 'unassigned_false_positive' | 'format_failed' | 'rule_id_mismatch' | 'wrong_location' | 'request_failed' | 'unstable';
  articleId: string;
  ruleId: string | null;
  excerpt: string;
  note: string;
}

export interface AuditReport {
  schemaVersion: 1;
  createdAt: string;
  mode: 'mock' | 'real';
  prompt: { id: string; sha256: string; year: number };
  goldenSha256: string;
  settings: { modelName: string; responseModelNames: string[]; apiUrl: string; concurrency: number; retries: number; repeat?: number; temperature: number; maxTokens: number };
  metrics: AuditMetrics;
  badCases: BadCase[];
  runs: AuditRun[];
}

function ratio(numerator: number, denominator: number): number | null {
  return denominator === 0 ? null : numerator / denominator;
}

function percentile95(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1];
}

function predictedExcerpt(issue: AuditIssue): string {
  return issue.location || issue.message;
}

function normalizeExcerpt(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '');
}

function matchesExcerpt(issue: AuditIssue, excerpt: string): boolean {
  const expected = normalizeExcerpt(excerpt);
  if (!expected) return false;
  return normalizeExcerpt(issue.message).includes(expected) || normalizeExcerpt(issue.location || '').includes(expected);
}

export function scoreAuditRuns(articles: GoldenArticle[], runs: AuditRun[]): { metrics: AuditMetrics; badCases: BadCase[] } {
  const perRule = Object.fromEntries(AUDIT_RULE_IDS.map((ruleId) => [ruleId, {
    expected: 0, matched: 0, recall: null, falsePositives: 0, negativeOpportunities: 0, falsePositiveRate: null,
  }])) as Record<string, RuleMetric>;
  const badCases: BadCase[] = [];
  const parseStatus = { ok: 0, degraded: 0, failed: 0 };
  const latencies: number[] = [];
  const tokens = { prompt: 0, completion: 0, total: 0, reported: 0 };
  let expectedIssuesEvaluated = 0;
  let predictedIssues = 0;
  let filteredOutCount = 0;
  let unknownValueCount = 0;
  let unassignedFalsePositives = 0;
  let unassignedRuleIds = 0;
  let requestFailures = 0;

  for (const run of runs) {
    const article = articles.find((item) => item.id === run.articleId);
    if (!article) throw new Error('unknown_article');
    if (run.latencyMs !== null) latencies.push(run.latencyMs);
    if (run.usage) {
      tokens.prompt += run.usage.promptTokens ?? 0;
      tokens.completion += run.usage.completionTokens ?? 0;
      tokens.total += run.usage.totalTokens ?? 0;
      if (run.usage.totalTokens !== null) tokens.reported++;
    }
    const expected = article.expectedIssues;
    const expectedRuleIds = new Set(expected.map((issue) => issue.ruleId));
    expectedIssuesEvaluated += expected.length;
    for (const expectedIssue of expected) perRule[expectedIssue.ruleId].expected++;
    for (const ruleId of AUDIT_RULE_IDS) {
      if (!expectedRuleIds.has(ruleId)) perRule[ruleId].negativeOpportunities++;
    }
    if (!run.result) {
      requestFailures++;
      badCases.push({ type: 'request_failed', articleId: article.id, ruleId: null, excerpt: '', note: run.error || '请求失败' });
      for (const expectedIssue of expected) {
        badCases.push({ type: 'missed', articleId: article.id, ruleId: expectedIssue.ruleId, excerpt: expectedIssue.excerpt, note: expectedIssue.note });
      }
      continue;
    }
    const status = run.result.parseStatus ?? 'ok';
    parseStatus[status]++;
    filteredOutCount += run.result.filteredOutCount ?? 0;
    unknownValueCount += run.result.unknownValueCount ?? 0;
    if (status === 'failed') {
      badCases.push({ type: 'format_failed', articleId: article.id, ruleId: null, excerpt: run.result.rawResponse || '', note: 'AI 返回格式异常' });
      for (const expectedIssue of expected) {
        badCases.push({ type: 'missed', articleId: article.id, ruleId: expectedIssue.ruleId, excerpt: expectedIssue.excerpt, note: expectedIssue.note });
      }
      continue;
    }

    predictedIssues += run.result.issues.length;
    unassignedRuleIds += run.result.issues.filter((issue) => issue.ruleId == null).length;
    const remaining = [...run.result.issues];
    const matchedRuleIds = new Set<string>();
    for (const expectedIssue of expected) {
      const matchIndex = remaining.findIndex((issue) => issue.ruleId === expectedIssue.ruleId && matchesExcerpt(issue, expectedIssue.excerpt));
      if (matchIndex < 0) {
        badCases.push({ type: 'missed', articleId: article.id, ruleId: expectedIssue.ruleId, excerpt: expectedIssue.excerpt, note: expectedIssue.note });
        continue;
      }
      remaining.splice(matchIndex, 1);
      matchedRuleIds.add(expectedIssue.ruleId);
      perRule[expectedIssue.ruleId].matched++;
    }

    for (const issue of remaining) {
      const excerpt = predictedExcerpt(issue);
      const mismatch = expected.find((expectedIssue) => expectedIssue.ruleId !== issue.ruleId && matchesExcerpt(issue, expectedIssue.excerpt));
      const wrongLocation = issue.ruleId != null && expectedRuleIds.has(issue.ruleId) && !matchedRuleIds.has(issue.ruleId);
      const type = mismatch ? 'rule_id_mismatch' : issue.ruleId == null ? 'unassigned_false_positive' : wrongLocation ? 'wrong_location' : 'false_positive';
      const note = wrongLocation && !mismatch ? '同规则问题未定位到人工标注片段' : mismatch?.note || issue.message;
      badCases.push({ type, articleId: article.id, ruleId: issue.ruleId ?? null, excerpt, note });
      if (type === 'unassigned_false_positive') unassignedFalsePositives++;
      if (type === 'false_positive' && issue.ruleId && perRule[issue.ruleId]) {
        perRule[issue.ruleId].falsePositives++;
      }
    }
  }

  for (const metric of Object.values(perRule)) {
    metric.recall = ratio(metric.matched, metric.expected);
    metric.falsePositiveRate = ratio(metric.falsePositives, metric.negativeOpportunities);
  }
  const evaluatedArticles = parseStatus.ok + parseStatus.degraded + parseStatus.failed;
  const stability = computeStability(articles, runs);
  const falsePositives = Object.values(perRule).reduce((sum, metric) => sum + metric.falsePositives, unassignedFalsePositives);
  return {
    metrics: {
      articles: new Set(runs.map(run => run.articleId)).size,
      runCount: runs.length,
      evaluatedArticles,
      requestFailures,
      expectedIssuesEvaluated,
      predictedIssues,
      filteredOutCount,
      unknownValueCount,
      falsePositives,
      unassignedFalsePositives,
      parseStatus,
      formatFailureRate: ratio(parseStatus.failed, evaluatedArticles),
      unassignedRuleIds,
      unassignedRuleIdRatio: ratio(unassignedRuleIds, predictedIssues),
      averageLatencyMs: latencies.length ? latencies.reduce((sum, value) => sum + value, 0) / latencies.length : null,
      p95LatencyMs: percentile95(latencies),
      tokens,
      perRule,
      stability: stability.metrics,
    },
    badCases: [...badCases, ...stability.badCases],
  };
}

function runRuleSet(run: AuditRun): Set<string> {
  return new Set((run.result?.issues ?? []).map(issue => issue.ruleId).filter((ruleId): ruleId is string => !!ruleId));
}

function jaccard(left: Set<string>, right: Set<string>): number {
  const union = new Set([...left, ...right]);
  if (!union.size) return 1;
  return [...left].filter(value => right.has(value)).length / union.size;
}

function missesExpected(article: GoldenArticle, run: AuditRun): boolean {
  if (!article.expectedIssues.length) return false;
  if (!run.result) return true;
  if ((run.result.parseStatus ?? 'ok') === 'failed') return true;
  const remaining = [...run.result.issues];
  for (const expected of article.expectedIssues) {
    const index = remaining.findIndex(issue => issue.ruleId === expected.ruleId && matchesExcerpt(issue, expected.excerpt));
    if (index < 0) return true;
    remaining.splice(index, 1);
  }
  return false;
}

export function computeStability(articles: GoldenArticle[], runs: AuditRun[]): { metrics: StabilityMetrics; badCases: BadCase[] } {
  const perRule = Object.fromEntries(AUDIT_RULE_IDS.map(ruleId => [ruleId, { flippedArticles: 0, opportunities: 0, fluctuationRate: 0 }])) as StabilityMetrics['perRule'];
  const badCases: BadCase[] = [];
  let comparedArticles = 0;
  let consistentArticles = 0;
  let inconsistentArticles = 0;
  let pairCount = 0;
  let jaccardTotal = 0;
  let annotatedArticles = 0;
  let missedArticles = 0;
  let evaluatedAnnotatedRuns = 0;
  let emptyResults = 0;
  let emptyFilteredResults = 0;

  for (const article of articles) {
    const articleRuns = runs.filter(run => run.articleId === article.id).sort((a, b) => (a.repeatIndex ?? 1) - (b.repeatIndex ?? 1));
    const valid = articleRuns.filter(run => run.result && (run.result.parseStatus ?? 'ok') !== 'failed');
    if (article.expectedIssues.length && articleRuns.length > 0) {
      annotatedArticles++;
      if (articleRuns.some(run => missesExpected(article, run))) missedArticles++;
    }
    for (const run of valid) {
      if (!article.expectedIssues.length) continue;
      evaluatedAnnotatedRuns++;
      if (run.result!.issues.length === 0) {
        emptyResults++;
        if ((run.result!.filteredOutCount ?? 0) > 0) emptyFilteredResults++;
      }
    }
    if (valid.length <= 1) continue;
    comparedArticles++;
    const sets = valid.map(runRuleSet);
    let consistent = true;
    for (let left = 0; left < sets.length; left++) {
      for (let right = left + 1; right < sets.length; right++) {
        const score = jaccard(sets[left], sets[right]);
        jaccardTotal += score;
        pairCount++;
        if (score !== 1) consistent = false;
      }
    }
    if (consistent) consistentArticles++;
    else {
      inconsistentArticles++;
      const baseline = sets[0];
      const details = valid.map((run, index) => {
        const label = `R${run.repeatIndex ?? index + 1}=[${[...sets[index]].sort().join(',') || '空'}]`;
        if (index === 0) return label;
        const added = [...sets[index]].filter(ruleId => !baseline.has(ruleId));
        const removed = [...baseline].filter(ruleId => !sets[index].has(ruleId));
        return `${label}（相对R${valid[0].repeatIndex ?? 1} +${added.join(',') || '—'} / -${removed.join(',') || '—'}）`;
      });
      badCases.push({ type: 'unstable', articleId: article.id, ruleId: null, excerpt: '', note: details.join('；') });
    }
    if (valid.length > 1) {
      for (const ruleId of AUDIT_RULE_IDS) {
        perRule[ruleId].opportunities++;
        const present = sets.some(set => set.has(ruleId));
        const absent = sets.some(set => !set.has(ruleId));
        if (present && absent) perRule[ruleId].flippedArticles++;
      }
    }
  }
  for (const metric of Object.values(perRule)) metric.fluctuationRate = metric.opportunities ? metric.flippedArticles / metric.opportunities : 0;
  return {
    metrics: {
      comparedArticles,
      consistentArticleRate: ratio(consistentArticles, comparedArticles),
      averageJaccard: pairCount ? jaccardTotal / pairCount : comparedArticles ? 1 : null,
      inconsistentArticles,
      annotatedArticles,
      missedArticles,
      missedAtLeastOnceRate: ratio(missedArticles, annotatedArticles),
      evaluatedAnnotatedRuns,
      emptyResults,
      emptyFilteredResults,
      emptyResultRate: ratio(emptyResults, evaluatedAnnotatedRuns),
      perRule,
    },
    badCases,
  };
}

function percent(value: number | null): string {
  return value === null ? '—' : `${(value * 100).toFixed(1)}%`;
}

function milliseconds(value: number | null): string {
  return value === null ? '—' : `${value.toFixed(1)} ms`;
}

function cell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function renderMarkdown(report: AuditReport): string {
  const { metrics } = report;
  const lines = [
    '# AI 审稿离线评估报告', '',
    `- 模式：${report.mode}；请求模型：${report.settings.modelName}；响应模型：${report.settings.responseModelNames.join(', ') || '—'}`,
    `- 黄金集 SHA-256：\`${report.goldenSha256}\``,
    `- Prompt：${report.prompt.id}；SHA-256：\`${report.prompt.sha256}\`；年份：${report.prompt.year}`,
    `- 文章：${metrics.articles}；运行次数：${metrics.runCount}；有效响应：${metrics.evaluatedArticles}；请求失败：${metrics.requestFailures}`,
    `- 格式分布：ok ${metrics.parseStatus.ok} / degraded ${metrics.parseStatus.degraded} / failed ${metrics.parseStatus.failed}；格式失败率：${percent(metrics.formatFailureRate)}`,
    `- ruleId 未归属：${metrics.unassignedRuleIds} / ${metrics.predictedIssues}（${percent(metrics.unassignedRuleIdRatio)}）；未归属误报：${metrics.unassignedFalsePositives}；总误报：${metrics.falsePositives}`,
    `- 过滤条目：${metrics.filteredOutCount}；未知 severity/dimension 降级：${metrics.unknownValueCount}`,
    `- 延迟：平均 ${milliseconds(metrics.averageLatencyMs)}；P95 ${milliseconds(metrics.p95LatencyMs)}`,
    `- Tokens：输入 ${metrics.tokens.prompt}；输出 ${metrics.tokens.completion}；合计 ${metrics.tokens.total}`, '',
    '## 分规则指标', '',
    '| ruleId | 检出/预期 | 检出率 | 误报 | 负例机会 | 误报率 |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
    ...AUDIT_RULE_IDS.map((ruleId) => {
      const metric = metrics.perRule[ruleId];
      return `| ${ruleId} | ${metric.matched}/${metric.expected} | ${percent(metric.recall)} | ${metric.falsePositives} | ${metric.negativeOpportunities} | ${percent(metric.falsePositiveRate)} |`;
    }), '',
    '## 稳定性', '',
    `- 每篇重复：${report.settings.repeat ?? 1} 次；完全一致文章率：${percent(metrics.stability.consistentArticleRate)}；平均两两 Jaccard：${percent(metrics.stability.averageJaccard)}`,
    `- 至少漏检一次：${metrics.stability.missedArticles}/${metrics.stability.annotatedArticles}（${percent(metrics.stability.missedAtLeastOnceRate)}）`,
    `- 危险空结果：${metrics.stability.emptyResults}/${metrics.stability.evaluatedAnnotatedRuns}（${percent(metrics.stability.emptyResultRate)}，过滤造成 ${metrics.stability.emptyFilteredResults} 次）；不一致文章：${metrics.stability.inconsistentArticles}`, '',
    '| ruleId | 跨次波动文章 | 比较机会 | 波动率 |',
    '| --- | ---: | ---: | ---: |',
    ...AUDIT_RULE_IDS.map(ruleId => {
      const metric = metrics.stability.perRule[ruleId];
      return `| ${ruleId} | ${metric.flippedArticles} | ${metric.opportunities} | ${percent(metric.fluctuationRate)} |`;
    }), '',
    '## Bad cases', '',
  ];
  if (report.badCases.length === 0) lines.push('无。');
  else lines.push(
    '| 类型 | 文章 | ruleId | 原文片段 | 说明 |', '| --- | --- | --- | --- | --- |',
    ...report.badCases.map((item) => `| ${item.type} | ${item.articleId} | ${item.ruleId || '—'} | ${cell(item.excerpt)} | ${cell(item.note)} |`),
  );
  return lines.join('\n') + '\n';
}

export function compareReports(before: AuditReport, after: AuditReport) {
  if (before.goldenSha256 !== after.goldenSha256) throw new Error('golden_mismatch');
  const rules = AUDIT_RULE_IDS.map((ruleId) => {
    const left = before.metrics.perRule[ruleId];
    const right = after.metrics.perRule[ruleId];
    return {
      ruleId,
      recallBefore: left.recall,
      recallAfter: right.recall,
      recallDelta: left.recall === null || right.recall === null ? null : right.recall - left.recall,
      falsePositiveRateBefore: left.falsePositiveRate,
      falsePositiveRateAfter: right.falsePositiveRate,
      falsePositiveRateDelta: left.falsePositiveRate === null || right.falsePositiveRate === null ? null : right.falsePositiveRate - left.falsePositiveRate,
    };
  });
  return {
    schemaVersion: 1,
    warnings: (before.settings.repeat ?? 1) === (after.settings.repeat ?? 1) ? [] : [`repeat 不同：${before.settings.repeat ?? 1} vs ${after.settings.repeat ?? 1}，稳定性指标仅供参考`],
    before: { promptSha256: before.prompt.sha256, modelName: before.settings.modelName },
    after: { promptSha256: after.prompt.sha256, modelName: after.settings.modelName },
    formatFailureRateDelta: before.metrics.formatFailureRate === null || after.metrics.formatFailureRate === null ? null : after.metrics.formatFailureRate - before.metrics.formatFailureRate,
    unassignedRuleIdRatioDelta: before.metrics.unassignedRuleIdRatio === null || after.metrics.unassignedRuleIdRatio === null ? null : after.metrics.unassignedRuleIdRatio - before.metrics.unassignedRuleIdRatio,
    emptyResultRateDelta: before.metrics.stability.emptyResultRate === null || after.metrics.stability.emptyResultRate === null ? null : after.metrics.stability.emptyResultRate - before.metrics.stability.emptyResultRate,
    consistentArticleRateDelta: before.metrics.stability.consistentArticleRate === null || after.metrics.stability.consistentArticleRate === null ? null : after.metrics.stability.consistentArticleRate - before.metrics.stability.consistentArticleRate,
    rules,
  };
}

export function renderComparisonMarkdown(comparison: ReturnType<typeof compareReports>): string {
  return [
    '# AI 审稿评估对比', '',
    ...comparison.warnings.map(warning => `警告：${warning}`),
    `- 基线：${comparison.before.modelName} / \`${comparison.before.promptSha256}\``,
    `- 对照：${comparison.after.modelName} / \`${comparison.after.promptSha256}\``,
    `- 格式失败率变化：${percent(comparison.formatFailureRateDelta)}`,
    `- ruleId 未归属占比变化：${percent(comparison.unassignedRuleIdRatioDelta)}`,
    `- 危险空结果率变化：${percent(comparison.emptyResultRateDelta)}`,
    `- 一致率变化：${percent(comparison.consistentArticleRateDelta)}`, '',
    '| ruleId | 检出率 前 → 后 | Δ | 误报率 前 → 后 | Δ |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...comparison.rules.map((row) => `| ${row.ruleId} | ${percent(row.recallBefore)} → ${percent(row.recallAfter)} | ${percent(row.recallDelta)} | ${percent(row.falsePositiveRateBefore)} → ${percent(row.falsePositiveRateAfter)} | ${percent(row.falsePositiveRateDelta)} |`),
  ].join('\n') + '\n';
}
