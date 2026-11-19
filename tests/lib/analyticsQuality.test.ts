import { describe, expect, it } from 'vitest';
import { computeQuality, computeCost, computeOnlineStability, comparePromptVariants } from '../../src/lib/analyticsQuality';
import { buildGoldenArticles } from '../../src/lib/goldenExport';
import type { AgentRunRow } from '../../src/lib/analytics';
import type { AuditIssue, AuditRecord } from '../../src/types';
import { auditIssueId } from '../../src/lib/auditFeedback';

const run = (sessionId: string, outcome: string, tokens: number, promptHash = 'p1'): AgentRunRow => ({
  run_id: `${sessionId}-${outcome}-${promptHash}-${tokens}`, session_id: sessionId, started_at: 1, ended_at: 2, outcome, trigger: 'user', stop_code: outcome === 'ready' ? null : 'audit_unresolved',
  input_hash: 'same-input', candidate_hash: 'candidate', prompt_hashes_json: promptHash, models_json: '["model-a"]', contract_version: 'v3', app_version: '0.1.1',
  total_tokens: tokens, latency_ms: tokens, write_count: 1, gate_block_count: outcome === 'ready' ? 0 : 1, rework_round: 1,
  report_json: JSON.stringify({ modelCalls: [{ usage: { promptTokens: tokens / 2, completionTokens: tokens / 2, totalTokens: tokens } }] }),
});
const issue = (ruleId = 'typo', message = '错别'): AuditIssue => ({ ruleId, dimension: 'text', severity: 'high', message, suggestion: '改', location: message });
const audit = (id: string, issues: AuditIssue[], feedback: AuditRecord['feedback'], inputHash = 'input-a'): AuditRecord => ({
  id, inputType: 'text', inputContent: '含错别原文', resultJson: { issues, parseStatus: 'ok' }, usage: { promptTokens: 5, completionTokens: 5, totalTokens: 10 },
  latencyMs: 200, modelName: 'model-a', feedback, sessionId: 'delivered', inputHash, promptHash: 'prompt-a', createdAt: 1,
});

describe('analytics quality and online export', () => {
  it('should calculate coverage, reason codes, all-run delivery cost, stability and prompt groups', () => {
    const current = issue();
    const audits = [
      audit('a', [current, issue('punctuation', '标点')], { [auditIssueId(current)]: { status: 'rejected', reasonCode: 'false_positive' }, orphan: { status: 'accepted' } }),
      audit('b', [current], { [auditIssueId(current)]: { status: 'accepted' } }),
    ];
    const runs = [run('delivered', 'ready', 100), run('delivered', 'stopped', 50)];
    const quality = computeQuality(audits, runs);
    expect(quality.coverage).toBe(2 / 3);
    expect(quality.reasonCodes.false_positive).toBe(1);
    const cost = computeCost(runs, audits, new Set(['delivered']), { inputPer1k: 0.01, outputPer1k: 0.02 });
    expect(cost.perDeliveryTokens).toBe(170);
    expect(cost.amount).toBeGreaterThan(0);
    expect(cost.p95LatencyMs).toBe(200);
    expect(computeOnlineStability([audits[0]]).averageJaccard).toBeNull();
    expect(computeOnlineStability(audits).groups).toBe(1);
    expect(computeOnlineStability(audits).averageJaccard).toBe(0.5);
    const comparison = comparePromptVariants([
      run('delivered', 'ready', 100, 'p1'), run('delivered', 'ready', 100, 'p1'), run('delivered', 'ready', 100, 'p1'), run('delivered', 'stopped', 50, 'p2'),
    ]);
    expect(comparison).toHaveLength(1);
    expect(comparison[0].variants).toHaveLength(2);
    expect(comparison[0].insufficient).toBe(true);
  });

  it('should price each model and delivery from actual input and output token composition', () => {
    const modelRun = {
      ...run('delivered', 'ready', 100),
      report_json: JSON.stringify({ modelCalls: [{ modelName: 'model-b', usage: { promptTokens: 100, completionTokens: 0, totalTokens: 100 } }] }),
    };
    const outputAudit = {
      ...audit('output', [], {}),
      modelName: 'model-a',
      usage: { promptTokens: 0, completionTokens: 100, totalTokens: 100 },
    };
    const secondRun = { ...modelRun, run_id: 'second', session_id: 'second' };
    const cost = computeCost([modelRun, secondRun], [outputAudit], new Set(['delivered', 'second']), { inputPer1k: 0.01, outputPer1k: 0.02 });
    expect(cost.perDeliveryAmount).toBe(0.002);
    expect(Object.fromEntries(cost.perModel.map(item => [item.model, item.amount]))).toEqual({ 'model-b': 0.002, 'model-a': 0.002 });
  });

  it('should validate excerpts, deduplicate online labels, and never mutate seed data', () => {
    const current = issue();
    const accepted = audit('a', [current], { [auditIssueId(current)]: { status: 'accepted' } });
    const duplicate = { ...accepted, id: 'b' };
    const seed = [{ id: 'seed', text: '原种子', expectedIssues: [] }];
    const exported = buildGoldenArticles([accepted, duplicate], ['a', 'b']);
    expect(exported).toHaveLength(1);
    expect(exported[0].expectedIssues).toHaveLength(1);
    expect(seed).toEqual([{ id: 'seed', text: '原种子', expectedIssues: [] }]);
    const invalid = issue('typo', '不是原文');
    expect(() => buildGoldenArticles([audit('bad', [invalid], { [auditIssueId(invalid)]: { status: 'accepted' } })], ['bad'])).toThrow('excerpt');
    const unassigned = issue(null);
    const mixed = audit('mixed', [unassigned, current], { [auditIssueId(unassigned)]: { status: 'accepted' }, [auditIssueId(current)]: { status: 'accepted' } });
    const warnings: string[] = [];
    const mixedExport = buildGoldenArticles([mixed], ['mixed'], warnings);
    expect(mixedExport[0].expectedIssues).toHaveLength(1);
    expect(mixedExport[0].expectedIssues[0].ruleId).toBe('typo');
    expect(warnings).toHaveLength(1);
  });
});
