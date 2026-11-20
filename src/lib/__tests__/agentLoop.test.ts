import { expect, it } from 'vitest';
import { runAgentLoop } from '../agentLoop';
import type { StreamChatRequest, StreamChatResult, StreamToolCall } from '../streamChat';
import { uiReady } from './editorialUiFixture';
import { parseDraftArtifact } from '../editorialDocument';
import type { EditorialSession } from '../editorialTypes';
import { createEditorialSession, hashText } from '../editorialTypes';

const signal = () => new AbortController().signal;
function result(text: string, toolCalls: StreamToolCall[] = []): StreamChatResult {
  return { callId: 'mock', text, toolCalls, usage: null, latencyMs: 4, firstTokenMs: 1, finishReason: toolCalls.length ? 'tool_calls' : 'stop', modelName: 'mock' };
}
function call(name: string, args: Record<string, unknown>): StreamToolCall { return { index: 0, id: name, name, arguments: JSON.stringify(args), parsedArguments: args, status: 'ready' }; }
async function executeResult(request: StreamChatRequest, value: StreamChatResult): Promise<StreamChatResult> {
  for (const call of value.toolCalls) await request.executeTool?.(call);
  return value;
}
function candidateSession(): EditorialSession {
  const s = uiReady(); delete s.review; delete s.layout; delete s.gate; delete s.committed;
  s.candidate = parseDraftArtifact(JSON.stringify({ title: '春季读书会', bodyMarkdown: '请登陆平台报名。' }), { id: 'candidate', revision: 1 }).artifact;
  s.phase = 'writing'; return s;
}
function bareSession(): EditorialSession {
  const s = candidateSession(); delete s.candidate; delete s.review; delete s.layout; delete s.gate;
  s.task.readerAction = undefined; s.task.requirements = []; s.phase = 'planning'; return s;
}

it('supports natural-language chat with streaming but never promotes chat text to candidate', async () => {
  const session = bareSession();
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => {
    request.onEvent?.([{ type: 'text', text: '你好' }]);
    return result('你好');
  } });
  expect(outcome.type).toBe('incomplete');
  expect(outcome.session.candidate).toBeUndefined();
  expect(outcome.session.lastRun?.timeline?.some(event => event.type === 'text.delta')).toBe(true);
  expect(outcome.session.lastRun?.modelCalls[0].protocol).toBe('sse');
});

it('rejects write when facts are missing and leaves candidate and output locked', async () => {
  const session = bareSession();
  let calls = 0;
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => {
    calls++;
    return calls === 1 ? executeResult(request, result('', [call('write', { title: '虚构正文', bodyMarkdown: '未经批准的正文' })])) : result('还缺素材');
  } });
  expect(outcome.session.candidate).toBeUndefined();
  expect(outcome.session.lastRun?.timeline?.some(event => event.type === 'tool.end' && (event.payload as { result?: { code?: string } }).result?.code === 'blocking_gaps')).toBe(true);
});

it('rejects forged write in audit-only mode', async () => {
  const session = candidateSession(); session.mode = 'audit_only';
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => executeResult(request, result('', [call('write', { title: '越权', bodyMarkdown: '越权' })])) });
  expect(outcome.session.lastRun?.timeline?.some(event => event.type === 'tool.end' && (event.payload as { result?: { code?: string } }).result?.code === 'mode_forbidden')).toBe(true);
  expect(outcome.session.candidate?.bodyMarkdown).toBe('请登陆平台报名。');
});

it('runs a clean delivery once and records ordered timeline', async () => {
  let generic = 0, audits = 0, layouts = 0;
  const outcome = await runAgentLoop({ session: candidateSession(), signal: signal(), workflow: 'delivery', stream: async request => {
    const system = request.messages[0].content;
    if (system.includes('教育类公众号推文审核专家')) { audits++; return result('[]'); }
    if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
    if (system.includes('公众号 HTML 排版器')) {
      layouts++;
      const doc = JSON.parse(request.messages[1].content).document;
      return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
    }
    generic++;
    return generic === 1 ? executeResult(request, result('', [call('review', {})])) : generic === 2 ? executeResult(request, result('', [call('layout', {})])) : result('已完成');
  } });
  expect(outcome.type).toBe('draft'); expect(outcome.session.phase).toBe('pending_confirmation');
  expect(audits).toBe(1); expect(layouts).toBe(1);
  expect(outcome.session.lastRun?.writeMetricVersion).toBe('tool_result_v1');
  const types = outcome.session.lastRun?.timeline?.map(event => event.type);
  expect(types).toContain('tool.start'); expect(types).toContain('tool.end'); expect(types?.[types.length - 1]).toBe('run.end');
});

it('stops high-risk delivery before layout', async () => {
  let layouts = 0;
  const outcome = await runAgentLoop({ session: candidateSession(), signal: signal(), workflow: 'delivery', stream: async request => {
    const system = request.messages[0].content;
    if (system.includes('教育类公众号推文审核专家')) return result(JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }]));
    if (system.includes('公众号 HTML 排版器')) { layouts++; return result('<article></article>'); }
    return result('高危待处理');
  } });
  expect(outcome.type).toBe('draft'); expect(outcome.session.layout).toBeUndefined(); expect(layouts).toBe(0);
});

it('initializes a minimal task for a fresh direct-write session', async () => {
  const session = createEditorialSession('fresh'), text = '别问了直接写春季读书会';
  session.evidence.push({ id: 'm', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm' }, context: { scenario: 'real' } });
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => executeResult(request, result('', [call('write', { title: '春季读书会', bodyMarkdown: '正文。' })])) });
  expect(outcome.session.candidate?.title).toBe('春季读书会');
});

it('repairs a high-risk candidate and re-audits before layout', async () => {
  const first = candidateSession(); let audits = 0, layouts = 0, generic = 0;
  const stream = async (request: StreamChatRequest) => {
    const system = request.messages[0].content;
    if (system.includes('教育类公众号推文审核专家')) { audits++; return result(audits === 1 ? JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }]) : '[]'); }
    if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
    if (system.includes('公众号 HTML 排版器')) {
      layouts++;
      const doc = JSON.parse(request.messages[1].content).document;
      return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
    }
    generic++;
    return generic === 1 ? executeResult(request, result('', [call('write', { title: '春季读书会', bodyMarkdown: '请登录平台报名。' })])) : generic === 2 ? executeResult(request, result('', [call('audit', {})])) : generic === 3 ? executeResult(request, result('', [call('review', {})])) : generic === 4 ? executeResult(request, result('', [call('layout', {})])) : result('已完成');
  };
  const high = await runAgentLoop({ session: first, signal: signal(), workflow: 'delivery', stream });
  const repaired = await runAgentLoop({ session: high.session, signal: signal(), workflow: 'delivery', auditSeed: { contentHash: first.candidate!.contentHash, result: { parseStatus: 'ok', issues: [{ ruleId: 'typo', severity: 'high', excerpt: '登陆', message: '错词', suggestion: '登录' }], filteredOutCount: 0, usage: null, latencyMs: 1, modelName: 'mock', responseModelName: null } }, stream });
  expect(repaired.session.candidate?.bodyMarkdown).toContain('登录'); expect(repaired.session.layout).toBeDefined();
  expect(audits).toBe(2); expect(layouts).toBe(1);
});

it('allows an explicit audit waiver without a second audit', async () => {
  const first = candidateSession(); let audits = 0, layouts = 0, generic = 0;
  const stream = async (request: StreamChatRequest) => {
    const system = request.messages[0].content;
    if (system.includes('教育类公众号推文审核专家')) { audits++; return result(JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }])); }
    if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
    if (system.includes('公众号 HTML 排版器')) {
      layouts++;
      const doc = JSON.parse(request.messages[1].content).document;
      return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
    }
    generic++;
    return generic === 1 ? executeResult(request, result('', [call('review', {})])) : generic === 2 ? executeResult(request, result('', [call('layout', {})])) : result('已完成');
  };
  const high = await runAgentLoop({ session: first, signal: signal(), workflow: 'delivery', stream });
  const waived = await runAgentLoop({ session: high.session, signal: signal(), workflow: 'delivery', auditSeed: { contentHash: first.candidate!.contentHash, result: { parseStatus: 'ok', issues: [{ ruleId: 'typo', severity: 'high', excerpt: '登陆', message: '错词', suggestion: '登录' }], filteredOutCount: 0, usage: null, latencyMs: 1, modelName: 'mock', responseModelName: null } }, auditWaiver: { reason: '编辑人工豁免' }, stream });
  expect(waived.session.layout).toBeDefined(); expect(waived.session.lastRun?.agentDiagnostics.some(item => item.code === 'audit_high_waived')).toBe(true);
  expect(audits).toBe(1); expect(layouts).toBe(1);
});

it('rejects failed audit parsing in audit-only mode instead of confirming', async () => {
  const session = candidateSession(); session.mode = 'audit_only';
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => executeResult(request, result('not-json', [call('audit', {})])) });
  expect(outcome.type).toBe('incomplete');
  expect(outcome.type === 'incomplete' && outcome.reason).toBe('audit_parse_failed');
  expect(outcome.session.phase).not.toBe('pending_confirmation');
});

it('rejects write after an audit waiver and preserves the accepted candidate', async () => {
  const first = candidateSession();
  const high = await runAgentLoop({ session: first, signal: signal(), workflow: 'delivery', stream: async request => {
    if (request.messages[0].content.includes('教育类公众号推文审核专家')) return result(JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }]));
    return result('高危');
  } });
  const waived = await runAgentLoop({ session: high.session, signal: signal(), workflow: 'delivery', auditSeed: { contentHash: first.candidate!.contentHash, result: { parseStatus: 'ok', issues: [{ ruleId: 'typo', severity: 'high', excerpt: '登陆', message: '错词', suggestion: '登录' }], filteredOutCount: 0, usage: null, latencyMs: 1, modelName: 'mock', responseModelName: null } }, auditWaiver: { reason: '编辑人工豁免' }, stream: async request => executeResult(request, result('', [call('write', { title: '越权改写', bodyMarkdown: '越权改写' })])) });
  expect(waived.session.candidate?.bodyMarkdown).toBe(first.candidate?.bodyMarkdown);
  expect(waived.session.lastRun?.timeline?.some(event => event.type === 'tool.end' && (event.payload as { result?: { code?: string } }).result?.code === 'audit_waiver_locked')).toBe(true);
});

it('bounds model context to projection and recent truncated messages', async () => {
  const session = bareSession();
  session.evidence.unshift({ id: 'private', revision: 1, text: 'PRIVATE-FULL-HISTORY', contentHash: 'x', kind: 'editor_message', provenance: {}, context: { scenario: 'real' } });
  let requestText = '';
  await runAgentLoop({ session, signal: signal(), stream: async request => { requestText = JSON.stringify(request.messages); return result('ok'); } });
  expect(requestText).not.toContain('PRIVATE-FULL-HISTORY');
  expect(requestText.length).toBeLessThan(12000);
});
