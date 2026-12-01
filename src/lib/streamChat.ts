import type { AuditUsage } from '@/types';
import type { ModelCallRecord } from '@/lib/editorialTypesV3';
import { loadSettings } from '@/lib/settingsStorage';
import { currentWebWorkspace } from '@/lib/webWorkspace';
import { isWebApp } from '@/lib/platform';
import { loadUserApiKey } from '@/lib/userApiKey';

export interface StreamToolDefinition { type: 'function'; function: { name: string; description?: string; parameters?: Record<string, unknown> } }
export interface StreamToolCall { index: number; id: string; name: string; arguments: string; parsedArguments?: unknown; status: 'streaming' | 'ready' | 'invalid' }
export type StreamEvent = { type: 'text'; text: string } | { type: 'tool_calls'; toolCalls: StreamToolCall[] } | { type: 'finish'; finishReason: string | null };
export type StreamChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };
export interface StreamChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | StreamChatContentPart[];
  tool_calls?: { id: string; type: 'function'; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}
export interface StreamChatRequest {
  model?: string;
  messages: StreamChatMessage[];
  tools?: StreamToolDefinition[]; tool_choice: 'auto'; stream: true; callId?: string; attempt?: number;
  onEvent?: (events: StreamEvent[]) => void;
  onModelCall?: (record: ModelCallRecord) => void;
  executeTool?: (call: StreamToolCall) => Promise<unknown> | unknown;
  repairToolCall?: (call: StreamToolCall) => Promise<string> | string;
  fetchImpl?: typeof fetch; endpoint?: string;
}
export interface StreamChatResult {
  callId: string; text: string; toolCalls: StreamToolCall[]; usage: AuditUsage | null; latencyMs: number; firstTokenMs: number | null;
  finishReason: string | null; interrupted?: 'aborted' | 'network_error' | 'invalid_tool_arguments'; modelName: string | null;
}

const finalizedCalls = new Set<string>();
function validSchema(schema: Record<string, unknown> | undefined, value: unknown): boolean {
  if (!schema) return true;
  if (Array.isArray(schema.enum)) return schema.enum.includes(value);
  const type = schema.type;
  if (type === 'object' || type === undefined) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return type === undefined;
    for (const key of Array.isArray(schema.required) ? schema.required : []) if (typeof key === 'string' && !(key in value)) return false;
    const properties = schema.properties && typeof schema.properties === 'object' ? schema.properties as Record<string, Record<string, unknown>> : {};
    for (const [key, child] of Object.entries(properties)) if (key in value && !validSchema(child, (value as Record<string, unknown>)[key])) return false;
    if (schema.additionalProperties === false && Object.keys(value as object).some(key => !(key in properties))) return false;
    return true;
  }
  if (type === 'string') return typeof value === 'string';
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value);
  if (type === 'boolean') return typeof value === 'boolean';
  if (type === 'array') return Array.isArray(value) && (!schema.items || value.every(item => validSchema(schema.items as Record<string, unknown>, item)));
  return true;
}

async function resolveModelName(explicitModel?: string): Promise<string> {
  const trimmed = explicitModel?.trim();
  if (trimmed) return trimmed;
  try {
    const settings = await loadSettings();
    return settings.modelName.trim() || 'ecnu-max';
  } catch {
    return 'ecnu-max';
  }
}

async function cancelReaderQuietly(reader?: ReadableStreamDefaultReader<Uint8Array>): Promise<void> {
  try {
    await reader?.cancel();
  } catch {
    // ignore reader cancellation error
  }
}

/** POST/SSE adapter. Tool arguments are parsed, validated and executed only after the final event. */
export async function streamChat(request: StreamChatRequest, signal: AbortSignal): Promise<StreamChatResult> {
  const callId = request.callId ?? crypto.randomUUID(), startedAt = Date.now(), startedIso = new Date(startedAt).toISOString();
  const resolvedModel = await resolveModelName(request.model);
  const textParts: string[] = [], calls = new Map<number, StreamToolCall>();
  let finishReason: string | null = null, firstTokenMs: number | null = null, usage: AuditUsage | null = null, modelName: string | null = resolvedModel;
  let interrupted: StreamChatResult['interrupted'];
  const events: StreamEvent[] = [];
  let frame: number | ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    frame = undefined;
    if (!events.length || !request.onEvent) return;
    const batch = events.splice(0, events.length);
    request.onEvent(batch);
  };
  const schedule = (event: StreamEvent) => {
    events.push(event);
    if (frame !== undefined) return;
    if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(flush);
    else frame = setTimeout(flush, 0);
  };
  const toolSnapshot = () => [...calls.values()].sort((a, b) => a.index - b.index).map(call => ({ ...call }));
  const fetchImpl = request.fetchImpl ?? fetch;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  const abort = () => { void cancelReaderQuietly(reader); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    const endpoint = request.endpoint ?? (import.meta.env.BASE_URL + 'model/chat/completions');
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const isLocalProxy = isWebApp && endpoint.startsWith('/');
    if (isLocalProxy) headers['X-FoeFlow-Workspace'] = currentWebWorkspace() ?? '';
    const userApiKey = loadUserApiKey();
    if (userApiKey) {
      if (isLocalProxy) headers['X-FoeFlow-Api-Key'] = userApiKey;
      else headers['Authorization'] = `Bearer ${userApiKey}`;
    }
    const response = await fetchImpl(endpoint, {
      method: 'POST', headers, credentials: 'same-origin', signal,
      body: JSON.stringify({
        model: resolvedModel,
        messages: request.messages,
        ...(request.tools?.length ? { tools: request.tools, tool_choice: request.tool_choice } : {}),
        stream: true,
      }),
    });
    if (!response.ok) throw new Error('model_upstream_error_' + response.status);
    if (!response.body) throw new Error('empty_stream');
    reader = response.body.getReader();
    const decoder = new TextDecoder(); let buffer = '', done = false;
    while (!done) {
      const { value, done: ended } = await reader.read();
      if (ended) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let boundary: number;
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const raw = buffer.slice(0, boundary); buffer = buffer.slice(boundary + 2);
        const data = raw.split('\n').filter(line => line.startsWith('data:')).map(line => line.slice(5).trimStart()).join('\n');
        if (!data) continue;
        if (data === '[DONE]') { done = true; break; }
        const chunk = JSON.parse(data) as { model?: string; choices?: { delta?: { content?: string; tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[] }; finish_reason?: string }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } };
        if (chunk.model) modelName = chunk.model;
        if (chunk.usage) usage = { promptTokens: chunk.usage.prompt_tokens ?? null, completionTokens: chunk.usage.completion_tokens ?? null, totalTokens: chunk.usage.total_tokens ?? null };
        const choice = chunk.choices?.[0];
        if (choice?.finish_reason) { finishReason = choice.finish_reason; schedule({ type: 'finish', finishReason }); }
        if (choice?.delta?.content) {
          if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
          textParts.push(choice.delta.content); schedule({ type: 'text', text: choice.delta.content });
        }
        for (const part of choice?.delta?.tool_calls ?? []) {
          if (firstTokenMs === null) firstTokenMs = Date.now() - startedAt;
          const index = part.index ?? 0, old = calls.get(index) ?? { index, id: '', name: '', arguments: '', status: 'streaming' as const };
          if (part.id) old.id += part.id;
          if (part.function?.name) old.name += part.function.name;
          if (part.function?.arguments) old.arguments += part.function.arguments;
          calls.set(index, old);
        }
        if (calls.size) schedule({ type: 'tool_calls', toolCalls: toolSnapshot() });
      }
    }
  } catch (error) {
    interrupted = signal.aborted || error instanceof DOMException && error.name === 'AbortError' ? 'aborted' : 'network_error';
  } finally {
    signal.removeEventListener('abort', abort);
    if (frame !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame as number);
    else if (frame !== undefined) clearTimeout(frame as ReturnType<typeof setTimeout>);
    flush();
  }
  if (signal.aborted) interrupted = 'aborted';
  const toolCalls = toolSnapshot();
  const validateCall = (call: StreamToolCall): boolean => {
    const definition = request.tools?.find(tool => tool.function.name === call.name);
    try {
      call.parsedArguments = call.arguments.trim() ? JSON.parse(call.arguments) : {};
      if (!validSchema(definition?.function.parameters, call.parsedArguments)) return false;
      call.status = 'ready'; return true;
    } catch { return false; }
  };
  if (!interrupted) {
    for (const call of toolCalls) {
      if (validateCall(call)) continue;
      call.status = 'streaming';
      const repaired = await (request.repairToolCall ?? (async invalid => {
        const correction = await streamChat({ model: resolvedModel, messages: [...request.messages, { role: 'system', content: '工具参数不符合 Schema。只返回修正后的完整 arguments JSON，不要解释。' }, { role: 'user', content: invalid.arguments }], tool_choice: 'auto', stream: true, callId: invalid.id + ':repair', fetchImpl: request.fetchImpl, endpoint: request.endpoint }, signal);
        return correction.text;
      }))(call);
      call.arguments = repaired;
      if (!validateCall(call)) { call.status = 'invalid'; interrupted = 'invalid_tool_arguments'; }
    }
    if (!interrupted) for (const call of toolCalls) await request.executeTool?.(call);
  }
  flush();
  const endedAt = Date.now();
  const record: ModelCallRecord = {
    callId, stage: 'stream', attempt: request.attempt ?? 1, contractVersion: 'v3', startedAt: startedIso, endedAt: new Date(endedAt).toISOString(),
    result: interrupted ? 'transport_error' : 'ok', acceptedCount: interrupted ? 0 : toolCalls.filter(call => call.status === 'ready').length,
    quarantinedCount: toolCalls.filter(call => call.status === 'invalid').length, errorCodes: interrupted ? [interrupted] : [],
    usage, latencyMs: endedAt - startedAt, firstTokenMs: firstTokenMs ?? undefined, protocol: 'sse', finishReason, interrupted,
  };
  if (!finalizedCalls.has(callId)) {
    const oldestCallId = finalizedCalls.values().next().value;
    if (finalizedCalls.size >= 200 && oldestCallId !== undefined) finalizedCalls.delete(oldestCallId);
    finalizedCalls.add(callId);
    request.onModelCall?.(record);
  }
  return { callId, text: textParts.join(''), toolCalls, usage, latencyMs: endedAt - startedAt, firstTokenMs, finishReason, interrupted, modelName };
}
