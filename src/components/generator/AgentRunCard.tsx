import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Message, MessageContent } from '@/components/ai-elements/message';
import type { StreamToolCall, StreamChatResult } from '@/lib/streamChat';
import { CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tool, ToolContent } from '@/components/ai-elements/tool';
import { AlertCircle, CheckCircle2, ChevronDown, Clock3, Loader2, Search, FileText, ScanText, LayoutList, HelpCircle, Send, Wrench } from 'lucide-react';
import type { RunReport, AgentRunEvent } from '@/lib/editorialTypesV3';
import type { ToolResult } from '@/lib/editorialTypes';
import { EditorialFailureCard } from './EditorialFailureCard';
import type { StopAction } from '@/lib/editorialTypesV3';

const LABELS: Record<string, string> = { search: '检索素材', read: '读取素材', write: '撰写与修订', audit: '审核', review: '交付检查', layout: '排版', ask: '追问', submit: '提交', decide: '决定下一步', preflight: '任务预检', extract: '提取信息', repair: '结构修复', mapping: '回答映射' };
const icons: Record<string, typeof Search> = { search: Search, read: FileText, write: FileText, audit: ScanText, review: ScanText, layout: LayoutList, ask: HelpCircle, submit: Send };

function Step({ event, index }: { event: ToolResult; index: number }) {
  const Icon = icons[event.tool] ?? Wrench;
  const failed = event.status === 'failed' || event.status === 'rejected';
  return (
    <li className="flex items-start gap-2 py-2 text-sm">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2"><span className="font-medium text-stone-800">{LABELS[event.tool] ?? event.tool}</span><span className={failed ? 'text-red-700' : 'text-stone-500'}>{failed ? '失败' : event.status === 'no_progress' ? '未变更' : '已完成'}</span></div>
        <p className="mt-0.5 truncate text-xs text-stone-500">{event.tool === 'audit' && event.audit ? `本轮发现 ${event.audit.issues.length} 条问题` : event.code.replace(/_/g, ' ')}</p>
        <details className="mt-1 text-xs text-stone-500"><summary className="cursor-pointer">技术详情</summary><code className="mt-1 block whitespace-pre-wrap break-words">{event.code}{event.diagnostics.length ? `\n${event.diagnostics.map(item => item.message).join('\n')}` : ''}</code></details>
      </div>
      <span className="text-xs text-stone-500">#{index + 1}</span>
    </li>
  );
}

function TimelineSteps({ events }: { events: AgentRunEvent[] }) {
  return <ol className="divide-y divide-stone-100">{events.filter(event => event.type !== 'run.end').map(event => {
    if (event.type === 'text.delta') {
      const payload = event.payload as { text?: string; status?: string };
      return payload.text ? <li key={event.seq} className="py-2 text-sm leading-6 text-stone-800"><span className="mr-2 text-xs text-stone-500">回复</span><span className="whitespace-pre-wrap">{payload.text}</span>{payload.status === 'streaming' && <Loader2 className="ml-1 inline h-3 w-3 animate-spin motion-reduce:animate-none" />}</li> : null;
    }
    if (event.type === 'tool.start') {
      const { call } = event.payload as { call: { name: string; arguments: string } };
      return <li key={event.seq} className="py-2 text-sm"><div className="flex items-center gap-2"><Wrench className="h-4 w-4 text-stone-500" /><span className="font-medium">{LABELS[call.name] ?? call.name}</span><span className="text-stone-500">调用</span></div><details className="mt-1 text-xs text-stone-500"><summary className="cursor-pointer">调用参数</summary><code className="whitespace-pre-wrap break-words">{call.arguments}</code></details></li>;
    }
    const { result } = event.payload as { result: { tool: string; status: string; code: string } };
    return <li key={event.seq} className="py-2 text-sm"><div className="flex items-center gap-2"><CheckCircle2 className={`h-4 w-4 ${result.status === 'progress' ? 'text-green-700' : 'text-amber-700'}`} /><span className="font-medium">{LABELS[result.tool] ?? result.tool}</span><span className={result.status === 'progress' ? 'text-stone-500' : 'text-amber-700'}>{result.status === 'progress' ? '已完成' : '未执行'}</span></div><p className="mt-0.5 text-xs text-stone-500">{result.code.replace(/_/g, ' ')}</p></li>;
  })}</ol>;
}

interface Props {
  report?: RunReport;
  timeline?: AgentRunEvent[];
  events: ToolResult[];
  active: boolean;
  candidateRevision?: number;
  onStopAction: (action: StopAction) => void;
  retryBlockedReason?: string;
  streamingText?: string;
  streamToolCalls?: StreamToolCall[];
  streamInterrupted?: StreamChatResult['interrupted'];
  onStreamRetry?: () => void;
  onStreamStop?: () => void;
}

export default function AgentRunCard({ report, timeline, events, active, candidateRevision, onStopAction, retryBlockedReason, streamingText, streamToolCalls = [], streamInterrupted, onStreamRetry, onStreamStop }: Props) {
  const [open, setOpen] = useState(active);
  const userToggled = useRef(false);
  const wasActive = useRef(active);
  useEffect(() => {
    if (active) setOpen(true);
    else if (wasActive.current && !userToggled.current && report?.outcome === 'ready' && !report.stop) setOpen(false);
    wasActive.current = active;
  }, [active, report]);
  const latest = events[events.length - 1];
  const status = streamInterrupted ? '已中断' : active ? '进行中' : report?.stop ? '失败' : report?.outcome === 'ready' ? '已完成' : report?.outcome === 'cancelled' ? '已停止' : '等待用户';
  const modelStage = report?.modelCalls[report.modelCalls.length - 1]?.stage;
  const stage = latest ? LABELS[latest.tool] ?? latest.tool : modelStage ? LABELS[modelStage.split(':')[0]] ?? '任务处理' : report?.stop ? '任务未完成' : '准备中';
  return (
    <section aria-label="Agent 运行轨迹" className="rounded-xl border border-stone-200 bg-white">
      <span className="sr-only" aria-live="polite">Agent {status}，{stage}</span>
      {streamingText && <Message from="assistant" className="mb-3 max-w-full px-3 pt-3"><MessageContent className="whitespace-pre-wrap text-sm leading-6">{streamingText}</MessageContent></Message>}
      {active && onStreamStop && <Button variant="ghost" size="sm" className="mb-2 ml-3" onClick={onStreamStop}>停止生成</Button>}
      <Tool open={open} onOpenChange={value => { userToggled.current = true; setOpen(value); }} className="mb-0 rounded-xl border-stone-200 bg-white">
        <CollapsibleTrigger className="flex w-full items-center gap-2 px-3 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
          {streamInterrupted ? <AlertCircle className="h-4 w-4 text-amber-600" /> : active ? <Loader2 className="h-4 w-4 animate-spin text-red-600 motion-reduce:animate-none" /> : report?.stop ? <AlertCircle className="h-4 w-4 text-red-600" /> : report?.outcome === 'ready' ? <CheckCircle2 className="h-4 w-4 text-green-700" /> : <Clock3 className="h-4 w-4 text-stone-500" />}
          <span className="text-sm font-medium text-stone-900">Agent · {status}</span>
          <Badge variant="outline" className="ml-auto text-xs font-normal">{stage} · {events.length} 步</Badge>
          <ChevronDown className={`h-4 w-4 text-stone-500 transition-transform duration-160 ${open ? 'rotate-180' : ''} motion-reduce:transition-none`} />
        </CollapsibleTrigger>
        <ToolContent className="motion-reduce:animate-none">
          <div className="border-t border-stone-100 px-3 pb-2" aria-live="polite">
            {timeline ? <TimelineSteps events={timeline} /> : events.length || streamToolCalls.length ? <ul className="divide-y divide-stone-100">{events.map((event, index) => <Step key={`${event.tool}-${index}`} event={event} index={index} />)}{streamToolCalls.map(call => <li key={call.index} className="flex items-start gap-2 py-2 text-sm"><Wrench className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-medium text-stone-800">{call.name || '工具调用'}</span><span className={call.status === 'invalid' ? 'text-red-700' : 'text-stone-500'}>{call.status === 'streaming' ? '流式传入' : call.status === 'ready' ? '已完成' : '参数异常'}</span></div><details className="mt-1 text-xs text-stone-500"><summary className="cursor-pointer">技术详情</summary><code className="mt-1 block whitespace-pre-wrap break-words">{call.arguments || '等待参数片段'}</code></details></div></li>)}</ul> : <p className="py-3 text-sm text-stone-500">{report?.stop ? '任务在首个工具步骤前停止' : '等待首个实际步骤'}</p>}
          </div>
        </ToolContent>
      </Tool>
      {streamInterrupted && <div role="alert" className="m-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>流式连接已中断，已保留当前文本与工具片段。</p>{onStreamRetry && <Button variant="outline" size="sm" className="mt-2" onClick={onStreamRetry}>从最近检查点重试</Button>}</div>}
      {report?.stop && <div className="p-3 pt-0"><EditorialFailureCard stop={report.stop} candidateRevision={candidateRevision} onAction={onStopAction} retryBlockedReason={retryBlockedReason} disabled={active} /></div>}
    </section>
  );
}
