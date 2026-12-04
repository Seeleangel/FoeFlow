import { expect, it } from 'vitest';
import { runAgentLoop } from '../agentLoop';
import { collectLayoutInstructions, explicitLayoutRequest, registeredToolNames } from '../agentExecutor';
import type { StreamChatRequest, StreamChatResult, StreamToolCall } from '../streamChat';
import { uiReady } from './editorialUiFixture';
import { parseDraftArtifact } from '../editorialDocument';
import { makePublicDocument } from '../editorialOutput';
import type { EditorialSession } from '../editorialTypes';
import { createEditorialSession, hashText } from '../editorialTypes';
import { prepareAuditOnlySession } from '../editorialAuditOnly';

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
    const system = String(request.messages[0].content);
    if (system.includes('教育类公众号推文审核专家')) { audits++; return result('[]'); }
    if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
    if (system.includes('公众号 HTML 排版器')) {
      layouts++;
      const doc = JSON.parse(String(request.messages[1].content)).document;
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
    const system = String(request.messages[0].content);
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
    const system = String(request.messages[0].content);
    if (system.includes('教育类公众号推文审核专家')) { audits++; return result(audits === 1 ? JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }]) : '[]'); }
    if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
    if (system.includes('公众号 HTML 排版器')) {
      layouts++;
      const doc = JSON.parse(String(request.messages[1].content)).document;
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
    const system = String(request.messages[0].content);
    if (system.includes('教育类公众号推文审核专家')) { audits++; return result(JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }])); }
    if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
    if (system.includes('公众号 HTML 排版器')) {
      layouts++;
      const doc = JSON.parse(String(request.messages[1].content)).document;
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
    if (String(request.messages[0].content).includes('教育类公众号推文审核专家')) return result(JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }]));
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

it('preserves assistant tool_calls before tool role tool_call_id in subsequent turns', async () => {
  const session = candidateSession();
  const seenMessages: StreamChatRequest['messages'][] = [];
  let turn = 0;
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => {
    seenMessages.push(request.messages);
    turn++;
    return turn === 1
      ? executeResult(request, result('', [call('search', { query: '读书会' })]))
      : result('检索完成');
  } });
  expect(outcome.type).toBe('draft');
  expect(outcome.assistantMessage).toBe('检索完成');
  const secondTurn = seenMessages[1];
  const assistantIdx = secondTurn.findIndex(m => m.role === 'assistant');
  const toolIdx = secondTurn.findIndex(m => m.role === 'tool');
  expect(assistantIdx).toBeGreaterThan(-1);
  expect(toolIdx).toBe(assistantIdx + 1);
  expect(secondTurn[assistantIdx].tool_calls?.[0]).toMatchObject({ id: 'search', type: 'function', function: { name: 'search' } });
  expect(secondTurn[toolIdx].tool_call_id).toBe('search');
});

it('auto-opens a question batch when write is blocked by blocking_gaps', async () => {
  const session = bareSession();
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => {
    return executeResult(request, result('', [call('write', { title: '虚构', bodyMarkdown: '正文' })]));
  } });
  expect(outcome.type).toBe('question');
  if (outcome.type === 'question') {
    expect(outcome.question.items.length).toBeGreaterThan(0);
  }
});

it('does not inject intake blocking gaps before the first turn on a fresh greeting', async () => {
  const session = createEditorialSession('greeting');
  session.evidence.push({ id: 'm1', revision: 1, text: '你好', contentHash: hashText('你好'), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  let seenUserContent = '';
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => {
    seenUserContent = String(request.messages[1].content);
    return result('你好！我是 FoeFlow 创作 Agent，可以帮你写推文、审校和排版。');
  } });
  expect(seenUserContent).toBe('你好');
  expect(outcome.session.gaps.filter(gap => gap.blocking)).toEqual([]);
  expect(outcome.type).toBe('incomplete');
  expect(outcome.assistantMessage).toContain('你好');
});

it('gates intake requirements and falls back to derived open askable gaps when ask({}) is called', async () => {
  const session = createEditorialSession('ask-empty');
  session.evidence.push({ id: 'm1', revision: 1, text: '帮我写一篇迎新推文', contentHash: hashText('帮我写一篇迎新推文'), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  const outcome = await runAgentLoop({ session, signal: signal(), stream: async request => executeResult(request, result('', [call('ask', {})])) });
  expect(outcome.type).toBe('question');
  if (outcome.type === 'question') {
    expect(outcome.question.items.length).toBeGreaterThanOrEqual(2);
  }
});

it('exposes and executes layout tool in authoring workflow when user explicitly asks for layout', async () => {
  const session = candidateSession();
  const text = '就用这篇稿件生成一个风格简约的排版';
  session.evidence.push({ id: 'm-layout', revision: 2, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm-layout' }, context: { scenario: 'real' } });
  let sawLayoutTool = false;
  let generic = 0;
  const outcome = await runAgentLoop({ session, signal: signal(), workflow: 'authoring', stream: async request => {
    const system = String(request.messages[0].content);
    if (system.includes('公众号 HTML 排版器')) {
      const doc = JSON.parse(String(request.messages[1].content)).document;
      return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
    }
    generic++;
    if (generic === 1) {
      sawLayoutTool = !!request.tools?.some(t => t.function.name === 'layout');
      return executeResult(request, result('', [call('layout', { style: '风格简约' })]));
    }
    return result('已为你生成简约风格排版，请查看右侧预览。');
  } });
  expect(sawLayoutTool).toBe(true);
  expect(outcome.type).toBe('draft');
  expect(outcome.session.layout).toBeDefined();
});

it('exposes audit tool in authoring workflow when user asks to audit an existing candidate without overwriting it', async () => {
  const session = candidateSession();
  const originalBody = session.candidate!.bodyMarkdown;
  const text = '审核这篇稿件';
  session.evidence.push({ id: 'm-audit', revision: 2, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm-audit' }, context: { scenario: 'real' } });
  prepareAuditOnlySession(structuredClone(session), text);
  let sawAuditTool = false;
  let generic = 0;
  const outcome = await runAgentLoop({ session, signal: signal(), workflow: 'authoring', stream: async request => {
    const system = String(request.messages[0].content);
    if (system.includes('教育类公众号推文审核专家')) {
      return result(JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }]));
    }
    generic++;
    if (generic === 1) {
      sawAuditTool = !!request.tools?.some(t => t.function.name === 'audit');
      return executeResult(request, result('', [call('audit', {})]));
    }
    return result('审核完成：发现 1 处错词（“登陆”应为“登录”）。');
  } });
  expect(sawAuditTool).toBe(true);
  expect(outcome.session.candidate?.bodyMarkdown).toBe(originalBody);
  expect(outcome.assistantMessage).toContain('审核完成');

  const preserved = candidateSession();
  prepareAuditOnlySession(preserved, '审核这篇稿件');
  expect(preserved.mode).toBe('audit_only');
  expect(preserved.candidate?.bodyMarkdown).toBe(originalBody);
});

it('resets lastRun before turn preprocessing checkpoints so a second run never leaks run 1 timeline or startedAt', async () => {
  const session = createEditorialSession('run-isolation');
  session.lastRun = {
    runId: 'run-1',
    startedAt: '2026-01-01T00:00:00.000Z',
    endedAt: '2026-01-01T00:00:05.000Z',
    outcome: 'needs_editor',
    modelCalls: [],
    agentDiagnostics: [],
    timeline: [{ seq: 1, type: 'tool.end', payload: { result: { tool: 'ask', status: 'progress', code: 'waiting_editor' } } }],
  };
  const replyText = '我想写一篇迎新推文';
  session.evidence.push({ id: 'm2', revision: 1, text: replyText, contentHash: hashText(replyText), kind: 'editor_message', provenance: { messageId: 'm2' }, context: { scenario: 'real' } });
  const checkpoints: EditorialSession[] = [];
  await runAgentLoop({
    session,
    runId: 'run-2',
    signal: signal(),
    onCheckpoint: next => checkpoints.push(next),
    stream: async () => result('好的，请告诉我活动时间与地点。'),
  });
  expect(checkpoints.length).toBeGreaterThan(0);
  expect(checkpoints[0].lastRun?.runId).toBe('run-2');
  expect(checkpoints[0].lastRun?.startedAt).not.toBe('2026-01-01T00:00:00.000Z');
  expect(checkpoints[0].lastRun?.timeline).toEqual([]);
});

it('parses fenced json from review model output', async () => {
  const session = candidateSession();
  let generic = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'delivery',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      if (system.includes('独立审稿器')) return result('```json\n{"blocking":["核对报名链接"],"notes":[]}\n```');
      if (system.includes('公众号 HTML 排版器')) {
        const doc = JSON.parse(String(request.messages[1].content)).document;
        return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
      }
      generic++;
      return generic === 1
        ? executeResult(request, result('', [call('review', {})]))
        : generic === 2
          ? executeResult(request, result('', [call('layout', {})]))
          : result('已完成');
    },
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.review?.blocking).toEqual(['核对报名链接']);
});

it('falls back with fallbackReason invalid_layout when layout model returns malformed non-HTML', async () => {
  const session = candidateSession();
  const text = '请帮我排版';
  session.evidence.push({ id: 'm-bad-layout', revision: 2, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm-bad-layout' }, context: { scenario: 'real' } });
  let generic = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('公众号 HTML 排版器')) return result('这不是合法的 HTML，没有 article 标签');
      generic++;
      return generic === 1
        ? executeResult(request, result('', [call('layout', {})]))
        : result('已使用默认排版。');
    },
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.layout?.fallbackReason).toBe('invalid_layout');
  expect(outcome.session.layout?.html).toContain('请登陆平台报名。');
});

it('preserves multi-turn context, chatHistory, and fiction grant on follow-up turns even when an intake batch was open', async () => {
  const session = createEditorialSession('multi-turn');
  session.task.objective = '以校园取暖日记为主题写一篇小雪推文';
  const msg1 = '以校园取暖日记为主题写一篇小雪推文';
  session.evidence.push(
    { id: 'm1', revision: 1, text: msg1, contentHash: hashText(msg1), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } },
  );
  const turn1 = await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => executeResult(request, result('', [call('ask', {})])),
  });
  expect(turn1.type).toBe('question');
  expect(turn1.session.activeBatchId).toBeDefined();

  const msg2 = '允许你虚构内容';
  const session2 = structuredClone(turn1.session);
  session2.evidence.push(
    { id: 'm2', revision: 2, text: msg2, contentHash: hashText(msg2), kind: 'editor_message', provenance: { messageId: 'm2' }, context: { scenario: 'real' } },
  );
  let capturedMessages: StreamChatRequest['messages'] = [];
  const turn2 = await runAgentLoop({
    session: session2,
    signal: signal(),
    chatHistory: [
      { role: 'user', content: msg1 },
      { role: 'assistant', content: '请补充具体细节或告诉我允许虚构。' },
    ],
    stream: async request => {
      capturedMessages = request.messages;
      return executeResult(request, result('', [call('write', { title: '小雪取暖日记', bodyMarkdown: '校园里第一缕冬日暖意。' })]));
    },
  });
  expect(turn2.type).toBe('draft');
  expect(turn2.session.activeBatchId).toBeUndefined();
  expect(capturedMessages.some(m => m.role === 'assistant' && String(m.content).includes('请补充具体细节'))).toBe(true);
  const userMsg = String(capturedMessages.find(m => m.role === 'user' && String(m.content).includes('允许你虚构内容'))?.content ?? '');
  expect(userMsg).toContain('当前写作主题/任务目标：以校园取暖日记为主题写一篇小雪推文');
  expect(userMsg).toContain('用户已允许虚构情节');
});

it('sanitizes write bodyMarkdown with inner H1 and <br> tags instead of rejecting invalid_artifact', async () => {
  const session = createEditorialSession('sanitize-write');
  const text = '别问了直接写校园小雪';
  session.evidence.push({ id: 'm1', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => executeResult(
      request,
      result('', [call('write', { title: '校园小雪', bodyMarkdown: '# 校园小雪\n\n# 一、初雪<br>校园银杏落叶。', extraKey: 'ignored' })])
    ),
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.candidate?.bodyMarkdown).toContain('## 一、初雪');
  expect(outcome.session.candidate?.bodyMarkdown).not.toContain('<br>');
});

it('returns no_open_gaps gracefully instead of throwing empty_question when ask has no open gaps', async () => {
  const session = candidateSession();
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'delivery',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      return request.tools?.some(t => t.function.name === 'ask')
        ? executeResult(request, result('', [call('ask', {})]))
        : result('已确认无需追问。');
    },
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.lastRun?.timeline?.some(e => e.type === 'tool.end' && (e.payload as { result?: { code?: string } }).result?.code === 'no_open_gaps')).toBe(true);
});

it('executes web_search tool once, injects research into context, and allows write + layout without invalid_artifact', async () => {
  const session = createEditorialSession('web-research');
  const text = '帮我调研一下小雪节气的校园习俗并直接写一篇推文排版';
  session.evidence.push({ id: 'm1', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  let turn = 0;
  let turn1ToolsJson = '';
  let turn2ToolsJson = '';
  let turn2HasResearchContext = false;
  let turn2HasNoRepeatHint = false;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('公众号 HTML 排版器')) {
        const doc = JSON.parse(String(request.messages[1].content)).document;
        return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
      }
      turn++;
      if (turn === 1) {
        turn1ToolsJson = JSON.stringify(request.tools ?? []);
        return executeResult(request, result('', [call('web_search', { query: '小雪节气', focus: '校园习俗' })]));
      }
      if (turn === 2) {
        turn2ToolsJson = JSON.stringify(request.tools ?? []);
        turn2HasResearchContext = request.messages.some(m => m.role === 'user' && String(m.content).includes('已完成的主题背景调研资料'));
        turn2HasNoRepeatHint = request.messages.some(m => m.role === 'user' && String(m.content).includes('无需再次调用 web_search'));
        return executeResult(request, result('', [call('write', { title: '校园小雪手记', bodyMarkdown: '小雪时节，校园图书馆与食堂暖意融融。' })]));
      }
      if (turn === 3) return executeResult(request, result('', [call('layout', { style: '雅红' })]));
      return result('已完成调研、写稿与排版。');
    },
  });
  expect(outcome.type).toBe('draft');
  expect(turn2ToolsJson).toBe(turn1ToolsJson);
  expect(turn2HasResearchContext).toBe(true);
  expect(turn2HasNoRepeatHint).toBe(true);
  expect(outcome.session.evidence.some(e => e.provenance.documentId?.startsWith('web:') && e.text.includes('小雪节气'))).toBe(true);
  expect(makePublicDocument(outcome.session).document).toBeDefined();
  expect(outcome.session.candidate?.title).toBe('校园小雪手记');
  expect(outcome.session.layout).toBeDefined();
});

it('keeps static tool prefix after audit and instructs via tail reminder not to repeat audit', async () => {
  const session = candidateSession();
  const text = '请帮我审核这篇稿件';
  session.evidence.push({ id: 'm-audit-once', revision: 2, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm-audit-once' }, context: { scenario: 'real' } });
  let turn = 0;
  let turn1ToolsJson = '';
  let turn2ToolsJson = '';
  let turn2HasNoRepeatAudit = false;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      turn++;
      if (turn === 1) {
        turn1ToolsJson = JSON.stringify(request.tools ?? []);
        return executeResult(request, result('', [call('audit', {})]));
      }
      turn2ToolsJson = JSON.stringify(request.tools ?? []);
      turn2HasNoRepeatAudit = request.messages.some(m => m.role === 'user' && String(m.content).includes('请勿重复调用 audit 工具'));
      return result('审核已完成，未发现问题。');
    },
  });
  expect(turn2ToolsJson).toBe(turn1ToolsJson);
  expect(turn2HasNoRepeatAudit).toBe(true);
  expect(outcome.assistantMessage).toContain('审核已完成');
});

it('omits write on Turn 1 when blocking intake gaps are open and tailors questions by genre', async () => {
  const seasonalSession = createEditorialSession('genre-seasonal');
  const seasonalText = '大雪节气将至，想写一篇冬日图书馆备考与热饮相伴的节气推文';
  seasonalSession.evidence.push({ id: 'm1', revision: 1, text: seasonalText, contentHash: hashText(seasonalText), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  let turn1HasWrite = true;
  const seasonalOutcome = await runAgentLoop({
    session: seasonalSession,
    signal: signal(),
    stream: async request => {
      turn1HasWrite = !!request.tools?.some(t => t.function.name === 'write');
      return executeResult(request, result('', [call('ask', {})]));
    },
  });
  expect(turn1HasWrite).toBe(false);
  expect(seasonalOutcome.type).toBe('question');
  if (seasonalOutcome.type === 'question') {
    expect(seasonalOutcome.question.items).toHaveLength(1);
    expect(seasonalOutcome.question.items[0].requested).toBe('内容切入角度与目标受众');
    expect(seasonalOutcome.question.items[0].options).toContain('偏实用科普与暖心贴士');
  }

  const tributeSession = createEditorialSession('genre-tribute');
  const tributeText = '结合十一月感恩季，写一篇致敬校园幕后守护者与同窗情谊的推文';
  tributeSession.evidence.push({ id: 'm1', revision: 1, text: tributeText, contentHash: hashText(tributeText), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  const tributeOutcome = await runAgentLoop({
    session: tributeSession,
    signal: signal(),
    stream: async request => executeResult(request, result('', [call('ask', {})])),
  });
  expect(tributeOutcome.type).toBe('question');
  if (tributeOutcome.type === 'question') {
    expect(tributeOutcome.question.items).toHaveLength(2);
    expect(tributeOutcome.question.items[1].requested).toBe('典型人物或校园场景细节');
    expect(tributeOutcome.question.items[1].options).toContain('基于常见校园场景自由创作');
  }
});

it('keeps static tool prefix after search and blocks duplicate search via run dedupe hook', async () => {
  const session = createEditorialSession('search-once');
  const text = '别问了直接写春季读书会';
  session.evidence.push({ id: 'm1', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  let turn = 0;
  let turn1ToolsJson = '';
  let turn2ToolsJson = '';
  let turn2HasDedupeReminder = false;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => {
      turn++;
      if (turn === 1) {
        turn1ToolsJson = JSON.stringify(request.tools ?? []);
        return executeResult(request, result('', [call('search', { query: '读书会' })]));
      }
      if (turn === 2) {
        turn2ToolsJson = JSON.stringify(request.tools ?? []);
        turn2HasDedupeReminder = request.messages.some(m => m.role === 'user' && String(m.content).includes('本轮已执行过：search'));
        return executeResult(request, result('', [call('search', { query: '重复检索' }), call('write', { title: '春季读书会', bodyMarkdown: '正文。' })]));
      }
      return result('已写作完成。');
    },
  });
  expect(outcome.type).toBe('draft');
  expect(turn2ToolsJson).toBe(turn1ToolsJson);
  expect(turn2HasDedupeReminder).toBe(true);
  const blockedDuplicateSearch = outcome.session.lastRun?.timeline?.some(
    e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string; code?: string } }).result?.tool === 'search' && (e.payload as { result?: { code?: string } }).result?.code === 'search_already_executed',
  );
  expect(blockedDuplicateSearch).toBe(true);
});

it('normalizes non-conforming review JSON (notes strings, extra humanChecks, synonym category) without throwing invalid_schema', async () => {
  const session = candidateSession();
  let generic = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'delivery',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      if (system.includes('独立审稿器')) {
        return result(JSON.stringify({
          blocking: [],
          notes: ['请核对活动时间'],
          issues: [{ category: 'grammar', severity: 'warning', message: '注意措辞' }],
          humanChecks: [{ id: 'hc1', instruction: '人工确认' }],
        }));
      }
      if (system.includes('公众号 HTML 排版器')) {
        const doc = JSON.parse(String(request.messages[1].content)).document;
        return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
      }
      generic++;
      return generic === 1
        ? executeResult(request, result('', [call('review', {})]))
        : generic === 2
          ? executeResult(request, result('', [call('layout', {})]))
          : result('已完成');
    },
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.phase).toBe('pending_confirmation');
  expect(outcome.session.review?.notes[0].text).toBe('请核对活动时间');
});

it('preserves Xiumi layout preset and figures when write updates candidate', async () => {
  const session = candidateSession();
  session.layout = {
    contentHash: session.candidate!.contentHash,
    themeId: 'free-html',
    themeVersion: 'v1',
    html: '<article data-layout="free-html" class="xiumi-preset-minimal"><h1>春季读书会</h1><p data-editorial-block="b1">请登陆平台报名。</p><figure data-xiumi-figure="true"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" alt="封面" /><figcaption data-xiumi-caption="true">▲ 封面</figcaption></figure></article>',
    htmlHash: 'h1',
    repairCount: 0,
  };
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => executeResult(request, result('', [call('write', { title: '春季读书会', bodyMarkdown: '请登录平台报名。' })])),
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.layout?.contentHash).toBe(outcome.session.candidate!.contentHash);
  expect(outcome.session.layout?.html).toContain('xiumi-preset-minimal');
  expect(outcome.session.layout?.html).toContain('data-xiumi-figure="true"');
  expect(outcome.session.layout?.html).toContain('请登录平台报名。');
});

it('blocks delivery submit when review reports blocking findings, and completes cleanly with prefixed notes when review passes with permittedOmissions', async () => {
  const blockedSession = candidateSession();
  blockedSession.task.requirements = [{
    id: 'intake:audience',
    selector: { scopeId: 'intake:audience', predicate: 'reader_and_scenario' },
    label: '目标读者与情感基调',
    reason: '明确读者',
    refs: blockedSession.task.criteria[0].refs,
    necessity: 'blocking',
    resolution: 'supply_fact',
    whyNeeded: '明确读者',
  }];
  const blockedOutcome = await runAgentLoop({
    session: blockedSession,
    signal: signal(),
    workflow: 'delivery',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      if (system.includes('独立审稿器')) {
        return result(JSON.stringify({
          blocking: ['目标受众未在任务中登记'],
          notes: ['请登陆平台报名'],
          issues: [{ category: 'constraint', severity: 'blocking', detail: '需人工确认' }],
          criterionChecks: [{ criterionId: 'body', status: 'pass', verifier: 'semantic', detail: 'ok' }],
        }));
      }
      return executeResult(request, result('', [call('review', {})]));
    },
  });
  expect(blockedOutcome.session.phase).not.toBe('pending_confirmation');
  expect(blockedOutcome.session.review?.blocking).toEqual(['目标受众未在任务中登记']);
  expect(blockedOutcome.session.review?.issues[0].severity).toBe('blocking');

  const cleanSession = candidateSession();
  cleanSession.task.requirements = blockedSession.task.requirements;
  cleanSession.task.permittedOmissions = [{ requirementId: 'intake:audience', refs: cleanSession.task.criteria[0].refs }];
  let generic = 0;
  const outcome = await runAgentLoop({
    session: cleanSession,
    signal: signal(),
    workflow: 'delivery',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      if (system.includes('独立审稿器')) {
        return result(JSON.stringify({
          blocking: [],
          notes: ['请登陆平台报名'],
          issues: [{ category: 'constraint', severity: 'advisory', detail: '可补充时间说明' }],
          criterionChecks: [{ criterionId: 'body', status: 'pass', verifier: 'semantic', detail: 'ok' }],
        }));
      }
      if (system.includes('公众号 HTML 排版器')) {
        const doc = JSON.parse(String(request.messages[1].content)).document;
        return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
      }
      generic++;
      return generic === 1
        ? executeResult(request, result('', [call('review', {})]))
        : generic === 2
          ? executeResult(request, result('', [call('layout', {})]))
          : result('确认完成');
    },
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.phase).toBe('pending_confirmation');
  expect(outcome.session.review?.blocking).toEqual([]);
  expect(outcome.session.review?.notes.some(n => n.text.startsWith('审稿建议：'))).toBe(true);
});

it('suppresses post-audit text streaming in standalone authoring audit turns', async () => {
  const session = candidateSession();
  const text = '审核这篇稿件';
  session.evidence.push({ id: 'm-audit-quiet', revision: 2, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm-audit-quiet' }, context: { scenario: 'real' } });
  let turn = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      turn++;
      if (turn === 1) return executeResult(request, result('', [call('audit', {})]));
      request.onEvent?.([{ type: 'text', text: '不应该流式输出的重复审核正文' }]);
      return result('不应该流式输出的重复审核正文');
    },
  });
  expect(turn).toBe(2);
  expect(outcome.session.lastRun?.timeline?.some(e => e.type === 'text.delta')).toBe(false);
});

it('applies partial edits in write tool (modify and delete sentences) while preserving untouched body and re-projecting layout', async () => {
  const session = candidateSession();
  session.candidate = parseDraftArtifact(
    JSON.stringify({
      title: '春季读书会',
      bodyMarkdown: '第一段保留内容。\n\n请登陆平台报名。\n\n这段冗余说明需要删除。',
    }),
    { id: 'candidate', revision: 1 }
  ).artifact;
  session.layout = {
    contentHash: session.candidate!.contentHash,
    themeId: 'free-html',
    themeVersion: 'v1',
    html: '<article data-layout="free-html" class="xiumi-preset-academic"><h1>春季读书会</h1><p data-editorial-block="b1">第一段保留内容。</p><p data-editorial-block="b2">请登陆平台报名。</p><p data-editorial-block="b3">这段冗余说明需要删除。</p></article>',
    htmlHash: 'h-init',
    repairCount: 0,
  };
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => executeResult(
      request,
      result('', [
        call('write', {
          edits: [
            { oldText: '请登陆平台报名。', newText: '请登录平台报名。' },
            { oldText: '这段冗余说明需要删除。', newText: '' },
          ],
        }),
      ])
    ),
  });
  expect(outcome.type).toBe('draft');
  expect(outcome.session.candidate?.title).toBe('春季读书会');
  expect(outcome.session.candidate?.bodyMarkdown).toBe('第一段保留内容。\n\n请登录平台报名。');
  expect(outcome.session.layout?.contentHash).toBe(outcome.session.candidate?.contentHash);
  expect(outcome.session.layout?.html).toContain('xiumi-preset-academic');
  expect(outcome.session.layout?.html).toContain('请登录平台报名。');
  expect(outcome.session.layout?.html).not.toContain('这段冗余说明需要删除。');
});

it('completes delivery without duplicate submit or submit tool.start and returns concluding assistantMessage', async () => {
  const first = candidateSession();
  let audits = 0, generic = 0;
  const stream = async (request: StreamChatRequest) => {
    const system = String(request.messages[0].content);
    if (system.includes('教育类公众号推文审核专家')) {
      audits++;
      return result(audits === 1 ? JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错词', suggestion: '登录' }]) : '[]');
    }
    if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
    if (system.includes('公众号 HTML 排版器')) {
      const doc = JSON.parse(String(request.messages[1].content)).document;
      return result(`<article><h1>${doc.title}</h1>${doc.blocks.map((block: { id: string; text: string }) => `<p data-editorial-block="${block.id}">${block.text}</p>`).join('')}</article>`);
    }
    generic++;
    if (generic === 1) {
      return executeResult(request, result('', [call('write', { edits: [{ oldText: '请登陆平台报名。', newText: '请登录平台报名。' }] })]));
    }
    if (generic === 2) return executeResult(request, result('', [call('audit', {})]));
    if (generic === 3) return executeResult(request, result('', [call('review', {})]));
    if (generic === 4) return executeResult(request, result('', [call('layout', {})]));
    if (generic === 5) {
      request.onEvent?.([{ type: 'tool_calls', toolCalls: [{ index: 0, id: 'submit', name: 'submit', arguments: '{}', status: 'streaming' }] }]);
      return executeResult(request, result('', [call('submit', {})]));
    }
    return result('不应进入第 6 轮');
  };
  const high = await runAgentLoop({ session: first, signal: signal(), workflow: 'delivery', stream });
  const repaired = await runAgentLoop({
    session: high.session,
    signal: signal(),
    workflow: 'delivery',
    auditSeed: {
      contentHash: first.candidate!.contentHash,
      result: { parseStatus: 'ok', issues: [{ ruleId: 'typo', severity: 'high', excerpt: '登陆', message: '错词', suggestion: '登录' }], filteredOutCount: 0, usage: null, latencyMs: 1, modelName: 'mock', responseModelName: null },
    },
    stream,
  });
  expect(repaired.type).toBe('draft');
  expect(repaired.session.phase).toBe('pending_confirmation');
  expect(generic).toBe(5);
  const timeline = repaired.session.lastRun?.timeline ?? [];
  const submitStarts = timeline.filter(e => e.type === 'tool.start' && (e.payload as { call?: { name?: string } }).call?.name === 'submit');
  const submitEnds = timeline.filter(e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'submit');
  expect(submitStarts).toHaveLength(0);
  expect(submitEnds).toHaveLength(1);
  expect(repaired.assistantMessage).toContain('已完成问题修复，并通过审核复检、交付检查与秀米排版');
});

it('keeps turn 1 clean of style prompt when write is blocked, falls back to auto-ask on empty response, and delivers styleGuide on search/unlocked write', async () => {
  const session = createEditorialSession('auto-ask-fallback');
  const text = '结合清明节气，我想写一篇关于校园春景、踏青寻春或先贤追思的公众号推文。';
  session.evidence.push({ id: 'm1', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  let turn1System = '';
  let turn1User = '';
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => {
      turn1System = String(request.messages[0].content);
      turn1User = String(request.messages[1].content);
      return result('');
    },
  });
  expect(turn1System).not.toContain('工作台范文库动态文风与表达范式');
  expect(turn1User).not.toContain('工作台范文库动态文风与表达范式');
  expect(outcome.type).toBe('question');
  expect(outcome.session.activeBatchId).toBeDefined();
  if (outcome.type === 'question') {
    expect(outcome.question.items.length).toBeGreaterThan(0);
  }

  const directSession = createEditorialSession('direct-write-style');
  const directText = '别问了直接写影子校长结项答辩会推文';
  directSession.evidence.push({ id: 'm2', revision: 1, text: directText, contentHash: hashText(directText), kind: 'editor_message', provenance: { messageId: 'm2' }, context: { scenario: 'real' } });
  let unlockedSystem = '';
  let unlockedUser = '';
  let turn = 0;
  const directOutcome = await runAgentLoop({
    session: directSession,
    signal: signal(),
    stream: async request => {
      turn++;
      if (turn === 1) {
        unlockedSystem = String(request.messages[0].content);
        unlockedUser = String(request.messages.find(m => m.role === 'user')?.content ?? '');
        return executeResult(request, result('', [call('search', { query: '影子校长' })]));
      }
      if (turn === 2) {
        return executeResult(request, result('', [call('write', { title: '影子校长 | 结项答辩会顺利举行', bodyMarkdown: '正文内容。' })]));
      }
      return result('已完成');
    },
  });
  expect(unlockedSystem).toContain('<tools>');
  expect(unlockedSystem).toContain('<rules>');
  expect(unlockedSystem).toContain('工作台范文库动态文风与表达范式');
  expect(unlockedUser).not.toContain('工作台范文库动态文风与表达范式');
  expect(directOutcome.type).toBe('draft');

  // A subsequent user turn (new run) in the same session can use search again
  const nextSession = structuredClone(directOutcome.session);
  const nextText = '再帮我检索一下佛年讲坛的素材';
  nextSession.evidence.push({ id: 'm3', revision: 2, text: nextText, contentHash: hashText(nextText), kind: 'editor_message', provenance: { messageId: 'm3' }, context: { scenario: 'real' } });
  let nextRunHasSearch = false;
  await runAgentLoop({
    session: nextSession,
    signal: signal(),
    stream: async request => {
      nextRunHasSearch = !!request.tools?.some(t => t.function.name === 'search');
      return result('已检索');
    },
  });
  expect(nextRunHasSearch).toBe(true);
});

it('renders [B1]/[B2] block handles in user turn content, applies blockIndex edits, and strips echoed [B1] prefixes', async () => {
  const session = candidateSession();
  session.candidate = parseDraftArtifact(
    JSON.stringify({
      title: '佛年讲坛 | 教育数字化转型专题报告',
      bodyMarkdown: '第一段导语介绍。\n\n## 一、核心议题\n\n请登陆平台填写帐号信息。\n\n这段冗余说明待删除。',
    }),
    { id: 'candidate', revision: 1 }
  ).artifact;
  let turn1UserPrompt = '';
  let turn = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      turn++;
      if (turn === 1) {
        turn1UserPrompt = String([...request.messages].reverse().find(m => m.role === 'user')?.content ?? '');
        return executeResult(
          request,
          result('', [
            call('write', {
              edits: [
                { blockIndex: 3, newText: '[B3] 请登录平台填写账号信息。' },
                { blockIndex: 4, newText: '' },
              ],
            }),
          ])
        );
      }
      return result('已完成段落修订。');
    },
  });
  expect(turn1UserPrompt).toContain('当前最新候选稿（"candidate": true');
  expect(turn1UserPrompt).toContain('[B1] 第一段导语介绍。');
  expect(turn1UserPrompt).toContain('[B2] ## 一、核心议题');
  expect(turn1UserPrompt).toContain('[B3] 请登陆平台填写帐号信息。');
  expect(outcome.type).toBe('draft');
  expect(outcome.session.candidate?.bodyMarkdown).toBe('第一段导语介绍。\n\n## 一、核心议题\n\n请登录平台填写账号信息。');
  expect(outcome.session.candidate?.bodyMarkdown).not.toContain('[B3]');
});

it('attaches deterministic post-write lintHints to write tool result payload when common typos or missing sign-off are present', async () => {
  const session = createEditorialSession('post-write-lint');
  const text = '别问了直接写春季读书会通知';
  session.evidence.push({ id: 'm1', revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: 'm1' }, context: { scenario: 'real' } });
  const longBodyWithoutSignOff = '请各位同学登陆报名系统填写个人帐号，截止昨日已有百余名师生报名。' + '教育学部春季读书会将在文附楼举行，围绕教育经典著作展开深度研讨与互动交流。'.repeat(10);
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => executeResult(
      request,
      result('', [call('write', { title: '春季读书会通知', bodyMarkdown: longBodyWithoutSignOff })])
    ),
  });
  expect(outcome.type).toBe('draft');
  const writeEndEvent = outcome.session.lastRun?.timeline?.find(
    e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'write'
  );
  const lintHints = (writeEndEvent?.payload as { payload?: { lintHints?: string[] } })?.payload?.lintHints ?? [];
  expect(lintHints.some(h => h.includes('登陆') && h.includes('登录'))).toBe(true);
  expect(lintHints.some(h => h.includes('帐号') && h.includes('账号'))).toBe(true);
  expect(lintHints.some(h => h.includes('截至') && h.includes('截止'))).toBe(true);
  expect(lintHints.some(h => h.includes('标准落款'))).toBe(true);
});

it('injects early directive compaction summary when chatHistory exceeds 8 messages or editor_message evidence exceeds 4', async () => {
  const session = candidateSession();
  const latestText = '再把结语段改得更有号召力一些';
  session.evidence.push({ id: 'm-latest', revision: 2, text: latestText, contentHash: hashText(latestText), kind: 'editor_message', provenance: { messageId: 'm-latest' }, context: { scenario: 'real' } });
  const longChatHistory: { role: 'user' | 'assistant'; content: string }[] = [
    { role: 'user', content: '写一篇影子校长结项推文，必须保留刘佛年老校长教育格言且控制在800字以内' },
    { role: 'assistant', content: '好的，已记录核心要求。' },
    { role: 'user', content: '第2轮修改标题' },
    { role: 'assistant', content: '已修改标题。' },
    { role: 'user', content: '第3轮补充时间地点' },
    { role: 'assistant', content: '已补充。' },
    { role: 'user', content: '第4轮调整小标题' },
    { role: 'assistant', content: '已调整。' },
    { role: 'user', content: '第5轮润色导语' },
    { role: 'assistant', content: '已润色。' },
  ];
  let userTurnContent = '';
  await runAgentLoop({
    session,
    signal: signal(),
    chatHistory: longChatHistory,
    stream: async request => {
      userTurnContent = String([...request.messages].reverse().find(m => m.role === 'user')?.content ?? '');
      return result('已完成结语润色。');
    },
  });
  expect(userTurnContent).toContain('会话早期核心要求摘要（跨轮保持）：');
  expect(userTurnContent).toContain('必须保留刘佛年老校长教育格言');
});

it('recognizes visual layout directives, exposes layout in registeredToolNames, and inherits multi-turn layout instructions without passing currentHtml', async () => {
  const session = candidateSession();
  session.candidate = parseDraftArtifact(
    JSON.stringify({
      title: '植树节 | 春日新绿行动',
      bodyMarkdown: '## 一、活动背景\n\n教育学部师生共植春日新绿。\n\n## 二、参与方式\n\n欢迎全体同学报名参加。\n\n图｜教育学部 文｜宣传部 编辑｜王同学 审核｜陈老师',
    }),
    { id: 'candidate', revision: 1 }
  ).artifact;

  // Verify direct write prompt does NOT trigger explicitLayoutRequest
  const directWriteSession = createEditorialSession('direct-write-check');
  directWriteSession.evidence.push({
    id: 'm-write',
    revision: 1,
    text: '别问了直接写春季读书会',
    contentHash: hashText('别问了直接写春季读书会'),
    kind: 'editor_message',
    provenance: { messageId: 'm-write' },
    context: { scenario: 'real' },
  });
  expect(explicitLayoutRequest(directWriteSession)).toBe(false);

  // Turn N-1: user gives concrete visual layout specifications without the word "排版"
  const layoutSpecText = '左右留白，每个部分用一个卡片框住。小标题都居中 文末署名都向右对齐';
  session.evidence.push({
    id: 'm-layout-spec',
    revision: 2,
    text: layoutSpecText,
    contentHash: hashText(layoutSpecText),
    kind: 'editor_message',
    provenance: { messageId: 'm-layout-spec' },
    context: { scenario: 'real' },
  });
  expect(explicitLayoutRequest(session)).toBe(true);
  expect(registeredToolNames(session, 'authoring', undefined, true)).toContain('layout');

  // Turn N: user says "按照这个规范优化一下排版"
  const followUpText = '按照这个规范优化一下排版';
  session.evidence.push({
    id: 'm-layout-followup',
    revision: 3,
    text: followUpText,
    contentHash: hashText(followUpText),
    kind: 'editor_message',
    provenance: { messageId: 'm-layout-followup' },
    context: { scenario: 'real' },
  });
  const combined = collectLayoutInstructions(session, '卡片式版式');
  expect(combined).toContain(layoutSpecText);
  expect(combined).toContain(followUpText);
  expect(combined).toContain('风格与版式要求：卡片式版式');

  let layoutModelPayload: Record<string, unknown> | undefined;
  let generic = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('公众号 HTML 排版器')) {
        layoutModelPayload = JSON.parse(String(request.messages[1].content)) as Record<string, unknown>;
        return result('<article><h1 data-editorial-block="title"></h1></article>');
      }
      generic++;
      if (generic === 1) {
        expect(system).toContain('不要调用 write 工具重写或复述正文');
        expect(request.tools?.some(t => t.function.name === 'layout')).toBe(true);
        return executeResult(request, result('', [call('layout', { style: '节气绿' })]));
      }
      return result('已按照规范优化排版，请查看右侧预览。');
    },
  });

  expect(outcome.type).toBe('draft');
  expect(layoutModelPayload).toBeDefined();
  expect(layoutModelPayload?.currentHtml).toBeUndefined();
  expect(String(layoutModelPayload?.instruction ?? '')).toContain(layoutSpecText);
  expect(outcome.session.layout?.html).toMatch(/padding:\s*32px 28px 40px(?: 28px)?/);
  expect(outcome.session.layout?.html).toContain('border-top-left-radius: 12px');
  expect(outcome.session.layout?.html).toContain('text-align: center');
  expect(outcome.session.layout?.html).toContain('text-align: right');
});

it('maps write edits blockIndex 1-to-1 with candidate.blocks even when bodyMarkdown contains single-newline list items', async () => {
  const session = candidateSession();
  session.candidate = parseDraftArtifact(
    JSON.stringify({
      title: '社团招新指南',
      bodyMarkdown: '## 一、报名流程\n- 填写线上问卷\n- 参加线下面试\n- 等待录取通知\n\n文末结语段落。',
    }),
    { id: 'candidate', revision: 1 }
  ).artifact;
  expect(session.candidate?.blocks).toHaveLength(5);

  let turnCount = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      turnCount++;
      if (turnCount === 1) {
        return executeResult(
          request,
          result('', [
            call('write', {
              edits: [
                { blockIndex: 3, newText: '- 参加文附楼线下面试' },
                { blockIndex: 4, newText: '' },
              ],
            }),
          ])
        );
      }
      return result('已更新列表项。');
    },
  });

  expect(outcome.session.candidate?.bodyMarkdown).toContain('- 填写线上问卷');
  expect(outcome.session.candidate?.bodyMarkdown).toContain('- 参加文附楼线下面试');
  expect(outcome.session.candidate?.bodyMarkdown).not.toContain('等待录取通知');
  expect(outcome.session.candidate?.bodyMarkdown).toContain('文末结语段落。');
});

it('preserves mixed oldText and blockIndex edits in one write call and allows retrying failed audit parses', async () => {
  const session = candidateSession();
  const auditPrompt = '请修改并审核这份稿件';
  session.evidence.push({ id: 'm-audit-req', revision: 2, text: auditPrompt, contentHash: hashText(auditPrompt), kind: 'editor_message', provenance: { messageId: 'm-audit-req' }, context: { scenario: 'real' } });
  session.candidate = parseDraftArtifact(
    JSON.stringify({
      title: '活动通知',
      bodyMarkdown: '第一段错误日期说明。\n\n第二段保留内容。\n\n第三段待改写内容。',
    }),
    { id: 'candidate', revision: 1 }
  ).artifact;

  let auditCalls = 0;
  let generic = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) {
        auditCalls++;
        return result(auditCalls === 1 ? 'not-json' : '[]');
      }
      generic++;
      if (generic === 1) {
        return executeResult(request, result('', [
          call('write', {
            edits: [
              { oldText: '错误日期', newText: '正确日期' },
              { blockIndex: 3, newText: '第三段已完成修订。' },
            ],
          }),
        ]));
      }
      if (generic === 2) return executeResult(request, result('', [call('audit', {})]));
      if (generic === 3) return executeResult(request, result('', [call('audit', {})]));
      return result('修改并审核完成');
    },
  });
  expect(outcome.session.candidate?.bodyMarkdown).toContain('第一段正确日期说明。');
  expect(outcome.session.candidate?.bodyMarkdown).toContain('第三段已完成修订。');
  expect(auditCalls).toBe(2);
});

it('keeps taskContractValid and never grants fiction permission when uploading material with existing supply_fact requirements', async () => {
  const { taskContractValid } = await import('../editorialContract');
  const { FICTION_DECISION_NOTE } = await import('../editorialRequirementsGate');
  const session = bareSession();
  session.task.requirements = [{
    id: 'intake:facts',
    selector: { scopeId: 'intake:facts', predicate: 'event_facts' },
    label: '事实素材',
    reason: '需要事实',
    refs: session.task.criteria[0].refs,
    necessity: 'blocking',
    resolution: 'supply_fact',
    whyNeeded: '事实',
  }];
  session.evidence.push({
    id: 'upload-doc-1',
    revision: 1,
    text: '活动时间：2026年12月5日，地点：文附楼101。',
    contentHash: hashText('活动时间：2026年12月5日，地点：文附楼101。'),
    kind: 'import',
    provenance: { documentId: 'upload:1', documentTitle: '方案.docx', complete: true },
    context: { scenario: 'real' },
  });
  let capturedUserText = '';
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => {
      capturedUserText = JSON.stringify(request.messages);
      return executeResult(request, result('', [call('write', { title: '活动通知', bodyMarkdown: '活动于12月5日在文附楼101举行。' })]));
    },
  });
  expect(taskContractValid(outcome.session)).toBe(true);
  expect(outcome.session.gapDecisions?.some(d => d.note === FICTION_DECISION_NOTE)).toBeFalsy();
  expect(capturedUserText).not.toContain('用户已允许虚构情节');
  expect(outcome.session.candidate?.title).toBe('活动通知');
});

it('normalizes tool_call_id across assistant and tool messages when toolCall.id starts empty, and invalidates review/committed on manual edit', async () => {
  const { updateCandidateTextInSession } = await import('../generatorDomPatch');
  const session = candidateSession();
  const seenTurns: StreamChatRequest['messages'][] = [];
  let turn = 0;
  await runAgentLoop({
    session,
    signal: signal(),
    stream: async request => {
      seenTurns.push(request.messages);
      turn++;
      if (turn === 1) {
        const tc: StreamToolCall = { index: 0, id: '', name: 'search', arguments: '{"query":"读书会"}', parsedArguments: { query: '读书会' }, status: 'ready' };
        request.onEvent?.([{ type: 'tool_calls', toolCalls: [tc] }]);
        await request.executeTool?.(tc);
        return result('', [tc]);
      }
      return result('检索完毕');
    },
  });
  const assistantMsg = seenTurns[1].find(m => m.role === 'assistant');
  const toolMsg = seenTurns[1].find(m => m.role === 'tool');
  expect(assistantMsg?.tool_calls?.[0].id).toBeTruthy();
  expect(toolMsg?.tool_call_id).toBe(assistantMsg?.tool_calls?.[0].id);

  const reviewed = uiReady();
  const edited = updateCandidateTextInSession(reviewed, { title: reviewed.candidate!.title, blockUpdates: { [reviewed.candidate!.blocks[0].id]: '手动改写后的新正文' } });
  expect(edited.review).toBeUndefined();
  expect(edited.committed).toBeUndefined();
  expect(edited.phase).toBe('writing');
});

it('skips re-running layout during delivery when candidate already has a non-fallback layout, even if model hallucinates layout call', async () => {
  const session = candidateSession();
  const existingHtml = `<article data-layout="free-html"><h1>${session.candidate!.title}</h1><p data-editorial-block="${session.candidate!.blocks[0].id}">${session.candidate!.bodyMarkdown}</p></article>`;
  session.layout = {
    contentHash: session.candidate!.contentHash,
    themeId: 'free-html',
    themeVersion: 'v1',
    html: existingHtml,
    htmlHash: hashText(existingHtml),
    repairCount: 0,
  };
  let layoutModelCalls = 0;
  let turn1UserPrompt = '';
  let generic = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'delivery',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('教育类公众号推文审核专家')) return result('[]');
      if (system.includes('独立审稿器')) return result(JSON.stringify({ blocking: [], notes: [] }));
      if (system.includes('公众号 HTML 排版器')) { layoutModelCalls++; return result('<article>should not run</article>'); }
      generic++;
      if (generic === 1) {
        turn1UserPrompt = String(request.messages.find(m => m.role === 'user')?.content ?? '');
        expect(request.tools?.some(t => t.function.name === 'layout')).toBe(false);
        return executeResult(request, result('', [call('review', {})]));
      }
      if (generic === 2) {
        // Model hallucinates a layout call anyway
        return executeResult(request, result('', [call('layout', { style: '重复排版' })]));
      }
      return result('确认完成');
    },
  });
  expect(turn1UserPrompt).toContain('当前候选稿已完成排版，请勿重复调用 layout 工具');
  expect(layoutModelCalls).toBe(0);
  expect(outcome.type).toBe('draft');
  expect(outcome.session.phase).toBe('pending_confirmation');
  expect(outcome.session.layout?.html).toBe(existingHtml);
  const layoutEnd = outcome.session.lastRun?.timeline?.find(
    e => e.type === 'tool.end' && (e.payload as { result?: { tool?: string } }).result?.tool === 'layout'
  );
  expect((layoutEnd?.payload as { result?: { code?: string } })?.result?.code).toBe('layout_reused');
});

it('registers layout tool and permits re-layout in authoring mode when candidate already has an earlier layout', async () => {
  const session = candidateSession();
  const existingHtml = `<article data-layout="free-html"><h1>${session.candidate!.title}</h1><p data-editorial-block="${session.candidate!.blocks[0].id}">${session.candidate!.bodyMarkdown}</p></article>`;
  session.layout = {
    contentHash: session.candidate!.contentHash,
    themeId: 'free-html',
    themeVersion: 'v1',
    html: existingHtml,
    htmlHash: hashText(existingHtml),
    repairCount: 0,
  };
  session.evidence.push({
    id: 'm-relayout',
    revision: 2,
    text: '再重新生成一版 温馨风格的',
    contentHash: hashText('再重新生成一版 温馨风格的'),
    kind: 'editor_message',
    provenance: { messageId: 'm-relayout' },
    context: { scenario: 'real' },
  });

  expect(explicitLayoutRequest(session)).toBe(true);
  expect(registeredToolNames(session, 'authoring', undefined, true)).toContain('layout');

  let turn1UserPrompt = '';
  let generic = 0;
  const outcome = await runAgentLoop({
    session,
    signal: signal(),
    workflow: 'authoring',
    stream: async request => {
      const system = String(request.messages[0].content);
      if (system.includes('公众号 HTML 排版器')) {
        return result(
          JSON.stringify({
            archetype: 'solar_poetic',
            palette: { paperBg: '#fdf6eb', primary: '#8c3b1b', accent: '#d4882a' },
          }),
        );
      }
      generic++;
      if (generic === 1) {
        turn1UserPrompt = String(request.messages.find(m => m.role === 'user')?.content ?? '');
        expect(request.tools?.some(t => t.function.name === 'layout')).toBe(true);
        // Simulate model hallucinating a text-only response without calling layout -> nudge should trigger Turn 2
        return result('这一版我换成暖意最足的家书风格，配色改为米杏底色。');
      }
      if (generic === 2) {
        const lastMsg = String(request.messages[request.messages.length - 1]?.content ?? '');
        expect(lastMsg).toContain('尚未实际调用 layout 工具');
        return executeResult(request, result('', [call('layout', { archetype: 'solar_poetic', style: '温馨家书风格' })]));
      }
      return result('已为您切换为温馨家书风格排版，请查看右侧预览。');
    },
  });

  expect(turn1UserPrompt).not.toContain('请勿重复调用 layout 工具');
  expect(turn1UserPrompt).toContain('直接调用 layout 工具生成新版');
  expect(outcome.type).toBe('draft');
  expect(outcome.session.layout?.html).toContain('data-archetype="solar_poetic"');
});
