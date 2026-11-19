import { describe, expect, it, vi } from 'vitest';
import { runEditorialController, type EditorialModelPort, allowedActions } from '../editorialController';
import { createEditorialSession, hashText, ToolResultSchema, DEFAULT_RUN_BUDGET, type EditorialSession, type ToolResult } from '../editorialTypes';
import { prepareAuditOnlySession } from '../editorialAuditOnly';
import type { AuditRecord } from '@/types';
import { auditIssueId, updateIssueFeedback, withAuditIssueIds } from '../auditFeedback';
import { computeQuality } from '../analyticsQuality';
import { buildGoldenArticles } from '../goldenExport';
import { parseDraftArtifact } from '../editorialDocument';

const noSources = { search: vi.fn(async () => []), read: vi.fn(async () => undefined) };
const signal = () => new AbortController().signal;

function input(candidateBody?: string): EditorialSession {
  const session = createEditorialSession('audit-tool-test');
  const text = 'Write a public article.';
  session.evidence = [{ id: 'user', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm' }, context: { scenario: 'real' } }];
  if (candidateBody) session.candidate = parseDraftArtifact(JSON.stringify({ title: '读书会', bodyMarkdown: candidateBody }), { id: 'candidate', revision: 1 }).artifact;
  return session;
}

function planned(session: EditorialSession) {
  const evidence = session.evidence[0];
  const refs = [{ evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text }];
  return { factPatch: {}, taskPatch: { baseRevision: session.task.revision, refs, objective: 'Publish an article', intents: ['inform'], criteria: [{ id: 'body', origin: 'user', refs, severity: 'blocking', verification: 'deterministic', rule: { kind: 'length', min: 1, unit: 'visible_characters' } }] } };
}

const writeDraft = (bodyMarkdown: string) => JSON.stringify({ title: '读书会', bodyMarkdown });
const approve = JSON.stringify({ blocking: [], notes: [] });

describe('editorial audit tool', () => {
  it('lets decide select audit and feeds structured issues to the next decide and write', async () => {
    const session = input();
    const results: ToolResult[] = [];
    let decisions = 0;
    let writes = 0;
    const model: EditorialModelPort = async ({ stage, data }) => {
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') {
        decisions++;
        if (decisions === 1) return JSON.stringify({ tool: 'write', instructions: '写初稿', repairCriterionIds: [] });
        if (decisions === 2) return JSON.stringify({ tool: 'audit' });
        if (decisions === 3) {
          expect(data.audit).toMatchObject({ parseStatus: 'ok', issues: [{ ruleId: 'typo', excerpt: '登陆平台' }] });
          return JSON.stringify({ tool: 'write', instructions: '按审核意见修订', repairCriterionIds: [] });
        }
        return JSON.stringify({ tool: 'review' });
      }
      if (stage === 'write') {
        writes++;
        if (writes === 1) return writeDraft('请登陆平台报名。');
        expect(data.auditIssues).toEqual([expect.objectContaining({ ruleId: 'typo', excerpt: '登陆平台', suggestion: '改为登录' })]);
        return writeDraft('请登录平台报名。');
      }
      if (stage === 'audit') {
        expect(String(data.prompt)).toContain('请登陆平台报名。');
        return {
          content: JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'medium', location: '登陆平台', message: '用词错误', suggestion: '改为登录' }]),
          usage: { promptTokens: 20, completionTokens: 5, totalTokens: 25 }, latencyMs: 42, modelName: 'requested-model', responseModelName: 'actual-model',
        };
      }
      if (stage === 'review') return approve;
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources, onToolResult: result => results.push(result) });
    expect(outcome.type).toBe('draft');
    expect(outcome.session.candidate?.bodyMarkdown).toBe('请登录平台报名。');
    const audit = results.find(result => result.tool === 'audit');
    expect(audit?.audit).toMatchObject({ parseStatus: 'ok', usage: { totalTokens: 25 }, latencyMs: 42, modelName: 'requested-model', responseModelName: 'actual-model' });
    expect(() => ToolResultSchema.parse(audit)).not.toThrow();
    expect(outcome.session.lastRun?.modelCalls.find(call => call.stage === 'audit')).toMatchObject({ usage: { totalTokens: 25 }, latencyMs: 42, modelName: 'requested-model', responseModelName: 'actual-model' });
  });

  it('coordinates high-severity audit issues with the existing forced write repair', async () => {
    const session = input();
    let decisions = 0;
    let writes = 0;
    let audits = 0;
    const model: EditorialModelPort = async ({ stage, data }) => {
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') {
        decisions++;
        if (decisions === 1) return JSON.stringify({ tool: 'write', instructions: '写初稿', repairCriterionIds: [] });
        if (decisions === 2) return JSON.stringify({ tool: 'audit' });
        if (decisions === 3) return JSON.stringify({ tool: 'review' });
        return JSON.stringify({ tool: 'review' });
      }
      if (stage === 'write') {
        writes++;
        if (writes === 1) return writeDraft('请登陆平台报名。');
        expect(data.auditIssues).toEqual([expect.objectContaining({ severity: 'high', ruleId: 'typo' })]);
        return writeDraft('请登录平台报名。');
      }
      if (stage === 'audit') {
        audits++;
        return audits === 1
          ? JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'blocker', location: '登陆平台', message: '用词错误', suggestion: '改为登录' }])
          : '[]';
      }
      if (stage === 'review') return approve;
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources });
    expect(outcome.type).toBe('draft');
    expect(writes).toBe(2);
    expect(audits).toBe(2);
    expect(outcome.session.candidate?.bodyMarkdown).toBe('请登录平台报名。');
  });

  it('retries a format failure and accepts a degraded parse without creating a fake issue', async () => {
    const session = input();
    const results: ToolResult[] = [];
    let decisions = 0;
    let audits = 0;
    const model: EditorialModelPort = async ({ stage }) => {
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') {
        decisions++;
        if (decisions === 1) return JSON.stringify({ tool: 'write', instructions: '写初稿', repairCriterionIds: [] });
        if (decisions === 2) return JSON.stringify({ tool: 'audit' });
        return JSON.stringify({ tool: 'review' });
      }
      if (stage === 'write') return writeDraft('正文完整。');
      if (stage === 'audit') {
        audits++;
        return audits === 1 ? 'not json' : '[{"dimension":"text","severity":"low","message":"格式建议","suggestion":"改为"更清晰"的表达"}]';
      }
      if (stage === 'review') return approve;
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources, onToolResult: result => results.push(result) });
    expect(outcome.type).toBe('draft');
    expect(results.find(result => result.tool === 'audit')).toMatchObject({ code: 'audit_parse_failed', audit: { parseStatus: 'failed', issues: [] } });
    expect(results.filter(result => result.tool === 'audit')[1]).toMatchObject({ code: 'audit_recorded', audit: { parseStatus: 'degraded' } });
    expect(audits).toBe(2);
  });

  it('records filtered issues as a diagnostic instead of hiding them in a clean result', async () => {
    const session = input('正文可能有问题。');
    let decisions = 0;
    const model: EditorialModelPort = async ({ stage }) => {
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') return JSON.stringify(++decisions === 1 ? { tool: 'audit' } : { tool: 'review' });
      if (stage === 'audit') return JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', message: '经复核没有问题', suggestion: '无需修改' }]);
      if (stage === 'review') return approve;
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources });
    expect(outcome.type).toBe('draft');
    expect(outcome.session.agentDiagnostics?.some(item => item.code === 'audit_issues_filtered')).toBe(true);
  });

  it('keeps unresolved high-severity issues across changed drafts and blocks handoff after bounded re-audits', async () => {
    const session = input('请登陆平台报名。');
    let decisions = 0;
    let writes = 0;
    let audits = 0;
    const model: EditorialModelPort = async ({ stage }) => {
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') return JSON.stringify(++decisions === 1 ? { tool: 'audit' } : { tool: 'review' });
      if (stage === 'write') return writeDraft(`修订版 ${++writes} 仍请登陆平台报名。`);
      if (stage === 'audit') {
        audits++;
        return JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆平台', message: '仍未修正', suggestion: '改为登录' }]);
      }
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources });
    expect(outcome).toMatchObject({ type: 'incomplete', reason: 'audit_unresolved' });
    expect(writes).toBe(2);
    expect(audits).toBe(3);
  });

  it('stops instead of delivering after the bounded audit retries still fail parsing', async () => {
    const session = input('正文完整。');
    let decisions = 0;
    let audits = 0;
    const model: EditorialModelPort = async ({ stage }) => {
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') return JSON.stringify(++decisions === 1 ? { tool: 'audit' } : { tool: 'review' });
      if (stage === 'audit') { audits++; return 'not json'; }
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources });
    expect(outcome).toMatchObject({ type: 'incomplete', reason: 'audit_parse_failed' });
    expect(audits).toBe(3);
  });

  it('stops through the existing write budget gate when a blocking audit cannot be repaired', async () => {
    const session = input('请登陆平台报名。');
    let decisions = 0;
    const stages: string[] = [];
    const model: EditorialModelPort = async ({ stage }) => {
      stages.push(stage);
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') return JSON.stringify(++decisions === 1 ? { tool: 'audit' } : { tool: 'review' });
      if (stage === 'audit') return JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆平台', message: '用词错误', suggestion: '改为登录' }]);
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources, budget: { writes: 0 } });
    expect(outcome.type).toBe('incomplete');
    expect(outcome.session.lastRun?.stop?.code).toBe('write_budget_exhausted');
    expect(stages).not.toContain('write');
  });

  it('reports unresolved audit issues instead of no_progress when model budget is exhausted', async () => {
    const session = input('请登陆平台报名。');
    const model: EditorialModelPort = async ({ stage }) => {
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') return JSON.stringify({ tool: 'audit' });
      if (stage === 'audit') return JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆平台', message: '用词错误', suggestion: '改为登录' }]);
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources, budget: { modelCalls: 3 } });
    expect(outcome).toMatchObject({ type: 'incomplete', reason: 'audit_unresolved' });
    expect(outcome.session.lastRun?.stop?.code).toBe('audit_unresolved');
  });

  it('rejects audit without a candidate and stops a repeated unauthorized selection', async () => {
    const session = input();
    const results: ToolResult[] = [];
    const stages: string[] = [];
    const model: EditorialModelPort = async ({ stage }) => {
      stages.push(stage);
      if (stage === 'preflight') return JSON.stringify(planned(session));
      if (stage === 'decide') return JSON.stringify({ tool: 'audit' });
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources, onToolResult: result => results.push(result) });
    expect(outcome.type).toBe('incomplete');
    expect(outcome.session.lastRun?.stop?.code).toBe('no_progress');
    expect(stages).not.toContain('audit');
    expect(results.filter(result => result.tool === 'audit' && result.status === 'rejected')).toHaveLength(2);
  });

  it('locks audit_only to one persisted report with zero writes even for blocking issues', async () => {
    const session = input();
    prepareAuditOnlySession(session, '# 原稿标题\n请登陆平台报名。');
    const records: AuditRecord[] = [];
    const stages: string[] = [];
    const model: EditorialModelPort = async ({ stage }) => {
      stages.push(stage);
      if (stage === 'write') throw new Error('audit_only_write_attempt');
      if (stage === 'audit') return {
        content: JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'blocker', location: '登陆平台', message: '用词错误', suggestion: '改为登录' }]),
        usage: { promptTokens: 8, completionTokens: 2, totalTokens: 10 }, latencyMs: 42, modelName: 'audit-model', responseModelName: 'audit-model-v2',
      };
      throw new Error('fixture_error:' + stage);
    };
    const outcome = await runEditorialController({ session, model, signal: signal(), sources: noSources, onAuditRecord: async record => { records.push(record); } });
    expect(outcome.type).toBe('draft');
    expect(stages.filter(stage => stage === 'write')).toHaveLength(0);
    expect(outcome.session.candidate).toMatchObject({ origin: 'user', bodyMarkdown: '请登陆平台报名。' });
    expect(outcome.session.lastRun?.stop).toBeUndefined();
    expect(allowedActions(outcome.session, DEFAULT_RUN_BUDGET)).toEqual(['audit']);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ inputType: 'text', sessionId: session.sessionId, inputHash: session.candidate!.contentHash, latencyMs: 42, modelName: 'audit-model', usage: { totalTokens: 10 } });
    expect(records[0].promptHash).toMatch(/^[a-f0-9]{64}$/);
    expect(records[0].resultJson.issues[0]).toMatchObject({ ruleId: 'typo', severity: 'high', location: '登陆平台' });
    const compatible = { ...records[0], resultJson: { ...records[0].resultJson, issues: withAuditIssueIds(records[0].resultJson.issues) } };
    compatible.feedback = updateIssueFeedback({}, auditIssueId(compatible.resultJson.issues[0]), 'accepted');
    expect(computeQuality([compatible], [])).toMatchObject({ totalIssues: 1, markedIssues: 1, coverage: 1 });
    expect(buildGoldenArticles([compatible], [compatible.id])[0].expectedIssues).toEqual([{ ruleId: 'typo', severity: 'high', excerpt: '登陆平台', note: '用词错误' }]);
  });
});
