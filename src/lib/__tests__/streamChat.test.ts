import { describe, expect, it, vi } from 'vitest';
import { streamChat, type StreamEvent } from '../streamChat';
import type { ModelCallRecord } from '../editorialTypesV3';

function response(chunks: string[], failAfter = false) {
  return new Response(new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      for (const chunk of chunks) { controller.enqueue(encoder.encode(chunk)); await new Promise(resolve => setTimeout(resolve, 1)); }
      if (failAfter) controller.error(new Error('disconnect')); else controller.close();
    },
  }), { status: 200 });
}
const messages = [{ role: 'user' as const, content: 'test' }];
const tools = [{ type: 'function' as const, function: { name: 'search_event', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false } } }];

describe('streamChat SSE adapter', () => {
  it('sends tools in the same request and executes only after fragmented arguments finish', async () => {
    const chunks = [
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_","function":{"name":"search_","arguments":"{\\"query\\":\\"春"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"1","function":{"name":"event","arguments":"季\\"}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
      'data: [DONE]\n\n',
    ];
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response(chunks));
    const fetchImpl = fetchMock as unknown as typeof fetch;
    const executeTool = vi.fn(), events: StreamEvent[] = [];
    const result = await streamChat({ messages, tools, tool_choice: 'auto', stream: true, callId: 'fragment', fetchImpl, executeTool, onEvent: batch => events.push(...batch) }, new AbortController().signal);
    const body = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    expect(body.tools).toEqual(tools); expect(body.stream).toBe(true);
    expect(result.text).toBe('你好');
    expect(result.toolCalls[0]).toMatchObject({ id: 'call_1', name: 'search_event', status: 'ready', parsedArguments: { query: '春季' } });
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(result.usage).toBeNull(); expect(result.finishReason).toBe('tool_calls');
    expect(events.some(event => event.type === 'text')).toBe(true);
  });

  it('preserves partial text on abort and records the interrupted call', async () => {
    const controller = new AbortController(), records: ModelCallRecord[] = [];
    const chunks = ['data: {"choices":[{"delta":{"content":"partial"}}]}\n\n', 'data: {"choices":[{"delta":{"content":"later"}}]}\n\n'];
    const pending = streamChat({ messages, tool_choice: 'auto', stream: true, callId: 'abort', fetchImpl: async () => response(chunks), onModelCall: record => records.push(record) }, controller.signal);
    controller.abort();
    const result = await pending;
    expect(result.interrupted).toBe('aborted'); expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ callId: 'abort', protocol: 'sse', result: 'transport_error', usage: null });
  });

  it('keeps a network fragment and retries with the same callId without duplicate writes', async () => {
    const records: ModelCallRecord[] = [];
    const request = { messages, tool_choice: 'auto' as const, stream: true as const, callId: 'retry', onModelCall: (record: (typeof records)[number]) => records.push(record) };
    const first = await streamChat({ ...request, fetchImpl: async () => response(['data: {"choices":[{"delta":{"content":"part"}}]}\n\n'], true) }, new AbortController().signal);
    expect(first.interrupted).toBe('network_error'); expect(first.text).toBe('part');
    const second = await streamChat({ ...request, attempt: 2, fetchImpl: async () => response(['data: {"choices":[{"delta":{"content":"complete"}}]}\n\n', 'data: [DONE]\n\n']) }, new AbortController().signal);
    expect(second.text).toBe('complete'); expect(records).toHaveLength(1);
  });

  it('repairs invalid tool arguments once before executing', async () => {
    const executeTool = vi.fn();
    const fetchMock = vi.fn()
      .mockImplementationOnce(async () => response(['data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"repair","function":{"name":"search_event","arguments":"{\\"query\\":1}"}}]}}]}\n\n', 'data: [DONE]\n\n']))
      .mockImplementationOnce(async () => response(['data: {"choices":[{"delta":{"content":"{\\"query\\":\\"春季\\"}"}}]}\n\n', 'data: [DONE]\n\n']));
    const result = await streamChat({ messages, tools, tool_choice: 'auto', stream: true, fetchImpl: fetchMock as unknown as typeof fetch, executeTool }, new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.interrupted).toBeUndefined();
    expect(result.toolCalls[0]).toMatchObject({ status: 'ready', parsedArguments: { query: '春季' } });
    expect(executeTool).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid tool JSON Schema after one failed repair and never executes it', async () => {
    const executeTool = vi.fn();
    const fetchMock = vi.fn(async () => response(['data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"bad","function":{"name":"search_event","arguments":"{\\"query\\":1}"}}]}}]}\n\n', 'data: [DONE]\n\n']));
    const result = await streamChat({ messages, tools, tool_choice: 'auto', stream: true, fetchImpl: fetchMock as unknown as typeof fetch, executeTool }, new AbortController().signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.interrupted).toBe('invalid_tool_arguments');
    expect(result.toolCalls[0].status).toBe('invalid'); expect(executeTool).not.toHaveBeenCalled();
  });

  it('includes model and omits tools/tool_choice when tools are absent', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => response(['data: {"choices":[{"delta":{"content":"ok"}}]}\n\n', 'data: [DONE]\n\n']));
    const result = await streamChat({ model: 'qwen-test', messages, tool_choice: 'auto', stream: true, fetchImpl: fetchMock as unknown as typeof fetch }, new AbortController().signal);
    const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
    expect(body.model).toBe('qwen-test');
    expect('tools' in body).toBe(false);
    expect('tool_choice' in body).toBe(false);
    expect(result.modelName).toBe('qwen-test');
  });

  it('handles CRLF split across chunks, EOF without trailing blank line, and propagates backend error codes', async () => {
    const fetchMock = vi.fn(async () => response([
      'data: {"choices":[{"delta":{"content":"A"}}]}\r\n\r',
      '\ndata: {"choices":[{"delta":{"content":"B"}}]}',
    ]));
    const res = await streamChat({ messages, tool_choice: 'auto', stream: true, fetchImpl: fetchMock as unknown as typeof fetch }, new AbortController().signal);
    expect(res.interrupted).toBeUndefined();
    expect(res.text).toBe('AB');

    const errorFetch = vi.fn(async () => new Response(JSON.stringify({ error: 'model_not_configured' }), { status: 503 }));
    const errRes = await streamChat({ messages, tool_choice: 'auto', stream: true, fetchImpl: errorFetch as unknown as typeof fetch }, new AbortController().signal);
    expect(errRes.interrupted).toBe('network_error');
    expect(errRes.errorCode).toBe('model_not_configured');
    expect(errRes.httpStatus).toBe(503);
  });

  it('does not repair unregistered hallucinated tool calls and marks them invalid', async () => {
    const repairToolCall = vi.fn();
    const fetchMock = vi.fn(async () => response([
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"hallucinated","function":{"name":"layout","arguments":"{\\"quoteDecor\\":\\"long string\\"}"}}]}}]}\n\n',
      'data: [DONE]\n\n',
    ]));
    const res = await streamChat({ messages, tools, tool_choice: 'auto', stream: true, fetchImpl: fetchMock as unknown as typeof fetch, repairToolCall }, new AbortController().signal);
    expect(repairToolCall).not.toHaveBeenCalled();
    expect(res.toolCalls[0].status).toBe('invalid');
    expect(res.interrupted).toBe('invalid_tool_arguments');
  });

  it('retries transient 503/network errors before first token with exponential backoff and emits retry event', async () => {
    let attempts = 0;
    const events: StreamEvent[] = [];
    const records: ModelCallRecord[] = [];
    const fetchMock = vi.fn(async () => {
      attempts++;
      if (attempts === 1) return new Response(JSON.stringify({ error: 'upstream_busy' }), { status: 503 });
      if (attempts === 2) throw new Error('socket_reset');
      return response(['data: {"choices":[{"delta":{"content":"恢复成功"}}]}\n\n', 'data: [DONE]\n\n']);
    });
    const res = await streamChat({
      messages,
      tool_choice: 'auto',
      stream: true,
      maxRetries: 2,
      retryBaseDelayMs: 20,
      fetchImpl: fetchMock as unknown as typeof fetch,
      onEvent: batch => events.push(...batch),
      onModelCall: record => records.push(record),
    }, new AbortController().signal);
    expect(attempts).toBe(3);
    expect(res.interrupted).toBeUndefined();
    expect(res.text).toBe('恢复成功');
    expect(records[0]?.attempt).toBe(3);
    expect(events.filter(e => e.type === 'retry')).toHaveLength(2);
  });

  it('executes contiguous read-only tools in parallel while running mutating tools sequentially', async () => {
    const dualTools = [
      { type: 'function' as const, function: { name: 'search', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } },
      { type: 'function' as const, function: { name: 'web_search', parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } } },
      { type: 'function' as const, function: { name: 'write', parameters: { type: 'object', properties: { title: { type: 'string' } } } } },
    ];
    const chunks = [
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c0","function":{"name":"search","arguments":"{\\"query\\":\\"大雪\\"}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":1,"id":"c1","function":{"name":"web_search","arguments":"{\\"query\\":\\"大雪\\"}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":2,"id":"c2","function":{"name":"write","arguments":"{\\"title\\":\\"初稿\\"}"}}]}}]}\n\n',
      'data: [DONE]\n\n',
    ];
    const started: string[] = [];
    let writeSawCompletedReads = false;
    let searchCompleted = false;
    let webSearchCompleted = false;
    let concurrentReads = 0;
    let maxConcurrentReads = 0;
    const executeTool = vi.fn(async (call: { name: string }) => {
      started.push(call.name);
      if (call.name === 'search' || call.name === 'web_search') {
        concurrentReads++;
        maxConcurrentReads = Math.max(maxConcurrentReads, concurrentReads);
        await new Promise(resolve => setTimeout(resolve, 15));
        concurrentReads--;
        if (call.name === 'search') searchCompleted = true;
        if (call.name === 'web_search') webSearchCompleted = true;
      } else {
        writeSawCompletedReads = searchCompleted && webSearchCompleted;
      }
    });
    await streamChat({
      messages,
      tools: dualTools,
      tool_choice: 'auto',
      stream: true,
      fetchImpl: async () => response(chunks),
      isReadOnlyTool: name => name === 'search' || name === 'web_search',
      executeTool,
    }, new AbortController().signal);
    expect(maxConcurrentReads).toBe(2);
    expect(writeSawCompletedReads).toBe(true);
    expect(started).toEqual(['search', 'web_search', 'write']);
  });
});
