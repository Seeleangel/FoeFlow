import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { MarkdownContent } from '@/components/ui/markdown-content';
import { AgentAnimatedIcon } from '@/components/ui/agent-animated-icon';
import { Send, Square, ChevronDown, ChevronUp, Paperclip, FileText, X, Loader2 } from 'lucide-react';
import { Conversation, ConversationContent, ConversationEmptyState, ConversationScrollButton } from '@/components/ai-elements/conversation';
import { Message, MessageContent } from '@/components/ai-elements/message';
import { PromptInput, PromptInputBody, PromptInputSubmit, PromptInputTextarea } from '@/components/ai-elements/prompt-input';
import { getSmartTopicSuggestions, getCachedSuggestions, prefetchSuggestions, type TopicSuggestion } from '@/lib/dateSuggestions';
import { isWebApp } from '@/lib/platform';
import { showToast } from '@/components/ui/toaster';
import {
  ACCEPT_ATTACHMENT_TYPES,
  parseUploadedFile,
  type ChatMessageAttachment,
  type ParsedAttachment,
} from '@/lib/fileAttachmentParser';
import type { EditorialSession, ToolResult } from '@/lib/editorialTypes';
import type { QueuedAgentMessage } from '@/lib/agentQueue';
import type { RunReport, AnswerChoice, QuestionBatch, StopAction, AgentRunEvent } from '@/lib/editorialTypesV3';
import AgentRunCard from '@/components/generator/AgentRunCard';
import { QuestionBatchCard } from '@/components/generator/QuestionBatchCard';

type WorkspaceTab = 'preview' | 'audit' | 'check';

interface ChatItem {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  isHistorical?: boolean;
  attachments?: ChatMessageAttachment[];
}

export interface RunHistoryEntry {
  runId: string;
  events: ToolResult[];
  report?: RunReport;
  candidateRevision?: number;
  timeline?: AgentRunEvent[];
}

interface QuestionSubmitPayload {
  batchId: string;
  slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[];
  text: string;
  bubbleText?: string;
}

interface Props {
  sessionId?: string;
  messages: ChatItem[];
  runs: RunHistoryEntry[];
  session?: EditorialSession;
  records?: unknown[];
  inputValue: string;
  loading: boolean;
  pipelineLoading: boolean;
  chatError: string | null;
  activeBatch?: QuestionBatch;
  notice?: string;
  onInputChange: (value: string) => void;
  onSend: (attachments?: ParsedAttachment[]) => void;
  onStop: () => void;
  onRetry: () => void;
  onOpenWorkspace: (tab: WorkspaceTab) => void;
  onStopAction: (action: StopAction) => void;
  onQuestionSubmit?: (payload: QuestionSubmitPayload) => void;
  onContinueWriting?: () => void;
  queuedMessages?: QueuedAgentMessage[];
  onSteer?: (text: string) => void;
  onFollowUp?: (text: string) => void;
  onRemoveQueued?: (id: string) => void;
}

function resolveAttachmentImageSrc(
  att: ChatMessageAttachment,
  sessionImages?: EditorialSession['sessionImages'],
): string | undefined {
  if (att.kind !== 'image') return undefined;
  if (att.previewDataUrl) return att.previewDataUrl;
  return sessionImages?.find(img => img.id === 'upload-img-' + att.id || img.id === att.id)?.src;
}

function MessageAttachments({
  attachments,
  sessionImages,
}: {
  attachments?: ChatMessageAttachment[];
  sessionImages?: EditorialSession['sessionImages'];
}) {
  if (!attachments?.length) return null;
  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {attachments.map(att => {
        const imgSrc = resolveAttachmentImageSrc(att, sessionImages);
        if (imgSrc) {
          return (
            <img
              key={att.id}
              src={imgSrc}
              alt={att.name}
              className="max-h-36 max-w-[220px] rounded-xl border border-stone-200/80 object-cover"
            />
          );
        }
        return (
          <div
            key={att.id}
            className="inline-flex items-center gap-2 rounded-xl border border-stone-200/90 bg-white px-3 py-1.5 text-xs text-stone-700"
          >
            <FileText className="size-3.5 shrink-0 text-red-700" />
            <span className="max-w-[200px] truncate font-medium text-stone-800">{att.name}</span>
            {att.charCount ? <span className="tabular-nums text-stone-400">{att.charCount} 字</span> : null}
          </div>
        );
      })}
    </div>
  );
}

function PendingAttachmentStrip({
  attachments,
  parsing,
  onRemove,
}: {
  attachments: ParsedAttachment[];
  parsing: boolean;
  onRemove: (id: string) => void;
}) {
  if (!attachments.length && !parsing) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-3.5 pt-3 pb-2">
      {attachments.map(att => (
        <div
          key={att.id}
          className="inline-flex items-center gap-2 rounded-xl border border-stone-200/90 bg-stone-50/80 py-1.5 pr-2 pl-2.5 text-xs text-stone-800"
        >
          {att.kind === 'image' && att.dataUrl ? (
            <img src={att.dataUrl} alt={att.name} className="size-9 shrink-0 rounded-lg border border-stone-200 object-cover" />
          ) : (
            <FileText className="size-4 shrink-0 text-red-700" />
          )}
          <div className="min-w-0">
            <p className="max-w-[168px] truncate font-medium text-stone-800">{att.name}</p>
            <p className="text-[11px] tabular-nums text-stone-500">
              {att.kind === 'image' ? '图片' : `${att.charCount ?? 0} 字`}
            </p>
          </div>
          <button
            type="button"
            aria-label={`移除附件 ${att.name}`}
            onClick={() => onRemove(att.id)}
            className="ml-0.5 inline-flex size-6 items-center justify-center rounded-lg text-stone-400 hover:bg-stone-200/70 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ))}
      {parsing && (
        <div className="inline-flex items-center gap-1.5 rounded-xl border border-stone-200 bg-stone-50 px-3 py-1.5 text-xs text-stone-600">
          <Loader2 className="size-3.5 animate-spin" />
          <span>正在解析附件…</span>
        </div>
      )}
    </div>
  );
}

function countVisibleMessageChars(raw: string): number {
  return raw
    .replace(/^#{1,6}\s+|^>\s+|^(?:[-*+]|\d+\.)\s+/gm, '')
    .replace(/\*\*|__|\*|_|~~|`/g, '')
    .replace(/\s+/g, '').length;
}

function sliceMessagePreview(content: string, lines: string[], maxNonEmpty = 14, maxChars = 650): string {
  let seen = 0;
  let cutIndex = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().length > 0) {
      seen++;
      if (seen >= maxNonEmpty) {
        cutIndex = i + 1;
        break;
      }
    }
  }
  const byLines = lines.slice(0, cutIndex).join('\n');
  if (cutIndex < lines.length && byLines.length <= maxChars * 1.4) {
    return byLines;
  }
  return content.slice(0, maxChars);
}

function MessageBody({ message, sessionImages }: { message: ChatItem; sessionImages?: EditorialSession['sessionImages'] }) {
  const [expanded, setExpanded] = useState(false);
  const lines = message.content.split('\n');
  const nonEmptyLines = lines.filter(line => line.trim().length > 0);
  const totalVisibleChars = countVisibleMessageChars(message.content);
  const previewText = sliceMessagePreview(message.content, lines, 14, 650);
  const shownVisibleChars = countVisibleMessageChars(previewText);
  const remainingVisibleChars = Math.max(0, totalVisibleChars - shownVisibleChars);
  const long = (totalVisibleChars > 1200 || nonEmptyLines.length > 28) && remainingVisibleChars >= 100;
  const text = long && !expanded ? previewText : message.content;
  const toggleLabel = expanded
    ? '收起'
    : `展开全文（共 ${totalVisibleChars} 字，剩余 ${remainingVisibleChars} 字）`;
  return (
    <div className="break-words [overflow-wrap:anywhere]">
      <MessageAttachments attachments={message.attachments} sessionImages={sessionImages} />
      {message.role === 'assistant' ? <MarkdownContent content={text} /> : <div className="whitespace-pre-wrap">{text}</div>}
      {long && (
        <button
          type="button"
          className="mt-1.5 flex items-center gap-1 text-xs tabular-nums text-red-700 hover:text-red-800"
          onClick={() => setExpanded(value => !value)}
        >
          {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          {toggleLabel}
        </button>
      )}
    </div>
  );
}

function extractFilesFromClipboard(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return [];
  const direct = Array.from(clipboardData.files ?? []);
  if (direct.length > 0) return direct;
  const fromItems: File[] = [];
  if (clipboardData.items) {
    for (let i = 0; i < clipboardData.items.length; i++) {
      const item = clipboardData.items[i];
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) fromItems.push(f);
      }
    }
  }
  return fromItems;
}

function buildQuestionBatchSubmission(
  activeBatch: QuestionBatch,
  payload: { batchId: string; slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[] },
): QuestionSubmitPayload {
  const lines = payload.slots.map(slot => {
    const item = activeBatch.items.find(candidate => candidate.gapId === slot.gapId);
    const subject = item?.subject ?? slot.gapId;
    if (slot.choice === 'defer') return `${subject}：无法提供`;
    const option = slot.optionId ? item?.options?.find(candidate => candidate.id === slot.optionId) : undefined;
    return `${subject}：${option?.label ?? slot.value ?? ''}`;
  });
  const subjects = payload.slots.map(
    slot => activeBatch.items.find(item => item.gapId === slot.gapId)?.subject ?? slot.gapId,
  );
  return {
    ...payload,
    text: '[卡片提交记录]\n' + lines.join('\n'),
    bubbleText: `已提交 ${payload.slots.length} 项回答：${subjects.join('、')}`,
  };
}

function parseTimeMs(value: string | undefined): number {
  const time = Date.parse(value ?? '');
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

function extractStreamingText(loading: boolean, latest?: RunHistoryEntry): string {
  if (!loading || !latest) return '';
  const timeline = latest.timeline ?? latest.report?.timeline ?? [];
  let lastToolIdx = -1;
  for (let i = timeline.length - 1; i >= 0; i--) {
    if (timeline[i].type === 'tool.start' || timeline[i].type === 'tool.end') {
      lastToolIdx = i;
      break;
    }
  }
  const sourceEvents = lastToolIdx >= 0 ? timeline.slice(lastToolIdx + 1) : timeline;
  return sourceEvents
    .filter(event => event.type === 'text.delta')
    .map(event => (event.payload as { text?: string }).text ?? '')
    .join('');
}

function filterVisibleRuns(
  runs: RunHistoryEntry[],
  activeBatch: QuestionBatch | undefined,
  latestRunId: string | undefined,
): RunHistoryEntry[] {
  return runs.filter(run => {
    const hasToolEvent = Boolean(
      (run.timeline ?? run.report?.timeline)?.some(e => e.type === 'tool.start' || e.type === 'tool.end'),
    );
    const hasActiveBatch = Boolean(activeBatch) && run.runId === latestRunId;
    return run.events.length > 0 || hasToolEvent || Boolean(run.report?.stop) || hasActiveBatch;
  });
}

function renderMessageTimelineNode(
  message: ChatItem,
  sessionImages?: EditorialSession['sessionImages'],
) {
  const isUser = message.role === 'user';
  const entryAnim = isUser && !message.isHistorical
    ? 'animate-in fade-in slide-in-from-bottom-1 duration-180 motion-reduce:animate-none'
    : '';
  const contentClass = isUser
    ? 'group-[.is-user]:rounded-[18px] group-[.is-user]:rounded-br-md group-[.is-user]:bg-stone-100 px-4 py-3 text-[15px] leading-6 text-stone-800'
    : 'text-[15px] leading-7 text-stone-800';
  return (
    <Message from={message.role} className={`${isUser ? 'ml-auto max-w-[75%]' : 'mr-auto max-w-full'} mb-6 ${entryAnim}`}>
      <div className={`mb-1.5 flex items-center gap-2 text-xs text-stone-500 ${isUser ? 'justify-end' : ''}`}>
        <span className="font-medium">{isUser ? '我' : 'Agent'}</span>
        <span className="tabular-nums">
          {message.timestamp.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
        </span>
      </div>
      <MessageContent className={contentClass}>
        <MessageBody message={message} sessionImages={sessionImages} />
      </MessageContent>
    </Message>
  );
}

function appendStreamingOrThinkingNode(
  items: Array<{ key: string; kind: string; order: number; time: number; node: React.ReactNode }>,
  activeTimelineText: string,
  loading: boolean,
  latestVisible: boolean,
  latestRunId?: string,
): void {
  const runSuffix = latestRunId ?? 'active';
  if (activeTimelineText) {
    items.push({
      key: 'streaming-assistant-' + runSuffix,
      kind: 'assistant',
      order: 4,
      time: Number.MAX_SAFE_INTEGER,
      node: (
        <Message from="assistant" className="mr-auto mb-6 max-w-full">
          <div className="mb-1.5 flex items-center gap-2 text-xs text-stone-500">
            <span className="font-medium">Agent</span>
          </div>
          <MessageContent className="text-[15px] leading-7 text-stone-800">
            <MarkdownContent content={activeTimelineText} isAnimating />
          </MessageContent>
        </Message>
      ),
    });
    return;
  }
  if (loading && !latestVisible) {
    items.push({
      key: 'thinking-assistant-' + runSuffix,
      kind: 'assistant',
      order: 4,
      time: Number.MAX_SAFE_INTEGER,
      node: (
        <Message from="assistant" className="mr-auto mb-6 max-w-full">
          <div className="mb-1.5 flex items-center gap-2 text-xs text-stone-500">
            <span className="font-medium">Agent</span>
          </div>
          <MessageContent className="pt-0.5">
            <div className="agent-step-enter inline-flex items-center gap-2 rounded-full border border-stone-200/90 bg-white px-3 py-1.5 text-xs shadow-[0_1px_2px_rgb(28_25_23/4%)]">
              <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
                <span className="agent-orb-pulse absolute inline-flex h-full w-full rounded-full bg-red-600" />
                <span className="relative inline-flex size-2.5 rounded-full bg-red-600" />
              </span>
              <span className="agent-text-shimmer font-medium">正在思考…</span>
            </div>
          </MessageContent>
        </Message>
      ),
    });
  }
}

function ConversationTimelineView({
  messages,
  visibleRuns,
  latest,
  session,
  loading,
  pipelineLoading,
  activeBatch,
  activeTimelineText,
  onStopAction,
  onOpenWorkspace,
  onSubmitBatch,
}: {
  messages: ChatItem[];
  visibleRuns: RunHistoryEntry[];
  latest?: RunHistoryEntry;
  session?: EditorialSession;
  loading: boolean;
  pipelineLoading: boolean;
  activeBatch?: QuestionBatch;
  activeTimelineText: string;
  onStopAction: (action: StopAction) => void;
  onOpenWorkspace: (tab: WorkspaceTab) => void;
  onSubmitBatch: (payload: { batchId: string; slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[] }) => void;
}) {
  const latestRunId = latest?.runId;
  const latestVisible = Boolean(latest) && visibleRuns.some(run => run.runId === latestRunId);
  const embeddedBatchInRun = Boolean(activeBatch) && latestVisible;
  const retryReason = loading ? '本轮仍在进行，完成后可操作。' : undefined;
  const qBusy = loading || pipelineLoading;
  const items: Array<{ key: string; kind: string; order: number; time: number; node: React.ReactNode }> = [
    ...messages.map(message => ({
      key: message.role + '-' + message.timestamp.toISOString(),
      kind: message.role,
      order: 0,
      time: message.timestamp.getTime(),
      node: renderMessageTimelineNode(message, session?.sessionImages),
    })),
    ...visibleRuns.map(run => {
      const isLatest = run.runId === latestRunId;
      return {
        key: run.runId,
        kind: 'run',
        order: 1,
        time: parseTimeMs(run.report?.startedAt),
        node: (
          <div className="mb-5">
            <AgentRunCard
              report={run.report}
              events={run.events}
              timeline={run.timeline ?? run.report?.timeline}
              active={loading && isLatest}
              candidateRevision={run.candidateRevision ?? session?.candidate?.revision}
              onStopAction={onStopAction}
              retryBlockedReason={retryReason}
              activeBatch={isLatest ? activeBatch : undefined}
              questionDisabled={qBusy}
              questionProcessing={qBusy}
              onQuestionSubmit={isLatest ? onSubmitBatch : undefined}
              onOpenWorkspace={onOpenWorkspace}
            />
          </div>
        ),
      };
    }),
  ];

  appendStreamingOrThinkingNode(items, activeTimelineText, loading, latestVisible, latestRunId);
  items.sort((a, b) => a.time - b.time || a.order - b.order);

  return (
    <>
      {items.map(item => (
        <div key={item.key} data-timeline-kind={item.kind}>
          {item.node}
        </div>
      ))}
      {activeBatch && !embeddedBatchInRun && (
        <div className="mb-5">
          <QuestionBatchCard
            key={activeBatch.id}
            batch={activeBatch}
            disabled={qBusy}
            processing={qBusy}
            onSubmit={onSubmitBatch}
          />
        </div>
      )}
    </>
  );
}

function useTopicSuggestions(): TopicSuggestion[] {
  const [suggestions, setSuggestions] = useState<TopicSuggestion[]>(() => {
    const smart = getSmartTopicSuggestions();
    const cached = getCachedSuggestions();
    if (!cached?.length) return smart;
    return cached.map((prompt, idx) => ({
      tag: smart[idx]?.tag ?? '近期热点',
      dateLabel: smart[idx]?.dateLabel ?? '智能推荐',
      prompt,
    }));
  });
  useEffect(() => {
    if (isWebApp) return;
    let cancelled = false;
    prefetchSuggestions().then(result => {
      if (!cancelled && result.length) {
        const smart = getSmartTopicSuggestions();
        setSuggestions(
          result.map((prompt, idx) => ({
            tag: smart[idx]?.tag ?? '近期热点',
            dateLabel: smart[idx]?.dateLabel ?? '智能推荐',
            prompt,
          })),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return suggestions;
}

function ConversationEmptyHero({
  auditOnly,
  loading,
  suggestions,
  onSelectPrompt,
}: {
  auditOnly: boolean;
  loading: boolean;
  suggestions: TopicSuggestion[];
  onSelectPrompt: (prompt: string) => void;
}) {
  return (
    <ConversationEmptyState className="justify-start pb-8 pt-12">
      <div className="mb-5">
        <AgentAnimatedIcon variant="hero" active={loading} />
      </div>
      <h1 className="text-2xl font-semibold tracking-tight text-stone-900">
        {auditOnly ? '粘贴需要审核的稿件' : '开始一篇新创作'}
      </h1>
      <div className="mx-auto mt-7 grid w-full max-w-2xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
        {suggestions.map(item => (
          <button
            key={item.prompt}
            type="button"
            onClick={() => onSelectPrompt(item.prompt)}
            className="group flex flex-col justify-start rounded-2xl border border-stone-200/90 bg-white p-4 text-left shadow-[0_1px_3px_rgb(28_25_23/4%)] transition-all duration-150 hover:-translate-y-0.5 hover:border-red-200/90 hover:bg-red-50/25 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-800/90">
                <span className="size-1.5 rounded-full bg-red-700/80" aria-hidden="true" />
                {item.tag}
              </span>
              <span className="text-[11px] tabular-nums text-stone-400">{item.dateLabel}</span>
            </div>
            <p className="mt-2.5 text-[13.5px] leading-relaxed text-stone-700 group-hover:text-stone-900">{item.prompt}</p>
          </button>
        ))}
      </div>
    </ConversationEmptyState>
  );
}

async function parseFilesWithToast(incoming: File[]): Promise<ParsedAttachment[]> {
  const parsed: ParsedAttachment[] = [];
  for (const file of incoming) {
    try {
      parsed.push(await parseUploadedFile(file));
    } catch (err) {
      showToast(err instanceof Error ? err.message : '解析文件失败', 'error');
    }
  }
  return parsed;
}

function useComposerAttachments(
  sessionId: string | undefined,
  inputValue: string,
  loading: boolean,
  pipelineLoading: boolean,
  onSend: (attachments?: ParsedAttachment[]) => void,
) {
  const [pendingAttachments, setPendingAttachments] = useState<ParsedAttachment[]>([]);
  const pendingAttachmentsRef = useRef<ParsedAttachment[]>([]);
  const [parsingAttachment, setParsingAttachment] = useState(false);

  useEffect(() => {
    pendingAttachmentsRef.current = [];
    setPendingAttachments([]);
  }, [sessionId]);

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (!incoming.length) return;
    setParsingAttachment(true);
    try {
      const parsed = await parseFilesWithToast(incoming);
      if (parsed.length > 0) {
        setPendingAttachments(prev => {
          const next = [...prev, ...parsed].slice(0, 6);
          pendingAttachmentsRef.current = next;
          return next;
        });
      }
    } finally {
      setParsingAttachment(false);
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setPendingAttachments(prev => {
      const next = prev.filter(item => item.id !== id);
      pendingAttachmentsRef.current = next;
      return next;
    });
  };

  const handleComposerSubmit = () => {
    if (loading || pipelineLoading || parsingAttachment) return;
    const currentAttachments = pendingAttachmentsRef.current;
    if (!inputValue.trim() && currentAttachments.length === 0) return;
    pendingAttachmentsRef.current = [];
    setPendingAttachments([]);
    onSend(currentAttachments.length > 0 ? currentAttachments : undefined);
  };

  const handleTextareaPaste: React.ClipboardEventHandler<HTMLTextAreaElement> = event => {
    const files = extractFilesFromClipboard(event.clipboardData);
    if (files.length > 0) {
      event.preventDefault();
      void handleFilesSelected(files);
    }
  };

  return {
    pendingAttachments,
    parsingAttachment,
    handleFilesSelected,
    handleRemoveAttachment,
    handleComposerSubmit,
    handleTextareaPaste,
  };
}

function isSendDisabled(
  loading: boolean,
  pipelineLoading: boolean,
  parsingAttachment: boolean,
  inputValue: string,
  attachmentCount: number,
): boolean {
  if (loading) return false;
  if (pipelineLoading || parsingAttachment) return true;
  return !inputValue.trim() && attachmentCount === 0;
}

function ConversationComposerFooter({
  session,
  inputValue,
  loading,
  pipelineLoading,
  onInputChange,
  onSend,
  onStop,
  onOpenWorkspace,
  sessionId,
  queuedMessages,
  onSteer,
  onFollowUp,
  onRemoveQueued,
}: {
  session?: EditorialSession;
  inputValue: string;
  loading: boolean;
  pipelineLoading: boolean;
  onInputChange: (value: string) => void;
  onSend: (attachments?: ParsedAttachment[]) => void;
  onStop: () => void;
  onOpenWorkspace: (tab: WorkspaceTab) => void;
  sessionId?: string;
  queuedMessages?: QueuedAgentMessage[];
  onSteer?: (text: string) => void;
  onFollowUp?: (text: string) => void;
  onRemoveQueued?: (id: string) => void;
}) {
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const {
    pendingAttachments,
    parsingAttachment,
    handleFilesSelected,
    handleRemoveAttachment,
    handleComposerSubmit,
    handleTextareaPaste,
  } = useComposerAttachments(sessionId, inputValue, loading, pipelineLoading, onSend);

  const sendDisabled = isSendDisabled(loading, pipelineLoading, parsingAttachment, inputValue, pendingAttachments.length);
  const uploadDisabled = loading || pipelineLoading || parsingAttachment;
  const canQueueInput = loading && !pipelineLoading && inputValue.trim().length > 0 && Boolean(onSteer || onFollowUp);
  const ringClass = dragOver
    ? '[&>[data-slot=input-group]]:border-red-500 [&>[data-slot=input-group]]:ring-2 [&>[data-slot=input-group]]:ring-red-200'
    : '[&>[data-slot=input-group]]:border-stone-300';
  const placeholderText = loading
    ? '运行中可输入纠偏指令，或点击「排队」追加下一步任务…'
    : (isWebApp ? '输入写作需求，或上传/粘贴 Word 文档与截图' : undefined);
  const submitLabel = loading ? '停止生成' : '发送给 AI';
  const submitType = loading ? 'button' : 'submit';
  const handleRunningKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement> = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && inputValue.trim() && onSteer) {
      event.preventDefault();
      onSteer(inputValue);
    }
  };

  return (
    <div
      className="shrink-0 border-t border-stone-200/70 bg-stone-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      onDragOver={event => {
        if (event.dataTransfer?.types?.includes('Files')) {
          event.preventDefault();
          event.stopPropagation();
          setDragOver(true);
        }
      }}
      onDragLeave={event => {
        event.stopPropagation();
        setDragOver(false);
      }}
      onDrop={event => {
        if (event.dataTransfer?.files?.length) {
          event.preventDefault();
          event.stopPropagation();
          setDragOver(false);
          void handleFilesSelected(event.dataTransfer.files);
        }
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPT_ATTACHMENT_TYPES}
        aria-label="选择上传文件或图片"
        className="hidden"
        onChange={event => {
          if (event.currentTarget.files?.length) {
            void handleFilesSelected(event.currentTarget.files);
          }
          event.currentTarget.value = '';
        }}
      />
      {session?.layout && (
        <button
          className="mx-auto mb-2 flex min-h-11 w-full max-w-[760px] items-center justify-between text-left text-sm text-red-800 md:hidden"
          onClick={() => onOpenWorkspace('preview')}
        >
          <span>排版已生成 · 第 {session.candidate?.revision ?? 1} 版</span>
          <span>查看预览</span>
        </button>
      )}
      {Boolean(queuedMessages?.length) && (
        <div className="mx-auto mb-2 flex max-w-[760px] flex-wrap items-center gap-1.5" aria-label="运行中指令队列">
          {queuedMessages!.map(item => (
            <span
              key={item.id}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-stone-200 bg-white px-2.5 py-1 text-xs text-stone-700 shadow-2xs"
            >
              <span className={`rounded px-1 py-0.5 text-[10px] font-medium ${item.mode === 'steer' ? 'bg-red-50 text-red-700' : 'bg-stone-100 text-stone-600'}`}>
                {item.mode === 'steer' ? '纠偏' : '排队'}
              </span>
              <span className="max-w-[220px] truncate">{item.text}</span>
              {onRemoveQueued && (
                <button
                  type="button"
                  aria-label={`移除队列指令 ${item.text}`}
                  onClick={() => onRemoveQueued(item.id)}
                  className="text-stone-400 hover:text-stone-700"
                >
                  <X className="size-3" />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <PromptInput
        aria-label="写作输入区"
        onSubmit={handleComposerSubmit}
        className={`mx-auto max-w-[760px] [&>[data-slot=input-group]]:h-auto [&>[data-slot=input-group]]:min-h-[64px] [&>[data-slot=input-group]]:flex-col [&>[data-slot=input-group]]:items-stretch [&>[data-slot=input-group]]:rounded-2xl [&>[data-slot=input-group]]:bg-white [&>[data-slot=input-group]]:shadow-[0_1px_2px_rgb(28_25_23/4%),0_8px_24px_rgb(28_25_23/6%)] [&>[data-slot=input-group]]:focus-within:border-red-400 [&>[data-slot=input-group]]:focus-within:ring-2 [&>[data-slot=input-group]]:focus-within:ring-red-200 ${ringClass}`}
      >
        <PromptInputBody className="flex w-full flex-col">
          <PendingAttachmentStrip attachments={pendingAttachments} parsing={parsingAttachment} onRemove={handleRemoveAttachment} />
          <div className="relative flex w-full items-end">
            <PromptInputTextarea
              aria-label="写作需求或现有稿件"
              placeholder={placeholderText}
              value={inputValue}
              onChange={event => onInputChange(event.target.value)}
              onPaste={handleTextareaPaste}
              disabled={pipelineLoading}
              {...(loading && onSteer ? { onKeyDown: handleRunningKeyDown } : {})}
              className={`min-h-[64px] max-h-[216px] w-full resize-y px-4 py-3 text-base leading-6 [field-sizing:content] ${canQueueInput ? 'pr-48' : 'pr-28'}`}
              rows={3}
            />
            {canQueueInput && onSteer && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onSteer(inputValue)}
                className="absolute bottom-3.5 right-32 h-9 rounded-lg border-red-200 bg-red-50/70 px-2.5 text-xs text-red-700 hover:bg-red-100"
              >
                纠偏
              </Button>
            )}
            {canQueueInput && onFollowUp && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onFollowUp(inputValue)}
                className="absolute bottom-3.5 right-16 h-9 rounded-lg px-2.5 text-xs text-stone-700"
              >
                排队
              </Button>
            )}
            {!canQueueInput && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="上传文件或图片"
                title="上传 Word (.docx)、文本或图片截图"
                disabled={uploadDisabled}
                onClick={() => fileInputRef.current?.click()}
                className="absolute bottom-3 right-16 size-11 rounded-xl text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:ring-2 focus-visible:ring-red-500"
              >
                <Paperclip className="size-4" />
              </Button>
            )}
            <PromptInputSubmit
              aria-label={submitLabel}
              type={submitType}
              onClick={loading ? onStop : undefined}
              disabled={sendDisabled}
              className="absolute bottom-3 right-3 size-11 rounded-xl bg-red-700 text-white hover:bg-red-800"
            >
              {loading ? <Square className="h-4 w-4" /> : <Send className="h-4 w-4" />}
            </PromptInputSubmit>
          </div>
        </PromptInputBody>
      </PromptInput>
    </div>
  );
}

export default function ConversationPanel({
  sessionId,
  messages,
  runs,
  session,
  inputValue,
  loading,
  pipelineLoading,
  chatError,
  activeBatch,
  notice,
  onInputChange,
  onSend,
  onStop,
  onRetry,
  onOpenWorkspace,
  onStopAction,
  onQuestionSubmit,
  queuedMessages,
  onSteer,
  onFollowUp,
  onRemoveQueued,
}: Props) {
  const suggestions = useTopicSuggestions();
  const submitQuestionBatch = (payload: {
    batchId: string;
    slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[];
  }) => {
    if (!activeBatch) return;
    onQuestionSubmit?.(buildQuestionBatchSubmission(activeBatch, payload));
  };

  const latest = runs[runs.length - 1];
  const activeTimelineText = extractStreamingText(loading, latest);
  const visibleRuns = filterVisibleRuns(runs, activeBatch, latest?.runId);

  return (
    <div className="flex h-full min-h-0 flex-col bg-stone-50">
      <Conversation key={sessionId ?? session?.sessionId ?? 'default'} className="min-h-0 flex-1" initial="instant" resize="instant">
        <ConversationContent className="mx-auto max-w-[760px] gap-0 px-4 py-6">
          {!messages.length ? (
            <ConversationEmptyHero
              auditOnly={session?.mode === 'audit_only'}
              loading={loading}
              suggestions={suggestions}
              onSelectPrompt={onInputChange}
            />
          ) : (
            <ConversationTimelineView
              messages={messages}
              visibleRuns={visibleRuns}
              latest={latest}
              session={session}
              loading={loading}
              pipelineLoading={pipelineLoading}
              activeBatch={activeBatch}
              activeTimelineText={activeTimelineText}
              onStopAction={onStopAction}
              onOpenWorkspace={onOpenWorkspace}
              onSubmitBatch={submitQuestionBatch}
            />
          )}
        </ConversationContent>
        <ConversationScrollButton aria-label="回到最新" className="h-10 w-auto bg-white px-3 text-xs shadow-sm">
          回到最新
        </ConversationScrollButton>
      </Conversation>
      <div>
        {notice && (
          <p role="status" className="motion-panel-enter mx-4 mb-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {notice}
          </p>
        )}
      </div>
      {chatError && (
        <div className="motion-panel-enter mx-4 mb-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          <span>{chatError}</span>
          <Button variant="ghost" size="sm" className="ml-2" onClick={onRetry}>
            重试
          </Button>
        </div>
      )}
      <ConversationComposerFooter
        session={session}
        sessionId={sessionId}
        inputValue={inputValue}
        loading={loading}
        pipelineLoading={pipelineLoading}
        onInputChange={onInputChange}
        onSend={onSend}
        onStop={onStop}
        onOpenWorkspace={onOpenWorkspace}
        queuedMessages={queuedMessages}
        onSteer={onSteer}
        onFollowUp={onFollowUp}
        onRemoveQueued={onRemoveQueued}
      />
    </div>
  );
}
