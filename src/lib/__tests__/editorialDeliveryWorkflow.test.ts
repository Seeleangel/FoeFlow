import { expect, it } from 'vitest';
import { runEditorialController, type EditorialModelPort } from '../editorialController';
import type { SourcePort } from '../editorialSources';
import { hashText, type AuditToolResult, type EditorialSession } from '../editorialTypes';
import { parseDraftArtifact } from '../editorialDocument';
import { uiReady } from './editorialUiFixture';

function bareSession(text = '我想写春季读书会文章'): EditorialSession {
  const s = uiReady();
  delete s.candidate; delete s.review; delete s.layout; delete s.gate; delete s.committed;
  s.task.readerAction = undefined; s.task.requirements = []; s.task.intents = ['inform']; s.phase = 'planning';
  const evidence = s.evidence[0]; evidence.text = text; evidence.contentHash = hashText(text); evidence.provenance.messageId = 'm1';
  s.task.criteria[0].refs = [{ evidenceId: evidence.id, revision: 1, start: 0, end: text.length, quote: text }];
  s.task.coverage = { status: 'validated', refs: [{ evidenceId: evidence.id, revision: 1, start: 0, end: text.length, quote: text }] };
  return s;
}
function candidateSession(): EditorialSession {
  const s = uiReady(); delete s.review; delete s.layout; delete s.gate; delete s.committed;
  s.candidate = parseDraftArtifact(JSON.stringify({ title: '春季读书会', bodyMarkdown: '请登陆平台报名。' }), { id: 'candidate', revision: 1 }).artifact;
  s.phase = 'writing'; return s;
}
const signal = () => new AbortController().signal;

it('one-line brief asks once for audience and facts, then writes only after explicit fiction permission', async () => {
  const stages: string[] = [];
  const model: EditorialModelPort = async request => {
    stages.push(request.stage);
    if (request.stage === 'preflight') return { content: JSON.stringify({ factPatch: {} }) };
    if (request.stage === 'decide') {
      const data = request.data as { allowedActions: string[]; gaps: { id: string }[] };
      return { content: JSON.stringify(data.allowedActions.includes('write') ? { tool: 'write', instructions: '写稿', repairCriterionIds: [] } : { tool: 'ask', gapIds: data.gaps.map(gap => gap.id) }) };
    }
    if (request.stage === 'write') return { content: JSON.stringify({ title: '示例活动', bodyMarkdown: '这是明确授权虚构的示例正文。' }) };
    throw new Error('unexpected_' + request.stage);
  };
  const first = await runEditorialController({ session: bareSession(), model, signal: signal(), workflow: 'authoring', runId: 'gate-1' });
  expect(first.type).toBe('question');
  if (first.type !== 'question') return;
  expect(first.question.items.map(item => item.subject)).toEqual(['目标读者与使用场景', '事实素材（时间、地点、人物、数据、报名方式等）']);
  const facts = first.question.items.find(item => item.subject.startsWith('事实素材'))!;
  expect(facts.options).toEqual(['我补充', '用工作台已有素材', '允许虚构']);
  expect(stages).not.toContain('write');
  const batch = first.session.questionBatches!.find(item => item.status === 'active')!;
  const option = batch.items.find(item => item.gapId === facts.gapId)!.options!.find(item => item.label === '允许虚构')!;
  const audienceGapId = batch.items.find(item => item.subject === '目标读者与使用场景')!.gapId;
  const text = '[卡片提交记录]\n目标读者与使用场景：教师，公众号阅读\n事实素材：允许虚构';
  first.session.evidence.push({ id: 'reply', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'reply', replyToBatchId: batch.id, slots: [{ gapId: audienceGapId, value: '教师，公众号阅读' }, { gapId: facts.gapId, optionId: option.id, choice: 'grant' }] }, context: { scenario: 'real' } });
  const second = await runEditorialController({ session: first.session, model, signal: signal(), workflow: 'authoring', runId: 'gate-2' });
  expect(second.type).toBe('draft');
  expect(second.session.candidate?.bodyMarkdown).toContain('授权虚构');
  expect(second.session.task.intents).toContain('example');
  expect(second.session.gapDecisions?.some(decision => decision.note === '编辑明确允许虚构事实素材')).toBe(true);
  expect(stages.filter(stage => stage === 'write')).toHaveLength(1);
  expect(stages).not.toContain('audit'); expect(stages).not.toContain('layout');
});

it('explicit direct-write instruction bypasses clarification without granting fiction permission', async () => {
  const stages: string[] = [];
  const model: EditorialModelPort = async request => {
    stages.push(request.stage);
    if (request.stage === 'preflight') return { content: JSON.stringify({ factPatch: {} }) };
    if (request.stage === 'decide') return { content: JSON.stringify({ tool: 'write', instructions: '写稿', repairCriterionIds: [] }) };
    if (request.stage === 'write') return { content: JSON.stringify({ title: '春季读书会', bodyMarkdown: '读书会信息请关注后续通知。' }) };
    throw new Error('unexpected_' + request.stage);
  };
  const outcome = await runEditorialController({ session: bareSession('别问了直接写春季读书会'), model, signal: signal(), workflow: 'authoring' });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.task.intents).not.toContain('example');
  expect(stages).not.toContain('audit'); expect(stages).not.toContain('layout');
});

function deliveryModel(auditBodies: string[], stages: string[]): EditorialModelPort {
  let auditIndex = 0;
  return async request => {
    stages.push(request.stage);
    if (request.stage === 'preflight') return { content: JSON.stringify({ factPatch: {} }) };
    if (request.stage === 'decide') {
      const allowed = request.data.allowedActions as string[];
      const tool = ['review', 'layout', 'submit', 'write'].find(action => allowed.includes(action)) ?? allowed[0];
      return { content: JSON.stringify({ tool, instructions: '修复高危问题', repairCriterionIds: [] }) };
    }
    if (request.stage === 'audit') return { content: auditBodies[Math.min(auditIndex++, auditBodies.length - 1)] };
    if (request.stage === 'review') return { content: JSON.stringify({ blocking: [], notes: [] }) };
    if (request.stage === 'write') return { content: JSON.stringify({ title: '春季读书会', bodyMarkdown: '请登录平台报名。' }) };
    if (request.stage === 'layout') {
      const doc = (request.data as { document: { title: string; blocks: { id: string; text: string }[] } }).document;
      return { content: `<article><h1>${doc.title}</h1>${doc.blocks.map(block => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>` };
    }
    throw new Error('unexpected_' + request.stage);
  };
}
const highAudit = JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '用词错误', suggestion: '改为登录' }]);
function seed(session: EditorialSession, result: AuditToolResult) { return { contentHash: session.candidate!.contentHash, result }; }

it('confirmation audits and lays out exactly once after a clean audit', async () => {
  const stages: string[] = [];
  const outcome = await runEditorialController({ session: candidateSession(), model: deliveryModel(['[]'], stages), signal: signal(), workflow: 'delivery' });
  expect(outcome.type).toBe('draft'); expect(outcome.session.phase).toBe('pending_confirmation');
  expect(stages.filter(stage => stage === 'audit')).toHaveLength(1);
  expect(stages.filter(stage => stage === 'layout')).toHaveLength(1);
});

it('high-risk repair re-audits the revised candidate before layout', async () => {
  const stages: string[] = []; const model = deliveryModel([highAudit, '[]'], stages);
  const first = await runEditorialController({ session: candidateSession(), model, signal: signal(), workflow: 'delivery', runId: 'high-1' });
  expect(first.session.layout).toBeUndefined();
  const auditResult: AuditToolResult = { parseStatus: 'ok', issues: [{ ruleId: 'typo', severity: 'high', excerpt: '登陆', message: '用词错误', suggestion: '改为登录' }], filteredOutCount: 0, usage: null, latencyMs: 1, modelName: 'mock', responseModelName: null };
  const repaired = await runEditorialController({ session: first.session, model, signal: signal(), workflow: 'delivery', auditSeed: seed(first.session, auditResult), runId: 'high-2' });
  expect(repaired.session.candidate?.bodyMarkdown).toContain('登录');
  expect(repaired.session.layout).toBeDefined();
  expect(stages.filter(stage => stage === 'audit')).toHaveLength(2);
  expect(stages.filter(stage => stage === 'layout')).toHaveLength(1);
});

it('explicit human waiver is recorded and skips repeated audit before delivery', async () => {
  const stages: string[] = []; const model = deliveryModel([highAudit], stages);
  const first = await runEditorialController({ session: candidateSession(), model, signal: signal(), workflow: 'delivery', runId: 'waive-1' });
  const auditResult: AuditToolResult = { parseStatus: 'ok', issues: [{ ruleId: 'typo', severity: 'high', excerpt: '登陆', message: '用词错误', suggestion: '改为登录' }], filteredOutCount: 0, usage: null, latencyMs: 1, modelName: 'mock', responseModelName: null };
  const waived = await runEditorialController({ session: first.session, model, signal: signal(), workflow: 'delivery', auditSeed: seed(first.session, auditResult), auditWaiver: { reason: '编辑人工豁免并确认' }, runId: 'waive-2' });
  expect(waived.session.layout).toBeDefined();
  expect(waived.session.candidate?.bodyMarkdown).toBe(first.session.candidate?.bodyMarkdown);
  expect(waived.session.lastRun?.agentDiagnostics.some(item => item.code === 'audit_high_waived')).toBe(true);
  expect(stages.filter(stage => stage === 'audit')).toHaveLength(1);
  expect(stages.filter(stage => stage === 'layout')).toHaveLength(1);
});

it('authoring no-progress fallback never runs review or layout', async () => {
  const stages: string[] = [];
  const model: EditorialModelPort = async request => {
    stages.push(request.stage);
    if (request.stage === 'preflight') return { content: JSON.stringify({ factPatch: {} }) };
    if (request.stage === 'decide') return { content: JSON.stringify({ tool: 'submit' }) };
    throw new Error('unexpected_' + request.stage);
  };
  const session = candidateSession();
  const intent = '先审一下';
  session.evidence.push({ id: 'audit-intent', revision: 1, text: intent, contentHash: hashText(intent), kind: 'editor_message', provenance: {}, context: { scenario: 'real' } });
  const outcome = await runEditorialController({ session, model, signal: signal(), workflow: 'authoring' });
  expect(outcome.type).toBe('incomplete');
  expect(stages).not.toContain('review'); expect(stages).not.toContain('layout');
});

async function clarificationWithOptions() {
  const model: EditorialModelPort = async request => {
    if (request.stage === 'preflight') return { content: JSON.stringify({ factPatch: {} }) };
    if (request.stage === 'decide') return { content: JSON.stringify({ tool: 'ask', gapIds: (request.data.gaps as { id: string }[]).map(gap => gap.id) }) };
    throw new Error('unexpected_' + request.stage);
  };
  const outcome = await runEditorialController({ session: bareSession(), model, signal: signal(), workflow: 'authoring', runId: 'library-gate' });
  if (outcome.type !== 'question') throw new Error('clarification_expected');
  return outcome;
}
function withLibraryChoice(session: EditorialSession): EditorialSession {
  const batch = session.questionBatches!.find(item => item.status === 'active')!;
  const facts = batch.items.find(item => item.options?.some(option => option.label === '用工作台已有素材'))!;
  const audience = batch.items.find(item => item.subject === '目标读者与使用场景')!;
  const option = facts.options!.find(item => item.label === '用工作台已有素材')!;
  const text = '[卡片提交记录]\n目标读者与使用场景：教师，公众号阅读\n事实素材：用工作台已有素材';
  session.evidence.push({ id: 'library-reply', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'library-reply', replyToBatchId: batch.id, slots: [{ gapId: audience.gapId, value: '教师，公众号阅读' }, { gapId: facts.gapId, optionId: option.id, choice: 'supply' }] }, context: { scenario: 'real' } });
  return session;
}

it('empty library returns to clarification without a receipt or write', async () => {
  const first = await clarificationWithOptions();
  const sources: SourcePort = { search: async () => [], read: async () => { throw new Error('must_not_read'); } };
  const stages: string[] = [];
  const model: EditorialModelPort = async request => {
    stages.push(request.stage);
    if (request.stage === 'decide') return { content: JSON.stringify({ tool: 'write', instructions: '尝试绕过', repairCriterionIds: [] }) };
    if (request.stage === 'write') return { content: JSON.stringify({ title: '不应生成', bodyMarkdown: '不应生成' }) };
    throw new Error('unexpected_' + request.stage);
  };
  const outcome = await runEditorialController({ session: withLibraryChoice(first.session), model, sources, signal: signal(), workflow: 'authoring', runId: 'library-empty' });
  expect(outcome.type).toBe('question');
  if (outcome.type === 'question') expect(outcome.notice).toContain('工作台没有相关内容');
  expect(outcome.session.activeBatchId).toBeDefined();
  expect(outcome.session.readReceipts).toHaveLength(0);
  expect(stages).not.toContain('write');
});

it('library material requires real read and consumption before writing', async () => {
  const first = await clarificationWithOptions();
  const text = '活动时间12月1日，地点知行楼。';
  const sources: SourcePort = {
    search: async () => [{ documentId: 'doc1', title: '春季读书会安排' }],
    read: async id => id === 'doc1' ? { documentId: id, title: '春季读书会安排', text, complete: true } : undefined,
  };
  const model: EditorialModelPort = async request => {
    if (request.stage === 'extract') {
      const evidenceId = 'source-' + hashText('doc1').slice(0, 24);
      const refs = [{ evidenceId, revision: 1, start: 0, end: text.length, quote: text }];
      return { content: JSON.stringify({ factPatch: { scopes: [{ id: 'event', kind: 'event', label: '读书会', anchors: refs, qualifiers: [], identity: 'aligned' }], claims: [{ id: 'lib-fact', selector: { scopeId: 'event', predicate: 'time' }, value: '12月1日', refs, epistemic: 'supported', visibility: 'public', statusBasis: refs }] } }) };
    }
    if (request.stage === 'decide') return { content: JSON.stringify({ tool: 'write', instructions: '使用已读素材', repairCriterionIds: [] }) };
    if (request.stage === 'write') return { content: JSON.stringify({ title: '春季读书会', bodyMarkdown: '活动于12月1日在知行楼举行。' }) };
    throw new Error('unexpected_' + request.stage);
  };
  const outcome = await runEditorialController({ session: withLibraryChoice(first.session), model, sources, signal: signal(), workflow: 'authoring', runId: 'library-ready' });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.readReceipts).toHaveLength(1);
  expect(outcome.session.readReceipts[0].documentId).toBe('doc1');
  expect(outcome.session.claims.some(claim => claim.id === 'lib-fact' && claim.epistemic === 'supported')).toBe(true);
});
