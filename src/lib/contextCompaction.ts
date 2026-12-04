import type { EditorialSession } from '@/lib/editorialTypes';
import type { StreamChatContentPart, StreamChatMessage } from '@/lib/streamChat';

export const DEFAULT_CONTEXT_TOKEN_BUDGET = 16_000;

const CONSTRAINT_HINT_RE = /必须|不要|别|禁止|保留|字以内|字左右|字数|风格|语气|栏目|标题|署名|落款|排版|版式|贴纸|留白|引用|格言|卡片|配色/;

function textTokens(text: string): number {
  let cjk = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) > 0x2e7f) cjk++;
  }
  const nonCjk = text.length - cjk;
  return Math.ceil(cjk / 1.5 + nonCjk / 4);
}

/** Lightweight token estimator tuned for mixed Chinese/English messages and image attachments. */
export function estimateMessageTokens(content: StreamChatMessage['content']): number {
  if (typeof content === 'string') return textTokens(content);
  let total = 0;
  for (const part of content as StreamChatContentPart[]) {
    if (part.type === 'text') total += textTokens(part.text);
    else total += 256;
  }
  return total;
}

export function estimateConversationTokens(messages: readonly StreamChatMessage[]): number {
  let total = 0;
  for (const msg of messages) {
    total += 8 + estimateMessageTokens(msg.content);
    if (msg.tool_calls?.length) {
      for (const tc of msg.tool_calls) {
        total += textTokens(tc.function.name + tc.function.arguments) + 12;
      }
    }
  }
  return total;
}

/**
 * Structured early-directive compaction: prioritizes persistent user constraints (style, word count, must-keep facts)
 * from turns older than the recent sliding window without truncating critical constraints prematurely.
 */
export function buildStructuredEarlySummary(
  session: EditorialSession,
  chatHistory?: { role: 'user' | 'assistant'; content: string }[],
  latestInstruction = '',
): string | undefined {
  const nonEmptyChat = (chatHistory ?? []).filter(m => m.content.trim().length > 0);
  const editorMessages = session.evidence.filter(e => e.kind === 'editor_message' && e.text.trim().length > 0);

  let earlyUserTexts: string[] = [];
  if (nonEmptyChat.length > 8) {
    earlyUserTexts = nonEmptyChat
      .slice(0, -8)
      .filter(m => m.role === 'user')
      .map(m => m.content.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
  }
  if (!earlyUserTexts.length && editorMessages.length > 4) {
    earlyUserTexts = editorMessages
      .slice(0, -4)
      .map(e => e.text.replace(/\s+/g, ' ').trim())
      .filter(t => Boolean(t) && t !== latestInstruction);
  }
  if (!earlyUserTexts.length) return undefined;

  const unique = [...new Set(earlyUserTexts)];
  const prioritized = [
    ...unique.filter(text => CONSTRAINT_HINT_RE.test(text)),
    ...unique.filter(text => !CONSTRAINT_HINT_RE.test(text)),
  ];
  const snippets: string[] = [];
  let charBudget = 0;
  for (const item of prioritized) {
    const clipped = item.slice(0, 180);
    if (charBudget + clipped.length > 560 && snippets.length > 0) break;
    snippets.push(clipped);
    charBudget += clipped.length;
  }
  return snippets.join('；');
}

function summarizeToolPayload(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as { result?: { tool?: string; status?: string; code?: string } };
    if (parsed && typeof parsed === 'object' && parsed.result) {
      return JSON.stringify({
        result: parsed.result,
        pruned: true,
        originalChars: raw.length,
      });
    }
  } catch { /* fall back to preview slice */ }
  return `${raw.slice(0, 180)}…[已裁剪，原长 ${raw.length} 字符]`;
}

function stripOrphanToolMessages(messages: readonly StreamChatMessage[]): {
  messages: StreamChatMessage[];
  droppedCount: number;
} {
  const sanitized: StreamChatMessage[] = [];
  let activeToolCallIds = new Set<string>();
  let droppedCount = 0;

  for (const msg of messages) {
    if (msg.role === 'assistant' && msg.tool_calls?.length) {
      activeToolCallIds = new Set(msg.tool_calls.map(tc => tc.id).filter(Boolean));
      sanitized.push(msg);
    } else if (msg.role === 'tool') {
      if (msg.tool_call_id && activeToolCallIds.has(msg.tool_call_id)) {
        sanitized.push(msg);
      } else {
        droppedCount++;
      }
    } else {
      activeToolCallIds = new Set<string>();
      sanitized.push(msg);
    }
  }

  return { messages: sanitized, droppedCount };
}

/**
 * Token-budget compaction on in-run history:
 * 0) Always strips orphan `tool` messages lacking a preceding declaring `assistant` message.
 * 1) Prunes bulky historical tool outputs older than the most recent 2 turns while keeping tool_call_id pairing valid.
 * 2) If still over budget, drops oldest complete (assistant + tool...) turn groups safely.
 */
export function pruneHistoryForTokenBudget(
  messages: readonly StreamChatMessage[],
  maxHistoryTokens = DEFAULT_CONTEXT_TOKEN_BUDGET,
): { messages: StreamChatMessage[]; prunedCount: number } {
  const initial = stripOrphanToolMessages(messages);
  const cloned: StreamChatMessage[] = initial.messages.map(m => ({ ...m }));
  let prunedCount = initial.droppedCount;
  if (estimateConversationTokens(cloned) <= maxHistoryTokens) {
    return { messages: cloned, prunedCount };
  }

  let assistantSeenFromTail = 0;
  for (let i = cloned.length - 1; i >= 0; i--) {
    const msg = cloned[i];
    if (msg.role === 'assistant') assistantSeenFromTail++;
    if (assistantSeenFromTail >= 2 && msg.role === 'tool' && typeof msg.content === 'string' && msg.content.length > 360) {
      cloned[i] = { ...msg, content: summarizeToolPayload(msg.content) };
      prunedCount++;
      if (estimateConversationTokens(cloned) <= maxHistoryTokens) {
        const final = stripOrphanToolMessages(cloned);
        return { messages: final.messages, prunedCount: prunedCount + final.droppedCount };
      }
    }
  }

  // Drop oldest turn groups atomically so no orphan `tool` message remains at head.
  while (cloned.length > 2 && estimateConversationTokens(cloned) > maxHistoryTokens) {
    const first = cloned[0];
    if (first.role === 'assistant' && first.tool_calls?.length) {
      let dropUntil = 1;
      while (dropUntil < cloned.length && cloned[dropUntil].role === 'tool') dropUntil++;
      cloned.splice(0, dropUntil);
      prunedCount += dropUntil;
    } else {
      cloned.shift();
      prunedCount++;
      while (cloned.length && cloned[0].role === 'tool') {
        cloned.shift();
        prunedCount++;
      }
    }
  }

  const final = stripOrphanToolMessages(cloned);
  return { messages: final.messages, prunedCount: prunedCount + final.droppedCount };
}
