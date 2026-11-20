import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sparkles, Send, Square, ArrowDown, ChevronDown, ChevronUp } from 'lucide-react';
import { getDateBasedSuggestions, getCachedSuggestions, prefetchSuggestions } from '@/lib/dateSuggestions';
import { isWebApp } from '@/lib/platform';
import type { EditorialSession, ToolResult } from '@/lib/editorialTypes';
import type { RunReport, AnswerChoice, QuestionBatch, StopAction } from '@/lib/editorialTypesV3';
import type { AuditRecord } from '@/types';
import type { WorkspaceTab } from './WorkspacePanel';
import AgentRunCard from './AgentRunCard';
import { QuestionBatchCard } from './QuestionBatchCard';

interface Message { role: 'user' | 'assistant'; content: string; timestamp: Date; isHistorical?: boolean }
export interface RunHistoryEntry { runId: string; events: ToolResult[]; report?: RunReport; candidateRevision?: number }
interface Props {
  messages: Message[];
  runs: RunHistoryEntry[];
  session?: EditorialSession;
  records: AuditRecord[];
  inputValue: string;
  loading: boolean;
  pipelineLoading: boolean;
  chatScrollRef: React.RefObject<HTMLDivElement | null>;
  chatError: string | null;
  activeBatch?: QuestionBatch;
  notice?: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onRetry: () => void;
  onPreviewInput?: () => void;
  onOpenWorkspace: (tab: WorkspaceTab) => void;
  onStopAction: (action: StopAction) => void;
  onQuestionSubmit?: (payload: { batchId: string; slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[]; text: string; bubbleText?: string }) => void;
  onContinueWriting?: () => void;
}

function MessageBody({ message }: { message: Message }) {
  const [expanded, setExpanded] = useState(false);
  const lines = message.content.split('\n');
  const long = message.content.length > 1200 || lines.length > 20;
  const text = long && !expanded ? lines.slice(0, 12).join('\n') : message.content;
  return <div className="whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
    {text}
    {long && <button className="mt-1 flex items-center gap-1 text-xs text-red-700" onClick={() => setExpanded(value => !value)}>{expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}{expanded ? '收起' : `展开全文（${message.content.length}字）`}</button>}
  </div>;
}

export default function ConversationPanel({ messages, runs, session, records, inputValue, loading, pipelineLoading, chatScrollRef, chatError, activeBatch, notice, onInputChange, onSend, onStop, onRetry, onPreviewInput, onOpenWorkspace, onStopAction, onQuestionSubmit, onContinueWriting }: Props) {
  const [suggestions, setSuggestions] = useState<string[]>(() => getCachedSuggestions() ?? getDateBasedSuggestions());
  const [follow, setFollow] = useState(true);
  const [atBottom, setAtBottom] = useState(true);
  const scrollToBottom = () => { if (chatScrollRef.current) chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight; };
  useEffect(() => { if (follow) scrollToBottom(); }, [messages, runs, follow]);
  useEffect(() => { if (isWebApp) return; let cancelled = false; prefetchSuggestions().then(result => { if (!cancelled) setSuggestions(result); }); return () => { cancelled = true; }; }, []);
  const latest = runs[runs.length - 1];
  const orderedRecords = [...records].sort((a, b) => a.createdAt - b.createdAt);
  const timeValue = (value: string | undefined) => {
    const time = Date.parse(value ?? '');
    return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
  };
  const layoutMilestone = (run?: RunHistoryEntry) => session?.layout ? <button onClick={() => onOpenWorkspace('preview')} className="mb-4 flex w-full items-center justify-between rounded-lg border border-stone-200 bg-white px-3 py-2 text-left text-sm text-stone-700 hover:border-red-200"><span>第 {run?.candidateRevision ?? session.candidate?.revision ?? 1} 版 · {session.layout.fallbackReason ? '已回退模板' : session.layout.themeId === 'free-html' ? '自由 HTML 排版' : '模板排版'}</span><span className="text-red-700">查看预览</span></button> : null;
  const handleScroll = (node: HTMLDivElement) => {
    const bottom = node.scrollHeight - node.scrollTop - node.clientHeight < 80;
    setAtBottom(bottom);
    if (!bottom) setFollow(false);
  };
  return (
    <div className="flex h-full min-h-0 flex-col bg-stone-50">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-stone-100 px-4 md:h-14">
        <Sparkles className="h-4 w-4 text-red-600" />
        <p className="text-sm font-semibold text-stone-800">AI 创作助手</p>
        {session?.mode === 'audit_only' && <Badge variant="outline">纯审核 · 不修改原文</Badge>}
      </div>
      <div className="relative min-h-0 flex-1">
        <ScrollArea viewportRef={chatScrollRef} onViewportScroll={event => handleScroll(event.currentTarget)} className="h-full">
          <div className="mx-auto max-w-[760px] px-4 py-5">
            {!messages.length ? <div className="pb-8 pt-12 text-center">
              <h1 className="text-2xl font-semibold text-stone-900">{session?.mode === 'audit_only' ? '粘贴需要审核的稿件' : '开始一篇新创作'}</h1>
              <p className="mt-2 text-sm text-stone-600">可写作、只审核，或直接排版现有稿件</p>
              <div className="mx-auto mt-8 grid max-w-xl gap-2 text-left sm:grid-cols-2">{suggestions.map(suggestion => <button key={suggestion} className="rounded-lg border border-stone-200 bg-white px-3 py-3 text-left text-sm text-stone-600 hover:border-red-200 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500" onClick={() => onInputChange(suggestion)}>{suggestion}</button>)}</div>
            </div> : (() => {
              const timeline = [
                ...messages.map(message => ({ key: 'message-' + message.timestamp.toISOString(), kind: message.role, order: 0, time: message.timestamp.getTime(), node: <article className={`${message.role === 'user' ? 'ml-auto' : 'mr-auto'} mb-7 ${message.role === 'user' ? 'max-w-[75%]' : 'max-w-full'} ${message.isHistorical ? '' : 'animate-in fade-in slide-in-from-bottom-1 duration-180 motion-reduce:animate-none'}`}>
                  <div className="mb-1.5 flex items-center gap-2 text-xs text-stone-500"><span className="font-medium">{message.role === 'user' ? '我' : 'Agent'}</span><span>{message.timestamp.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span></div>
                  <div className={message.role === 'user' ? 'rounded-[18px] rounded-br-md bg-stone-100 px-4 py-3 text-[15px] leading-6 text-stone-800' : 'text-[15px] leading-7 text-stone-800'}><MessageBody message={message} /></div>
                </article> })),
                ...runs.map(run => ({ key: run.runId, kind: 'run', order: 1, time: timeValue(run.report?.startedAt), node: <div className="mb-5"><AgentRunCard report={run.report} events={run.events} active={loading && run.runId === latest?.runId} candidateRevision={run.candidateRevision ?? session?.candidate?.revision} onStopAction={onStopAction} retryBlockedReason={loading ? '本轮仍在进行，完成后可操作。' : undefined} /></div> })),
                ...orderedRecords.map((record, index) => ({ key: record.id, kind: 'audit', order: 2, time: record.createdAt, node: <button onClick={() => onOpenWorkspace('audit')} className="mb-4 flex w-full items-center justify-between rounded-lg border border-stone-200 bg-white px-3 py-2 text-left text-sm text-stone-700 hover:border-red-200"><span>审核报告 · 第 {index + 1} 轮 · {record.resultJson.parseStatus === 'failed' ? '解析异常' : `${record.resultJson.issues.length} 条问题`}</span><span className="text-red-700">查看报告</span></button> })),
                ...runs.filter(run => run.events.some(event => event.tool === 'layout')).map(run => ({ key: 'layout-' + run.runId, kind: 'layout', order: 3, time: timeValue(run.report?.endedAt), node: layoutMilestone(run) })),
                ...(!runs.some(run => run.events.some(event => event.tool === 'layout')) && session?.layout ? [{ key: 'layout-current', kind: 'layout', order: 3, time: Number.MAX_SAFE_INTEGER, node: layoutMilestone() }] : []),
              ].sort((a, b) => a.time - b.time || a.order - b.order);
              return timeline.map(item => <div key={item.key} data-timeline-kind={item.kind}>{item.node}</div>);
            })()}
          </div>
        </ScrollArea>
        {!atBottom && <Button size="sm" variant="outline" className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-white shadow-sm" onClick={() => { setFollow(true); setAtBottom(true); scrollToBottom(); }}><ArrowDown data-icon="inline-start" />回到最新</Button>}
      </div>
      <div>
        {notice && <p role="status" className="mx-4 mb-2 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{notice}</p>}
        {activeBatch && <div className="max-h-[45vh] shrink-0 overflow-y-auto px-4 pb-3"><QuestionBatchCard key={activeBatch.id} batch={activeBatch} disabled={loading || pipelineLoading} processing={loading || pipelineLoading} onSubmit={payload => {
          const text = '[卡片提交记录]\n' + payload.slots.map(slot => {
            const item = activeBatch.items.find(candidate => candidate.gapId === slot.gapId);
            if (slot.choice === 'defer') return (item?.subject ?? slot.gapId) + '：无法提供';
            const option = slot.optionId ? item?.options?.find(candidate => candidate.id === slot.optionId) : undefined;
            return (item?.subject ?? slot.gapId) + '：' + (option?.label ?? slot.value ?? '');
          }).join('\n');
          const subjects = payload.slots.map(slot => activeBatch.items.find(item => item.gapId === slot.gapId)?.subject ?? slot.gapId);
          const bubbleText = `已提交 ${payload.slots.length} 项回答：${subjects.join('、')}`;
          if (text) onQuestionSubmit?.({ ...payload, text, bubbleText });
        }} /></div>}
      </div>
      {chatError && <div className="mx-4 mb-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"><span>{chatError}</span><Button variant="ghost" size="sm" className="ml-2" onClick={onRetry}>重试</Button></div>}
      <div className="shrink-0 border-t border-stone-100 bg-stone-50 p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {session?.mode === 'audit_only' && <div className="mb-2 flex items-center gap-2"><Badge variant="outline">纯审核 · 不修改原文</Badge>{onContinueWriting && <button className="min-h-11 text-xs text-red-700 underline" onClick={onContinueWriting}>退出纯审核，继续写作</button>}</div>}
        {session?.layout && <button className="mx-auto mb-2 flex min-h-11 w-full max-w-[760px] items-center justify-between text-left text-sm text-red-800 md:hidden" onClick={() => onOpenWorkspace('preview')}><span>排版已生成 · 第 {session.candidate?.revision ?? 1} 版</span><span>查看预览</span></button>}
        <div className="relative mx-auto max-w-[760px]">
          <Textarea aria-label="写作需求或现有稿件" placeholder={isWebApp ? '输入写作需求，或粘贴现有稿件' : undefined} value={inputValue} onChange={event => onInputChange(event.target.value)}
            onKeyDown={event => { if (loading || pipelineLoading || event.nativeEvent.isComposing) return; if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); onSend(); } }}
            disabled={pipelineLoading} className="min-h-[52px] max-h-[216px] w-full resize-y rounded-2xl border-stone-300 bg-white px-4 py-3 pr-14 text-base leading-6 shadow-[0_1px_2px_rgb(28_25_23/4%),0_8px_24px_rgb(28_25_23/6%)] [field-sizing:content] focus-visible:border-red-400 focus-visible:ring-2 focus-visible:ring-red-200" rows={3} />
          <Button aria-label={loading ? '停止生成' : '发送给 AI'} onClick={loading ? onStop : onSend} disabled={!loading && (pipelineLoading || !inputValue.trim())} className="absolute bottom-2 right-3 size-11 rounded-xl bg-red-700 text-white hover:bg-red-800">
            {loading ? <Square className="h-4 w-4" /> : <Send className="h-4 w-4" />}
          </Button>
        </div>
        <div className="mx-auto mt-2 flex max-w-[760px] flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
          {onPreviewInput && <button type="button" onClick={onPreviewInput} disabled={loading || pipelineLoading || !inputValue.trim()} className="min-h-11 text-red-800 underline underline-offset-4 disabled:text-stone-400">排版现有稿件</button>}
          <span>Enter 发送 · Shift+Enter 换行</span>
        </div>
      </div>
    </div>
  );
}
