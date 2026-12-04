import type { AuditUsage } from '@/types';
import type { ModelCallRecord } from '@/lib/editorialTypesV3';
import { loadSettings } from '@/lib/settingsStorage';
import { currentWebWorkspace, reloadForSessionChange } from '@/lib/webWorkspace';
import { isWebApp } from '@/lib/platform';
import { loadUserApiKey } from '@/lib/userApiKey';

export interface StreamToolDefinition { type: 'function'; function: { name: string; description?: string; parameters?: Record<string, unknown> } }
export interface StreamToolCall { index: number; id: string; name: string; arguments: string; parsedArguments?: unknown; status: 'streaming' | 'ready' | 'invalid' }
export type StreamEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_calls'; toolCalls: StreamToolCall[] }
  | { type: 'finish'; finishReason: string | null }
  | { type: 'retry'; attempt: number; maxRetries: number; delayMs: number; reason: string };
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
  maxRetries?: number;
  retryBaseDelayMs?: number;
  isReadOnlyTool?: (name: string) => boolean;
  onEvent?: (events: StreamEvent[]) => void;
  onModelCall?: (record: ModelCallRecord) => void;
  executeTool?: (call: StreamToolCall) => Promise<unknown> | unknown;
  repairToolCall?: (call: StreamToolCall) => Promise<string> | string;
  fetchImpl?: typeof fetch; endpoint?: string;
}
export interface StreamChatResult {
  callId: string; text: string; toolCalls: StreamToolCall[]; usage: AuditUsage | null; latencyMs: number; firstTokenMs: number | null;
  finishReason: string | null; interrupted?: 'aborted' | 'network_error' | 'invalid_tool_arguments'; errorCode?: string; httpStatus?: number; modelName: string | null;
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

const RETRYABLE_HTTP_STATUSES = new Set([429, 500, 502, 503, 504]);
const NON_RETRYABLE_ERROR_CODES = new Set([
  'model_not_configured',
  'invalid_api_key',
  'sign_in_required',
  'forbidden',
  'invalid_request',
]);

function parseRetryAfterMs(response: Response): number | null {
  const raw = response.headers?.get?.('retry-after');
  if (!raw) return null;
  const seconds = Number(raw.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return Math.min(10_000, Math.max(200, Math.round(seconds * 1000)));
}

function computeRetryDelayMs(attempt: number, baseDelayMs: number, retryAfterMs: number | null): number {
  if (retryAfterMs !== null) return retryAfterMs;
  const jitter = 0.85 + Math.random() * 0.3;
  return Math.min(10_000, Math.round(baseDelayMs * (2 ** Math.max(0, attempt - 1)) * jitter));
}

function sleepWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(new DOMException('aborted', 'AbortError'));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('aborted', 'AbortError'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

/** POST/SSE adapter. Tool arguments are parsed, validated and executed only after the final event. */
export async function streamChat(request: StreamChatRequest, signal: AbortSignal): Promise<StreamChatResult> {
  const callId = request.callId ?? crypto.randomUUID(), startedAt = Date.now(), startedIso = new Date(startedAt).toISOString();
  const resolvedModel = await resolveModelName(request.model);
  const textParts: string[] = [], calls = new Map<number, StreamToolCall>();
  let finishReason: string | null = null, firstTokenMs: number | null = null, usage: AuditUsage | null = null, modelName: string | null = resolvedModel;
  let interrupted: StreamChatResult['interrupted'];
  let errorCode: string | undefined;
  let httpStatus: number | undefined;
  const maxRetries = Math.max(0, request.maxRetries ?? 2);
  const baseRetryDelayMs = Math.max(20, request.retryBaseDelayMs ?? 800);
  const baseAttempt = request.attempt ?? 1;
  let attemptOffset = 0;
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
  const endpoint = request.endpoint ?? (import.meta.env.BASE_URL + 'model/chat/completions');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const isLocalProxy = isWebApp && endpoint.startsWith('/');
  if (isLocalProxy) headers['X-FoeFlow-Workspace'] = currentWebWorkspace() ?? '';
  const userApiKey = loadUserApiKey();
  if (userApiKey) {
    if (isLocalProxy) headers['X-FoeFlow-Api-Key'] = userApiKey;
    else headers['Authorization'] = `Bearer ${userApiKey}`;
  }

  for (; ;) {
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let streamEnded = false;
    let attemptRetryable = false;
    let retryAfterMs: number | null = null;
    let failureReason = 'network_error';
    const abort = () => { void cancelReaderQuietly(reader); };
    signal.addEventListener('abort', abort, { once: true });
    interrupted = undefined;
    errorCode = undefined;
    httpStatus = undefined;

    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST', headers, credentials: 'same-origin', signal,
        body: JSON.stringify({
          model: resolvedModel,
          messages: request.messages,
          ...(request.tools?.length ? { tools: request.tools, tool_choice: request.tool_choice } : {}),
          stream: true,
        }),
      });
      if (!response.ok) {
        httpStatus = response.status;
        retryAfterMs = parseRetryAfterMs(response);
        const rawErr = await response.text().catch(() => '');
        try {
          const parsed = JSON.parse(rawErr) as { error?: string };
          if (typeof parsed?.error === 'string' && parsed.error.trim()) errorCode = parsed.error.trim();
        } catch { /* non-JSON error body */ }
        if (response.status === 401 && errorCode === 'sign_in_required' && isLocalProxy && currentWebWorkspace()) {
          reloadForSessionChange();
        }
        attemptRetryable = RETRYABLE_HTTP_STATUSES.has(response.status) && (!errorCode || !NON_RETRYABLE_ERROR_CODES.has(errorCode));
        failureReason = errorCode ?? `http_${response.status}`;
        throw new Error(errorCode ?? 'model_upstream_error_' + response.status);
      }
      if (!response.body) {
        attemptRetryable = true;
        failureReason = 'empty_stream';
        throw new Error('empty_stream');
      }
      reader = response.body.getReader();
      const decoder = new TextDecoder(); let buffer = '', done = false;
      while (!done) {
        const { value, done: ended } = await reader.read();
        if (ended) {
          streamEnded = true;
          buffer = (buffer + decoder.decode()).replace(/\r\n/g, '\n');
          if (buffer.trim()) buffer += '\n\n';
        } else {
          buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n/g, '\n');
        }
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
        if (ended) break;
      }
    } catch (error) {
      const aborted = signal.aborted || (error instanceof DOMException && error.name === 'AbortError');
      interrupted = aborted ? 'aborted' : 'network_error';
      if (!aborted && httpStatus === undefined) {
        attemptRetryable = true;
        failureReason = error instanceof Error && error.message ? error.message : 'network_error';
      }
    } finally {
      signal.removeEventListener('abort', abort);
      if (reader) {
        if (!streamEnded) void cancelReaderQuietly(reader);
        else { try { reader.releaseLock(); } catch { /* ignore */ } }
      }
      if (frame !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame as number);
      else if (frame !== undefined) clearTimeout(frame as ReturnType<typeof setTimeout>);
      flush();
    }

    if (signal.aborted) interrupted = 'aborted';
    const canRetry = interrupted === 'network_error' && !signal.aborted && firstTokenMs === null && attemptRetryable && attemptOffset < maxRetries;
    if (canRetry) {
      attemptOffset += 1;
      const delayMs = computeRetryDelayMs(attemptOffset, baseRetryDelayMs, retryAfterMs);
      schedule({ type: 'retry', attempt: attemptOffset, maxRetries, delayMs, reason: failureReason });
      flush();
      try {
        await sleepWithSignal(delayMs, signal);
        continue;
      } catch {
        interrupted = 'aborted';
        break;
      }
    }
    break;
  }
  const toolCalls = toolSnapshot();
  const validateCall = (call: StreamToolCall): boolean => {
    const definition = request.tools?.find(tool => tool.function.name === call.name);
    if (request.tools && !definition) {
      try {
        call.parsedArguments = call.arguments.trim() ? JSON.parse(call.arguments) : {};
      } catch {
        call.parsedArguments = {};
      }
      call.status = 'invalid';
      return true;
    }
    try {
      call.parsedArguments = call.arguments.trim() ? JSON.parse(call.arguments) : {};
      if (!validSchema(definition?.function.parameters, call.parsedArguments)) return false;
      call.status = 'ready'; return true;
    } catch { return false; }
  };
  if (!interrupted) {
    for (const call of toolCalls) {
      if (signal.aborted) { interrupted = 'aborted'; break; }
      if (validateCall(call)) {
        if (call.status === 'invalid' && !request.executeTool) {
          interrupted = 'invalid_tool_arguments';
        }
        continue;
      }
      call.status = 'streaming';
      let repaired = '';
      try {
        repaired = await (request.repairToolCall ?? (async invalid => {
          const correction = await streamChat({ model: resolvedModel, messages: [...request.messages, { role: 'system', content: '工具参数不符合 Schema。只返回修正后的完整 arguments JSON，不要解释。' }, { role: 'user', content: invalid.arguments }], tool_choice: 'auto', stream: true, callId: invalid.id + ':repair', fetchImpl: request.fetchImpl, endpoint: request.endpoint }, signal);
          if (correction.interrupted) {
            if (correction.interrupted === 'aborted') throw new DOMException('aborted', 'AbortError');
            throw new Error(correction.errorCode ?? correction.interrupted);
          }
          return correction.text;
        }))(call);
      } catch (repairErr) {
        interrupted = signal.aborted || (repairErr instanceof DOMException && repairErr.name === 'AbortError') ? 'aborted' : 'network_error';
        break;
      }
      call.arguments = repaired;
      if (!validateCall(call)) { call.status = 'invalid'; interrupted = 'invalid_tool_arguments'; }
    }
    if (!interrupted && request.executeTool && toolCalls.length) {
      let cursor = 0;
      while (cursor < toolCalls.length) {
        if (signal.aborted) { interrupted = 'aborted'; break; }
        const current = toolCalls[cursor];
        if (request.isReadOnlyTool?.(current.name)) {
          const readBatch: StreamToolCall[] = [current];
          while (cursor + 1 < toolCalls.length && request.isReadOnlyTool?.(toolCalls[cursor + 1].name)) {
            cursor++;
            readBatch.push(toolCalls[cursor]);
          }
          await Promise.all(readBatch.map(call => request.executeTool!(call)));
        } else {
          await request.executeTool(current);
        }
        cursor++;
      }
    }
  }
  flush();
  const endedAt = Date.now();
  const record: ModelCallRecord = {
    callId, stage: 'stream', attempt: baseAttempt + attemptOffset, contractVersion: 'v3', startedAt: startedIso, endedAt: new Date(endedAt).toISOString(),
    result: interrupted ? 'transport_error' : 'ok', acceptedCount: interrupted ? 0 : toolCalls.filter(call => call.status === 'ready').length,
    quarantinedCount: toolCalls.filter(call => call.status === 'invalid').length, errorCodes: interrupted ? [errorCode ?? interrupted] : [],
    usage, latencyMs: endedAt - startedAt, firstTokenMs: firstTokenMs ?? undefined, protocol: 'sse', finishReason, interrupted,
  };
  if (!finalizedCalls.has(callId)) {
    const oldestCallId = finalizedCalls.values().next().value;
    if (finalizedCalls.size >= 200 && oldestCallId !== undefined) finalizedCalls.delete(oldestCallId);
    finalizedCalls.add(callId);
    request.onModelCall?.(record);
  }
  return { callId, text: textParts.join(''), toolCalls, usage, latencyMs: endedAt - startedAt, firstTokenMs, finishReason, interrupted, ...(errorCode ? { errorCode } : {}), ...(httpStatus !== undefined ? { httpStatus } : {}), modelName };
}
