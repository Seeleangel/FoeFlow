import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { MarkdownContent } from '@/components/ui/markdown-content';
import { Message, MessageContent } from '@/components/ai-elements/message';
import type { StreamToolCall, StreamChatResult } from '@/lib/streamChat';
import { CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tool, ToolContent } from '@/components/ai-elements/tool';
import { AlertCircle, CheckCircle2, ChevronDown, Clock3, Search, FileText, ScanText, LayoutList, HelpCircle, Send, Wrench } from 'lucide-react';
import type { AnswerChoice, QuestionBatch, RunReport, AgentRunEvent } from '@/lib/editorialTypesV3';
import type { ToolResult } from '@/lib/editorialTypes';
import { EditorialFailureCard } from '@/components/generator/EditorialFailureCard';
import { QuestionBatchCard } from '@/components/generator/QuestionBatchCard';
import type { StopAction } from '@/lib/editorialTypesV3';

const LABELS: Record<string, string> = { search: '检索素材', web_search: '搜索调研', read: '读取素材', write: '撰写与修订', edit_draft: '局部修订', update_context: '整理上下文', audit: '审核', review: '交付检查', layout: '排版', ask: '追问', submit: '提交', decide: '决定下一步', preflight: '任务预检', extract: '提取信息', repair: '结构修复', mapping: '回答映射' };
const icons: Record<string, typeof Search> = { search: Search, web_search: Search, read: FileText, write: FileText, edit_draft: FileText, update_context: FileText, audit: ScanText, review: ScanText, layout: LayoutList, ask: HelpCircle, submit: Send };

const CODE_LABELS: Record<string, string> = {
  candidate_updated: '已生成并更新候选稿',
  context_updated: '已更新事实与任务上下文',
  waiting_editor: '等待补充必要信息',
  blocking_gaps: '缺少关键信息，转为追问',
  search_completed: '已检索工作台素材并萃取学部文风范式',
  search_empty: '已检索工作台范文库并萃取学部文风范式',
  search_already_executed: '本轮已检索工作台素材，直接沿用结果',
  web_search_already_executed: '本轮已调研主题背景，直接沿用结果',
  write_already_executed: '本轮已完成正文撰写，直接沿用结果',
  layout_already_executed: '本轮已完成排版生成，直接沿用结果',
  layout_reused: '已沿用当前候选稿的现有秀米排版',
  edit_draft_applied: '已完成精准局部修订',
  doom_loop_detected: '检测到重复无进展步骤，已自动停止',
  research_completed: '已完成主题背景调研并注入上下文',
  source_loaded: '已提取文档重点段落并生成溯源凭证',
  source_reused: '已复用已读取的素材片段',
  source_unavailable: '未找到指定编号的素材文档',
  audit_recorded: '已完成稿件审核',
  audit_reused: '复用当前版本审核结果',
  audit_parse_failed: '审核结果解析异常',
  audit_requires_candidate: '需先生成候选稿再审核',
  review_recorded: '已完成交付检查',
  layout_recorded: '已完成排版生成',
  handoff_ready: '已通过交付门检查',
  delivery_gate_blocked: '尚未满足交付门条件',
  invalid_artifact: '候选稿格式不符合要求',
  edit_target_not_found: '局部修订未匹配到原文片段',
  audit_waiver_locked: '人工豁免后锁定正文修改',
  mode_forbidden: '当前模式不支持此操作',
  no_progress: '本步骤未产生新变更',
};
const formatCode = (code: string) => CODE_LABELS[code] ?? (code.startsWith('layout_recorded') ? '已完成排版生成' : '已完成步骤处理');

const TOOL_PHASES: Record<string, [string, string, string]> = {
  layout: ['解析文稿段落与标题层级…', '编排秀米版式、字阶与留白节奏…', '校验 HTML 白名单与正文完整性…'],
  write: ['梳理事实依据与任务约束…', '撰写结构化正文与章节段落…', '核对公开事实引用与篇幅要求…'],
  edit_draft: ['定位候选稿目标段落与句子…', '应用精准局部增删改并重投排版…', '校验修订后段落完整性…'],
  audit: ['扫描正文错别字、标点与敏感词…', '核对通知要素与事实逻辑一致性…', '生成结构化审校问题与修改建议…'],
  review: ['比对正文与已核实事实依据…', '执行交付约束与语义判据核验…', '汇总交付门检查结论…'],
  search: ['检索工作台文章与范文库…', '匹配相关度与萃取学部文风切片…', '整理候选参考素材与表达范式…'],
  web_search: ['正在检索公开百科与主题相关资料…', '正在交叉比对并提炼可引用的背景事实…', '正在将调研要点整理至写作上下文…'],
  read: ['读取工作台原始文档内容…', '生成可溯源读取凭证…', '提取可用事实片段…'],
  update_context: ['提取对话中的事实与约束…', '更新任务契约与信息缺口…', '同步上下文状态…'],
};

const TRANSITION_HINTS: Record<string, [string, string]> = {
  search: ['正在研读学部范文文风与结构范式，构思正文框架…', '正在结合范文语感组织章节结构与标题…'],
  web_search: ['正在融合主题调研背景与知识要点，准备起草正文…', '正在将调研素材转化为正文段落与细节…'],
  read: ['正在提炼所读文档的关键事实与段落要点…', '正在核对素材原文与写作要求…'],
  write: ['正在核对成稿结构并整理编辑回复…', '正在完成本轮成稿校验…'],
  edit_draft: ['正在核对局部修订效果并整理编辑回复…', '正在确认段落衔接与排版同步…'],
  audit: ['正在汇总审核结果并研判修复方案…', '正在根据审校问题准备下一步处理…'],
  review: ['正在核对交付检查结论，准备下一步流转…', '正在同步审稿结论与版式状态…'],
  layout: ['正在完成版式校验与交付准备…', '正在同步秀米富文本预览…'],
};

const INITIAL_TRANSITION_HINTS: [string, string] = [
  '正在分析写作需求与文体特征…',
  '正在规划检索与创作步骤…',
];

function extractLatestSubheading(markdown: string): string | undefined {
  const regex = /(?:^|\\n|\n)\s*##\s+([^\n\\#]{2,20})/g;
  let latest: string | undefined;
  let match = regex.exec(markdown);
  while (match !== null) {
    const trimmed = match[1]?.trim();
    if (trimmed) latest = trimmed;
    match = regex.exec(markdown);
  }
  return latest;
}

function appendBodyMarkdownChips(markdown: string, chips: string[], unescapeJson = false): void {
  const latestHeading = extractLatestSubheading(markdown);
  if (latestHeading) chips.push(`章节：${latestHeading}`);
  const normalized = unescapeJson ? markdown.replace(/\\n|\\r|\\t|\\"/g, '') : markdown;
  const chars = normalized.replace(/\s+/g, '').length;
  if (chars > 0) chips.push(`已生成 ${chars} 字`);
}

function appendParsedWriteChips(parsed: Record<string, unknown>, chips: string[]): void {
  if (typeof parsed.title === 'string' && parsed.title.trim()) chips.push(`《${parsed.title.trim()}》`);
  if (Array.isArray(parsed.edits) && parsed.edits.length > 0) {
    chips.push(`局部修订 ${parsed.edits.length} 处`);
  }
  if (typeof parsed.bodyMarkdown === 'string') {
    appendBodyMarkdownChips(parsed.bodyMarkdown, chips, false);
  }
}

function appendPartialWriteChips(rawArgs: string, chips: string[]): void {
  const titleMatch = rawArgs.match(/"title"\s*:\s*"([^"\\]{1,40})/);
  if (titleMatch?.[1]?.trim()) chips.push(`标题：${titleMatch[1].trim()}`);
  if (rawArgs.includes('"edits"')) {
    const count = (rawArgs.match(/"oldText"\s*:/g) ?? []).length;
    chips.push(`局部修订 ${Math.max(1, count)} 处`);
  }
  const bodyMatch = rawArgs.match(/"bodyMarkdown"\s*:\s*"([\s\S]*)$/);
  if (bodyMatch?.[1]) {
    appendBodyMarkdownChips(bodyMatch[1], chips, true);
  }
}

function appendNonEmptyStringChip(value: unknown, prefix: string, suffix: string, chips: string[]): void {
  if (typeof value === 'string' && value.trim()) {
    chips.push(`${prefix}${value.trim()}${suffix}`);
  }
}

function extractParsedToolChips(name: string, parsed: Record<string, unknown>): string[] {
  const chips: string[] = [];
  if (name === 'layout') appendNonEmptyStringChip(parsed.style, '风格：', '', chips);
  if (name === 'write' || name === 'edit_draft') appendParsedWriteChips(parsed, chips);
  if (name === 'search') appendNonEmptyStringChip(parsed.query, '“', '”', chips);
  if (name === 'web_search') {
    appendNonEmptyStringChip(parsed.query, '关键词：', '', chips);
    appendNonEmptyStringChip(parsed.focus, '方向：', '', chips);
  }
  if (name === 'read') {
    appendNonEmptyStringChip(parsed.documentId, '文档：', '', chips);
    appendNonEmptyStringChip(parsed.query, '重点：', '', chips);
  }
  return chips;
}

function extractToolParamChips(name: string, rawArgs: string): string[] {
  try {
    const parsed = JSON.parse(rawArgs) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object') {
      return extractParsedToolChips(name, parsed);
    }
  } catch {
    if ((name === 'write' || name === 'edit_draft') && rawArgs) {
      const chips: string[] = [];
      appendPartialWriteChips(rawArgs, chips);
      return chips;
    }
  }
  return [];
}

function findActiveToolCall(timeline?: AgentRunEvent[]): { id?: string; name: string; arguments: string } | undefined {
  if (!timeline?.length || timeline.some(e => e.type === 'run.end')) return undefined;
  const endedIds = new Set(
    timeline
      .filter(event => event.type === 'tool.end')
      .map(event => (event.payload as { call?: { id?: string } }).call?.id)
      .filter(Boolean)
  );
  for (let i = timeline.length - 1; i >= 0; i--) {
    const event = timeline[i];
    if (event.type !== 'tool.start') continue;
    const call = (event.payload as { call?: { id?: string; name: string; arguments: string } }).call;
    if (call && (!call.id || !endedIds.has(call.id))) return call;
  }
  return undefined;
}

function ActiveToolStep({
  call,
  startedAt,
  liveProgress,
}: {
  call: { name: string; arguments: string };
  startedAt?: number;
  liveProgress?: { label?: string; chars?: number };
}) {
  const [elapsedMs, setElapsedMs] = useState(() => {
    const anchor = startedAt && Number.isFinite(startedAt) ? startedAt : Date.now();
    return Math.max(0, Date.now() - anchor);
  });
  useEffect(() => {
    const anchor = startedAt && Number.isFinite(startedAt) ? startedAt : Date.now();
    setElapsedMs(Math.max(0, Date.now() - anchor));
    const timer = window.setInterval(() => setElapsedMs(Math.max(0, Date.now() - anchor)), 200);
    return () => window.clearInterval(timer);
  }, [call.name, startedAt]);
  const phases = TOOL_PHASES[call.name] ?? ['正在解析任务参数…', '正在执行模型推理与处理…', '正在校验并整理返回结果…'];
  let phaseIdx = 2;
  if (elapsedMs < 2400) phaseIdx = 0;
  else if (elapsedMs < 6000) phaseIdx = 1;
  const Icon = icons[call.name] ?? Wrench;
  const chips = extractToolParamChips(call.name, call.arguments);
  const progressText = liveProgress?.label || phases[phaseIdx];
  return (
    <li className="motion-surface-enter py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-red-50 text-red-700">
          <Icon className="h-3.5 w-3.5 animate-pulse motion-reduce:animate-none" />
        </span>
        <span className="font-medium text-stone-900">{LABELS[call.name] ?? call.name}</span>
        <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700">进行中</span>
        {chips.map(chip => (
          <span key={chip} className="max-w-[220px] truncate rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-600">{chip}</span>
        ))}
        <span className="ml-auto font-mono text-xs tabular-nums text-stone-400">{(elapsedMs / 1000).toFixed(1)}s</span>
      </div>
      <div className="mt-1.5 flex items-center gap-2 pl-7">
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          {[0, 1, 2].map(idx => {
            let dotClass = 'w-1.5 bg-stone-200';
            if (idx === phaseIdx) dotClass = 'w-3.5 bg-red-600';
            else if (idx < phaseIdx) dotClass = 'w-1.5 bg-red-300';
            return <span key={idx} className={`h-1.5 rounded-full transition-all duration-300 ${dotClass}`} />;
          })}
        </span>
        <span className="agent-text-shimmer text-xs text-stone-600">{progressText}</span>
      </div>
    </li>
  );
}

function Step({ event, index, onOpenWorkspace }: { event: ToolResult; index: number; onOpenWorkspace?: (tab: 'preview' | 'audit' | 'check') => void }) {
  const Icon = icons[event.tool] ?? Wrench;
  const failed = event.status === 'failed' || event.status === 'rejected';
  const isDone = event.status === 'progress' || event.code === 'search_empty' || event.code === 'source_reused';
  let stepStatusLabel = '已完成';
  if (failed) stepStatusLabel = '失败';
  else if (event.status === 'no_progress' && !isDone) stepStatusLabel = '未变更';
  return (
    <li className="flex items-start gap-2 py-2 text-sm">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-stone-800">{LABELS[event.tool] ?? event.tool}</span>
          <span className={failed ? 'text-red-700' : 'text-stone-500'}>{stepStatusLabel}</span>
          {(event.tool === 'write' || event.tool === 'edit_draft' || event.tool === 'layout') && isDone && onOpenWorkspace && (
            <button type="button" onClick={() => onOpenWorkspace('preview')} className="ml-auto shrink-0 text-xs font-medium text-red-700 transition-colors hover:text-red-800 hover:underline underline-offset-4">查看预览</button>
          )}
          {event.tool === 'audit' && (event.status === 'progress' || event.code === 'audit_reused') && onOpenWorkspace && (
            <button type="button" onClick={() => onOpenWorkspace('audit')} className="ml-auto shrink-0 text-xs font-medium text-red-700 transition-colors hover:text-red-800 hover:underline underline-offset-4">查看报告</button>
          )}
        </div>
        <p className="mt-0.5 truncate text-xs text-stone-500">{event.tool === 'audit' && event.audit ? `已完成稿件审核 · ${event.audit.issues.length} 条问题` : formatCode(event.code)}</p>
        <span className="sr-only">{event.code}{event.diagnostics.length ? `\n${event.diagnostics.map(item => item.message).join('\n')}` : ''}</span>
      </div>
      <span className="text-xs tabular-nums text-stone-500">#{index + 1}</span>
    </li>
  );
}

function TransitionThinkingStep({ lastTool, startedAt }: { lastTool?: string; startedAt?: number }) {
  const [elapsedMs, setElapsedMs] = useState(() => {
    const anchor = startedAt && Number.isFinite(startedAt) ? startedAt : Date.now();
    return Math.max(0, Date.now() - anchor);
  });
  useEffect(() => {
    const anchor = startedAt && Number.isFinite(startedAt) ? startedAt : Date.now();
    setElapsedMs(Math.max(0, Date.now() - anchor));
    const timer = window.setInterval(() => setElapsedMs(Math.max(0, Date.now() - anchor)), 200);
    return () => window.clearInterval(timer);
  }, [lastTool, startedAt]);
  const hints = (lastTool ? TRANSITION_HINTS[lastTool] : undefined) ?? INITIAL_TRANSITION_HINTS;
  const hintIdx = elapsedMs < 2800 ? 0 : 1;
  const title = lastTool ? '衔接下一步' : '思考与规划';
  return (
    <li className="motion-surface-enter py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex size-5 shrink-0 items-center justify-center rounded-md bg-stone-100 text-stone-600">
          <Clock3 className="h-3.5 w-3.5 animate-pulse motion-reduce:animate-none" />
        </span>
        <span className="font-medium text-stone-800">{title}</span>
        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-stone-600">思考中</span>
        <span className="ml-auto font-mono text-xs tabular-nums text-stone-400">{(elapsedMs / 1000).toFixed(1)}s</span>
      </div>
      <div className="mt-1.5 flex items-center gap-2 pl-7">
        <span className="inline-flex items-center gap-1" aria-hidden="true">
          {[0, 1].map(idx => (
            <span key={idx} className={`h-1.5 rounded-full transition-all duration-300 ${idx === hintIdx ? 'w-3.5 bg-stone-500' : 'w-1.5 bg-stone-200'}`} />
          ))}
        </span>
        <span className="agent-text-shimmer text-xs text-stone-600">{hints[hintIdx]}</span>
      </div>
    </li>
  );
}

type StepPayloadData =
  | { findings?: { title: string; snippet?: string }[]; sources?: { title?: string }[] }
  | { title?: string; documentId?: string }[];

function collectTitlesFromList(items?: { title?: string; documentId?: string }[]): string[] {
  const titles: string[] = [];
  for (const item of items ?? []) {
    const label = (item?.title || item?.documentId || '').trim();
    if (label) titles.push(label);
  }
  return titles;
}

function extractStepChips(tool: string, payload?: StepPayloadData): string[] {
  if (!payload) return [];
  if (Array.isArray(payload)) {
    return tool === 'read' ? [...new Set(collectTitlesFromList(payload))].slice(0, 3) : [];
  }
  const list = tool === 'web_search' ? payload.findings : tool === 'search' ? payload.sources : undefined;
  return [...new Set(collectTitlesFromList(list))].slice(0, 3);
}

function StepWorkspaceButton({
  tool,
  status,
  code,
  isDone,
  onOpenWorkspace,
}: {
  tool: string;
  status: string;
  code: string;
  isDone: boolean;
  onOpenWorkspace?: (tab: 'preview' | 'audit' | 'check') => void;
}) {
  if (!onOpenWorkspace) return null;
  if ((tool === 'write' || tool === 'layout') && isDone) {
    return (
      <button type="button" onClick={() => onOpenWorkspace('preview')} className="ml-auto shrink-0 text-xs font-medium text-red-700 transition-colors hover:text-red-800 hover:underline underline-offset-4">查看预览</button>
    );
  }
  if (tool === 'audit' && (status === 'progress' || code === 'audit_reused')) {
    return (
      <button type="button" onClick={() => onOpenWorkspace('audit')} className="ml-auto shrink-0 text-xs font-medium text-red-700 transition-colors hover:text-red-800 hover:underline underline-offset-4">查看报告</button>
    );
  }
  return null;
}

function CompletedTimelineItem({
  event,
  onOpenWorkspace,
}: {
  event: AgentRunEvent;
  onOpenWorkspace?: (tab: 'preview' | 'audit' | 'check') => void;
}) {
  const { result, payload } = event.payload as {
    result: { tool: string; status: string; code: string; audit?: { issues: unknown[] } };
    payload?: StepPayloadData;
  };
  const stepChips = extractStepChips(result.tool, payload);
  const isDone = result.status === 'progress' || result.code === 'search_empty' || result.code === 'source_reused';
  const desc = result.tool === 'audit' && result.audit ? `已完成稿件审核 · ${result.audit.issues.length} 条问题` : formatCode(result.code);
  return (
    <li className="agent-step-enter py-2 text-sm">
      <div className="flex items-center gap-2">
        <CheckCircle2 className={`agent-check-pop h-4 w-4 ${isDone ? 'text-green-700' : 'text-amber-700'}`} />
        <span className="font-medium">{LABELS[result.tool] ?? result.tool}</span>
        <span className={isDone ? 'text-stone-500' : 'text-amber-700'}>{isDone ? '已完成' : '未执行'}</span>
        <StepWorkspaceButton tool={result.tool} status={result.status} code={result.code} isDone={isDone} onOpenWorkspace={onOpenWorkspace} />
      </div>
      <p className="mt-0.5 text-xs text-stone-500">{desc}</p>
      {stepChips.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {stepChips.map((chip, idx) => (
            <span key={`${chip}-${idx}`} className="max-w-full truncate rounded-md border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs text-stone-700">{chip}</span>
          ))}
        </div>
      )}
      <span className="sr-only">{result.code}</span>
    </li>
  );
}

function findLastCompletedToolInfo(toolEvents: AgentRunEvent[]): { lastCompletedTool?: string; lastEndedAt?: number } {
  for (let i = toolEvents.length - 1; i >= 0; i--) {
    const ev = toolEvents[i];
    if (ev.type === 'tool.end') {
      const p = ev.payload as { result?: { tool?: string }; endedAt?: number };
      return { lastCompletedTool: p.result?.tool, lastEndedAt: p.endedAt };
    }
  }
  return {};
}

function filterVisibleToolEvents(toolEvents: AgentRunEvent[]): AgentRunEvent[] {
  const endedIds = new Set(
    toolEvents
      .filter(event => event.type === 'tool.end')
      .map(event => (event.payload as { call?: { id?: string } }).call?.id)
      .filter(Boolean)
  );
  return toolEvents.filter(event => {
    if (event.type !== 'tool.start') return true;
    const id = (event.payload as { call?: { id?: string } }).call?.id;
    return !id || !endedIds.has(id);
  });
}

function findLatestToolProgressByStage(events: AgentRunEvent[]): Map<string, { label?: string; chars?: number }> {
  const progressByStage = new Map<string, { label?: string; chars?: number }>();
  for (const event of events) {
    if (event.type !== 'tool.progress') continue;
    const p = event.payload as { stage?: string; label?: string; chars?: number } | undefined;
    if (p?.stage) {
      progressByStage.set(p.stage, { label: p.label, chars: p.chars });
    }
  }
  return progressByStage;
}

function extractPreToolNarration(events?: AgentRunEvent[]): string {
  if (!events?.length) return '';
  let lastToolIdx = -1;
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].type === 'tool.start' || events[i].type === 'tool.end') {
      lastToolIdx = i;
      break;
    }
  }
  if (lastToolIdx < 0) return '';
  return events
    .slice(0, lastToolIdx)
    .filter(e => e.type === 'text.delta')
    .map(e => (e.payload as { text?: string }).text ?? '')
    .join('')
    .trim();
}

function hasCompletedToolInRun(
  tools: string[],
  events: ToolResult[],
  timeline?: AgentRunEvent[],
): boolean {
  if (events.some(e => tools.includes(e.tool) && (e.status === 'progress' || e.code === 'audit_reused'))) {
    return true;
  }
  return Boolean(
    timeline?.some(e => {
      if (e.type !== 'tool.end') return false;
      const r = (e.payload as { result?: { tool?: string; status?: string; code?: string } })?.result;
      return Boolean(r?.tool && tools.includes(r.tool) && (r.status === 'progress' || r.code === 'audit_reused'));
    }),
  );
}

function TimelineSteps({
  events,
  stopped,
  active,
  hasStreamingText,
  runStartedAt,
  onOpenWorkspace,
}: {
  events: AgentRunEvent[];
  stopped?: boolean;
  active?: boolean;
  hasStreamingText?: boolean;
  runStartedAt?: number;
  onOpenWorkspace?: (tab: 'preview' | 'audit' | 'check') => void;
}) {
  const toolEvents = events.filter(event => event.type !== 'run.end' && event.type !== 'text.delta' && event.type !== 'tool.progress');
  const progressByStage = findLatestToolProgressByStage(events);
  const isRunActive = Boolean(active && !stopped && !events.some(e => e.type === 'run.end'));
  if (!toolEvents.length) {
    if (isRunActive && !hasStreamingText) {
      return (
        <ol className="divide-y divide-stone-100">
          <TransitionThinkingStep lastTool={undefined} startedAt={runStartedAt} />
        </ol>
      );
    }
    return <p className="py-3 text-sm text-stone-500">{stopped ? '任务在首个工具步骤前停止' : '本轮为直接对话回复，未调用工具'}</p>;
  }
  const visibleEvents = filterVisibleToolEvents(toolEvents);
  const hasActiveToolStart = isRunActive && visibleEvents.some(e => e.type === 'tool.start');
  const { lastCompletedTool, lastEndedAt } = findLastCompletedToolInfo(toolEvents);
  const showTransitionStep = isRunActive && !hasActiveToolStart && !hasStreamingText;
  return (
    <ol className="divide-y divide-stone-100">
      {visibleEvents.map(event => {
        if (event.type === 'tool.start') {
          const { call, startedAt } = event.payload as { call: { name: string; arguments: string }; startedAt?: number };
          if (isRunActive) return <ActiveToolStep key={event.seq} call={call} startedAt={startedAt} liveProgress={progressByStage.get(call.name)} />;
          return (
            <li key={event.seq} className="py-2 text-sm">
              <div className="flex items-center gap-2">
                <CheckCircle2 className={`h-4 w-4 ${stopped ? 'text-amber-700' : 'text-green-700'}`} />
                <span className="font-medium">{LABELS[call.name] ?? call.name}</span>
                <span className={stopped ? 'text-amber-700' : 'text-stone-500'}>{stopped ? '未完成' : '已完成'}</span>
              </div>
            </li>
          );
        }
        return <CompletedTimelineItem key={event.seq} event={event} onOpenWorkspace={onOpenWorkspace} />;
      })}
      {showTransitionStep && (
        <TransitionThinkingStep
          key="transition-thinking"
          lastTool={lastCompletedTool}
          startedAt={lastEndedAt ?? runStartedAt}
        />
      )}
    </ol>
  );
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
  activeBatch?: QuestionBatch;
  questionDisabled?: boolean;
  questionProcessing?: boolean;
  onQuestionSubmit?: (payload: { batchId: string; slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[] }) => void;
  onOpenWorkspace?: (tab: 'preview' | 'audit' | 'check') => void;
}

function resolveCardStatus(streamInterrupted: StreamChatResult['interrupted'], active: boolean, report?: RunReport): string {
  if (streamInterrupted) return '已中断';
  if (active) return '进行中';
  if (report?.stop) return '失败';
  if (report?.outcome === 'ready') return '已完成';
  if (report?.outcome === 'cancelled') return '已停止';
  return '等待用户';
}

function resolveCardStage(
  active: boolean,
  activeTool: { name: string } | undefined,
  latest: ToolResult | undefined,
  report?: RunReport,
): string {
  if (activeTool) return `正在${LABELS[activeTool.name] ?? activeTool.name}`;
  if (latest) return LABELS[latest.tool] ?? latest.tool;
  const modelStage = report?.modelCalls[report.modelCalls.length - 1]?.stage;
  if (modelStage) {
    return LABELS[modelStage.split(':')[0]] ?? (active ? '思考与规划' : '任务处理');
  }
  if (report?.stop) return '任务未完成';
  return '准备中';
}

function CapsuleLeadingIndicator({
  streamInterrupted,
  active,
  report,
}: {
  streamInterrupted?: StreamChatResult['interrupted'];
  active: boolean;
  report?: RunReport;
}) {
  if (streamInterrupted) return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-amber-600" />;
  if (active && !report?.stop) {
    return (
      <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
        <span className="agent-orb-pulse absolute inline-flex h-full w-full rounded-full bg-red-600" />
        <span className="relative inline-flex size-2.5 rounded-full bg-red-600" />
      </span>
    );
  }
  if (report?.stop) return <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-600" />;
  if (report?.outcome === 'ready' || !report) return <CheckCircle2 className="agent-check-pop h-3.5 w-3.5 shrink-0 text-green-700" />;
  return <Clock3 className="h-3.5 w-3.5 shrink-0 text-stone-500" />;
}

function formatCapsuleDuration(active: boolean, runStartedAt?: number, report?: RunReport): string | undefined {
  if (active && runStartedAt && Number.isFinite(runStartedAt)) {
    return `${Math.max(0, (Date.now() - runStartedAt) / 1000).toFixed(1)}s`;
  }
  if (report?.startedAt && report?.endedAt) {
    const startMs = Date.parse(report.startedAt);
    const endMs = Date.parse(report.endedAt);
    if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
      return `${((endMs - startMs) / 1000).toFixed(1)}s`;
    }
  }
  return undefined;
}

function FallbackRunBody({
  events,
  streamToolCalls,
  stopped,
  onOpenWorkspace,
}: {
  events: ToolResult[];
  streamToolCalls: StreamToolCall[];
  stopped: boolean;
  onOpenWorkspace?: (tab: 'preview' | 'audit' | 'check') => void;
}) {
  if (!events.length && !streamToolCalls.length) {
    return <p className="py-3 text-sm text-stone-500">{stopped ? '任务在首个工具步骤前停止' : '等待首个实际步骤'}</p>;
  }
  return (
    <ul className="divide-y divide-stone-100">
      {events.map((event, index) => (
        <Step key={`${event.tool}-${index}`} event={event} index={index} onOpenWorkspace={onOpenWorkspace} />
      ))}
      {streamToolCalls.map(call => {
        let statusLabel = '参数异常';
        if (call.status === 'streaming') statusLabel = '流式传入';
        else if (call.status === 'ready') statusLabel = '已完成';
        return (
          <li key={call.index} className="flex items-start gap-2 py-2 text-sm">
            <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-stone-500" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-stone-800">{call.name || '工具调用'}</span>
                <span className={call.status === 'invalid' ? 'text-red-700' : 'text-stone-500'}>{statusLabel}</span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export default function AgentRunCard({ report, timeline, events, active, candidateRevision, onStopAction, retryBlockedReason, streamingText, streamToolCalls = [], streamInterrupted, onStreamRetry, onStreamStop, activeBatch, questionDisabled, questionProcessing, onQuestionSubmit, onOpenWorkspace }: Props) {
  const hasFailedEvent = events.some(e => e.status === 'failed' || e.status === 'rejected');
  const shouldKeepOpen = Boolean(active || hasFailedEvent);
  const [open, setOpen] = useState(shouldKeepOpen);
  const userToggled = useRef(false);
  useEffect(() => {
    if (active) {
      if (!userToggled.current) setOpen(true);
    } else if (!userToggled.current) {
      setOpen(hasFailedEvent);
    }
  }, [active, hasFailedEvent]);

  const runStartedAt = report?.startedAt ? Date.parse(report.startedAt) : undefined;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active || !runStartedAt || !Number.isFinite(runStartedAt) || streamInterrupted || report?.stop) return;
    const timer = window.setInterval(() => setTick(v => (v + 1) % 10_000), 200);
    return () => window.clearInterval(timer);
  }, [active, runStartedAt, streamInterrupted, report?.stop]);

  const latest = events[events.length - 1];
  const activeTool = active ? findActiveToolCall(timeline) : undefined;
  const completedCount = events.length || (timeline ? timeline.filter(e => e.type === 'tool.end').length : 0);
  const status = resolveCardStatus(streamInterrupted, active, report);
  const stage = resolveCardStage(active, activeTool, latest, report);
  const hasStreamingText = Boolean(streamingText && streamingText.trim());
  const runEnded = Boolean(timeline?.some(e => e.type === 'run.end'));
  const isTransitioning = Boolean(active && !runEnded && !streamInterrupted && !report?.stop && !activeTool && !hasStreamingText);
  const transitionBadge = completedCount > 0 ? `思考与衔接 · 已完成 ${completedCount} 步` : '正在分析需求 · 准备中';
  let badgeLabel = `${stage} · ${completedCount} 步`;
  if (activeTool) badgeLabel = `${stage} · 第 ${completedCount + 1} 步`;
  else if (isTransitioning) badgeLabel = transitionBadge;

  const progressByStage = timeline ? findLatestToolProgressByStage(timeline) : new Map();
  const activeLiveProgress = activeTool ? progressByStage.get(activeTool.name) : undefined;
  const capsuleText = activeLiveProgress?.label || badgeLabel;
  const durationLabel = formatCapsuleDuration(active && !streamInterrupted && !report?.stop, runStartedAt, report);
  const interleavedNarration = extractPreToolNarration(timeline);
  const narrationToShow = streamingText || interleavedNarration;
  const canOpenPreview = Boolean(onOpenWorkspace) && !active && hasCompletedToolInRun(['write', 'edit_draft', 'layout'], events, timeline);
  const canOpenAudit = Boolean(onOpenWorkspace) && !active && hasCompletedToolInRun(['audit'], events, timeline);

  return (
    <section aria-label="Agent 运行轨迹" className="space-y-2">
      <span className="sr-only" aria-live="polite">Agent {status}，{stage}</span>
      {narrationToShow && (
        <Message from="assistant" className="agent-step-enter mr-auto max-w-full">
          <MessageContent className="text-[15px] leading-7 text-stone-800">
            <MarkdownContent content={narrationToShow} isAnimating={active} />
          </MessageContent>
        </Message>
      )}
      <Tool open={open} onOpenChange={value => { userToggled.current = true; setOpen(value); }} className="mb-0 border-0 bg-transparent shadow-none">
        <div className="flex flex-wrap items-center gap-2">
          <CollapsibleTrigger className="inline-flex max-w-full items-center gap-2 rounded-full border border-stone-200/90 bg-white px-3 py-1.5 text-left text-xs shadow-[0_1px_2px_rgb(28_25_23/4%)] transition-colors hover:border-red-300/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
            <CapsuleLeadingIndicator streamInterrupted={streamInterrupted} active={active} report={report} />
            <span className="sr-only">Agent · {status}</span>
            <span className={active && !streamInterrupted && !report?.stop ? 'agent-text-shimmer truncate font-medium' : 'truncate font-medium text-stone-700'}>
              {capsuleText}
            </span>
            {durationLabel && (
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-stone-400">{durationLabel}</span>
            )}
            <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-stone-400 transition-transform duration-160 ${open ? 'rotate-180' : ''} motion-reduce:transition-none`} />
          </CollapsibleTrigger>
          {canOpenPreview && (
            <button
              type="button"
              onClick={() => onOpenWorkspace!('preview')}
              className="rounded-full border border-stone-200/90 bg-white px-2.5 py-1 text-xs font-medium text-red-700 transition-colors hover:border-red-200 hover:bg-red-50/60"
            >
              查看预览
            </button>
          )}
          {canOpenAudit && (
            <button
              type="button"
              onClick={() => onOpenWorkspace!('audit')}
              className="rounded-full border border-stone-200/90 bg-white px-2.5 py-1 text-xs font-medium text-red-700 transition-colors hover:border-red-200 hover:bg-red-50/60"
            >
              查看报告
            </button>
          )}
          {active && onStreamStop && (
            <Button variant="ghost" size="sm" className="h-7 rounded-full px-2.5 text-xs" onClick={onStreamStop}>
              停止生成
            </Button>
          )}
        </div>
        <ToolContent className="motion-reduce:animate-none">
          <div className="mt-2 rounded-xl border border-stone-200/80 bg-white/95 px-3.5 py-1.5 shadow-2xs" aria-live="polite">
            {timeline ? (
              <TimelineSteps events={timeline} stopped={Boolean(report?.stop)} active={active} hasStreamingText={hasStreamingText} runStartedAt={runStartedAt} onOpenWorkspace={onOpenWorkspace} />
            ) : (
              <FallbackRunBody events={events} streamToolCalls={streamToolCalls} stopped={Boolean(report?.stop)} onOpenWorkspace={onOpenWorkspace} />
            )}
          </div>
        </ToolContent>
      </Tool>
      {activeBatch && onQuestionSubmit && (
        <div className="animate-in fade-in slide-in-from-top-2 duration-250 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:animate-none">
          <QuestionBatchCard
            key={activeBatch.id}
            batch={activeBatch}
            embedded
            disabled={questionDisabled}
            processing={questionProcessing}
            onSubmit={onQuestionSubmit}
          />
        </div>
      )}
      {streamInterrupted && <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><p>流式连接已中断，已保留当前文本与工具片段。</p>{onStreamRetry && <Button variant="outline" size="sm" className="mt-2" onClick={onStreamRetry}>从最近检查点重试</Button>}</div>}
      {report?.stop && <div className="pt-1"><EditorialFailureCard stop={report.stop} candidateRevision={candidateRevision} onAction={onStopAction} retryBlockedReason={retryBlockedReason} disabled={active} /></div>}
    </section>
  );
}
