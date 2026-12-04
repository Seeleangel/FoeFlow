import { describe, it, expect } from 'vitest';
import { parseAuditResult } from '../../src/lib/auditParser';

describe('parseAuditResult', () => {
  it('should parse a JSON array string with ok status', () => {
    const raw = JSON.stringify([
      { dimension: 'text', severity: 'high', message: '错别字', suggestion: '修改' },
    ]);
    const result = parseAuditResult(raw);
    expect(result.parseStatus).toBe('ok');
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].severity).toBe('high');
  });

  it('should handle markdown-wrapped JSON', () => {
    const raw = '```json\n[{"dimension":"content","severity":"medium","message":"缺时间","suggestion":"补充"}]\n```';
    const result = parseAuditResult(raw);
    expect(result.parseStatus).toBe('ok');
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].message).toBe('缺时间');
  });

  it('should return failed status and raw response instead of a fallback issue on invalid JSON', () => {
    const result = parseAuditResult('not json');
    expect(result.parseStatus).toBe('failed');
    expect(result.issues).toEqual([]);
    expect(result.rawResponse).toBe('not json');
  });

  it('should repair unescaped double quotes and mark the result degraded', () => {
    const raw = '[{"dimension":"text","severity":"high","message":"年份不一致","suggestion":"改为"4 月 23 日将迎来...""}]';
    const result = parseAuditResult(raw);
    expect(result.parseStatus).toBe('degraded');
    expect(result.rawResponse).toBe(raw);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].suggestion).toBe('改为」4 月 23 日将迎来...」');
  });

  it('should preserve a known ruleId', () => {
    const result = parseAuditResult('[{"ruleId":"sensitive_words","dimension":"compliance","severity":"high","message":"敏感词","suggestion":"删除"}]');
    expect(result.issues[0].ruleId).toBe('sensitive_words');
  });

  it('should keep issues with missing or unknown ruleIds unassigned', () => {
    const result = parseAuditResult(JSON.stringify([
      { dimension: 'text', severity: 'low', message: '无规则', suggestion: '修改' },
      { ruleId: 'not_a_rule', dimension: 'text', severity: 'low', message: '未知规则', suggestion: '修改' },
    ]));
    expect(result.issues).toHaveLength(2);
    expect(result.issues.map((issue) => issue.ruleId)).toEqual([null, null]);
  });

  it('should map verbatim excerpts and distinguish duplicate issues by occurrence', () => {
    const item = { ruleId: 'typo', dimension: 'text', severity: 'low', excerpt: '登陆平台', message: '用词错误', suggestion: '修改' };
    const result = parseAuditResult(JSON.stringify([item, item]));
    expect(result.issues[0].location).toBe('登陆平台');
    expect(result.issues[0].issueId).not.toBe(result.issues[1].issueId);
  });

  it('should normalize severity and dimension aliases and count unknown values', () => {
    const result = parseAuditResult(JSON.stringify([
      { ruleId: 'typo', dimension: '合规', severity: 'critical', message: '严重问题', suggestion: '修改' },
      { ruleId: 'typo', dimension: 'unknown_dimension', severity: 'blocking', message: '高危问题', suggestion: '修改' },
      { ruleId: 'typo', dimension: 'text', severity: 'unknown_severity', message: '未知级别', suggestion: '修改' },
    ]));
    expect(result.issues.map(issue => issue.severity)).toEqual(['high', 'high', 'high']);
    expect(result.issues.map(issue => issue.dimension)).toEqual(['compliance', 'text', 'text']);
    expect(result.unknownValueCount).toBe(2);
  });

  it('should count self-contradictory issues removed by the keyword filter', () => {
    const result = parseAuditResult('[{"dimension":"text","severity":"high","message":"经复核没有问题","suggestion":"无需修改"}]');
    expect(result.issues).toEqual([]);
    expect(result.filteredOutCount).toBe(1);
  });

  it('should treat valid JSON with a non-array root as failed', () => {
    const result = parseAuditResult('{"status":"done"}');
    expect(result.parseStatus).toBe('failed');
    expect(result.issues).toEqual([]);
    expect(result.rawResponse).toBe('{"status":"done"}');
  });

  it('should preserve per-rule coverage separately from the final issues array', () => {
    const result = parseAuditResult(JSON.stringify({
      coverage: [{ ruleId: 'typo', verdict: 'fail', evidence: '登陆为错别字' }, { ruleId: 'punctuation', verdict: 'pass', evidence: '未发现标点错误' }],
      issues: [{ ruleId: 'typo', dimension: 'text', severity: 'medium', excerpt: '登陆平台', message: '用词错误', suggestion: '改为登录' }],
    }));
    expect(result.coverage).toHaveLength(2);
    expect(result.coverage?.[1]).toEqual({ ruleId: 'punctuation', verdict: 'pass', evidence: '未发现标点错误' });
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].location).toBe('登陆平台');
  });

  it('should parse markdown-fenced JSON objects where issues precede coverage and handle malformed issue fields safely', () => {
    const fenced = '审核结果如下：\n```json\n{"issues":[{"ruleId":"typo","dimension":"text","severity":"high","location":{"p":1},"message":null,"suggestion":123},null],"coverage":[{"ruleId":"typo","verdict":"fail","evidence":"x"}]}\n```';
    const result = parseAuditResult(fenced);
    expect(result.parseStatus).toBe('ok');
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].location).toBe('[object Object]');
    expect(result.issues[0].suggestion).toBe('123');
    expect(result.issues[0].message).toBe('');
    expect(result.coverage).toHaveLength(1);
  });
});
