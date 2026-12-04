import { useEffect, useRef, useState } from 'react';
import type { EditorialHandoff, EditorialSession, SessionImageItem } from '@/lib/editorialTypes';
import { isWebApp } from '@/lib/platform';
import { safeArticleHtml } from '@/lib/safeArticleHtml';
import type { AuditRecord } from '@/types';
import { CheckCircle2, Copy, Download, FileText, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MarkdownContent } from '@/components/ui/markdown-content';
import { ScrollArea } from '@/components/ui/scroll-area';

interface PreviewPanelProps {
  generatedHtml: string;
  generatedText?: string;
  deliveryAudit?: AuditRecord;
  onRepairAudit?: () => void;
  onWaiveAudit?: () => void;
  generatedTitle?: string;
  editorial?: EditorialHandoff;
  editorialSession?: EditorialSession;
  canConfirm: boolean;
  outputLocked: boolean;
  onConfirmFinal: () => void;
  onClose?: () => void;
  onCheck?: () => void;
  confirming?: boolean;
  onCopyHtml: () => void;
  onSaveDraft: () => void;
  onExportWord: () => void;
  onToggleImages?: (include: boolean) => void;
  onUploadImage?: (dataUrl: string, caption: string) => void;
  onUpdateCandidateText?: (patch: { title?: string; blockUpdates?: Record<string, string>; captionUpdates?: { figureIndex: number; afterBlockId?: string; caption: string }[] }) => void;
  onInsertImageAtBlock?: (image: SessionImageItem, afterBlockId: string, replaceFigureIndex?: number) => void;
  onRemoveFigure?: (figureIndex: number) => void;
  onAddSessionImage?: (image: SessionImageItem) => void;
  onDeleteSessionImage?: (imageId: string) => void;
  onUpdateSessionImageCaption?: (imageId: string, caption: string) => void;
  onUndoSnapshot?: () => void;
  onRestoreSnapshot?: (snapshotId: string) => void;
  busy?: boolean;
}

function applyEditableAttributes(root: HTMLElement, editable: boolean): void {
  const targets = root.querySelectorAll<HTMLElement>('article > h1, [data-editorial-block], figcaption[data-xiumi-caption="true"]');
  for (const el of targets) {
    if (editable) {
      el.setAttribute('contenteditable', 'true');
      el.setAttribute('spellcheck', 'false');
    } else {
      el.removeAttribute('contenteditable');
    }
  }
  for (const decor of root.querySelectorAll<HTMLElement>('[data-xiumi-decor="true"]')) {
    decor.setAttribute('contenteditable', 'false');
  }
}

export default function PreviewPanel({
  generatedHtml, generatedText, deliveryAudit, onRepairAudit, onWaiveAudit, editorial, editorialSession, canConfirm, outputLocked, onConfirmFinal, onClose, onCheck, confirming = false,
  onCopyHtml, onSaveDraft, onExportWord, onUpdateCandidateText, onUndoSnapshot, onRestoreSnapshot, busy = false,
}: PreviewPanelProps) {
  const [wide, setWide] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const htmlHostRef = useRef<HTMLDivElement>(null);
  const lastExternalHtmlRef = useRef<string>('');
  const isInternalEditRef = useRef<boolean>(false);
  const canEditInline = Boolean(editorialSession?.candidate && editorialSession.mode !== 'audit_only' && onUpdateCandidateText);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
  }, []);

  const handleCopyHtmlClick = () => {
    onCopyHtml();
    setCopiedHtml(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedHtml(false);
      copyTimerRef.current = null;
    }, 1500);
  };

  useEffect(() => {
    const editable = canEditInline && !busy;
    if (generatedHtml && htmlHostRef.current) {
      const safeHtml = safeArticleHtml(generatedHtml);
      if (isInternalEditRef.current) {
        const blocks = editorialSession?.candidate?.blocks ?? [];
        const domBlocks = htmlHostRef.current.querySelectorAll<HTMLElement>('[data-editorial-block]');
        domBlocks.forEach((el, idx) => {
          if (blocks[idx]) el.setAttribute('data-editorial-block', blocks[idx].id);
        });
        lastExternalHtmlRef.current = safeHtml;
        isInternalEditRef.current = false;
      } else if (lastExternalHtmlRef.current !== safeHtml || !htmlHostRef.current.hasChildNodes()) {
        const parsed = new DOMParser().parseFromString(safeHtml, 'text/html');
        const imported = [...parsed.body.childNodes].map(node => document.importNode(node, true));
        htmlHostRef.current.replaceChildren(...imported);
        lastExternalHtmlRef.current = safeHtml;
      }
      applyEditableAttributes(htmlHostRef.current, editable);
      return;
    }
    if (!generatedHtml && previewContainerRef.current) {
      lastExternalHtmlRef.current = '';
      isInternalEditRef.current = false;
      applyEditableAttributes(previewContainerRef.current, editable);
    }
  }, [generatedHtml, editorialSession?.candidate?.blocks, busy, canEditInline]);

  const commitInlineEditsFromDom = () => {
    const root = previewContainerRef.current;
    const candidate = editorialSession?.candidate;
    if (!root || !candidate || !canEditInline || busy) return;

    const h1 = root.querySelector<HTMLElement>('article > h1');
    const nextTitle = h1 ? (h1.textContent ?? '').replace(/[\r\n]+/g, ' ').trim() : undefined;
    const titleChanged = Boolean(nextTitle && nextTitle !== candidate.title);

    const blockUpdates: Record<string, string> = {};
    const domBlocks = [...root.querySelectorAll<HTMLElement>('[data-editorial-block]')];
    domBlocks.forEach((el, idx) => {
      const attrId = el.getAttribute('data-editorial-block');
      const matched = candidate.blocks.find(b => b.id === attrId) ?? candidate.blocks[idx];
      if (!matched) return;
      const clone = el.cloneNode(true) as HTMLElement;
      for (const decor of clone.querySelectorAll('[data-xiumi-decor="true"]')) decor.remove();
      const nextText = (clone.textContent ?? '').replace(/[\r\n]+/g, ' ').trim();
      const origVisible = matched.text
        .replace(/^#{1,6}\s+|^>\s+|^(?:[-*]|\d+\.)\s+/, '')
        .replace(/\*\*(.*?)\*\*|\*(.*?)\*|`(.*?)`/g, '$1$2$3')
        .trim();
      if (nextText && nextText !== origVisible) {
        blockUpdates[matched.id] = nextText;
      }
    });

    const captionUpdates: { figureIndex: number; afterBlockId?: string; caption: string }[] = [];
    const figs = [...root.querySelectorAll<HTMLElement>('figure[data-xiumi-figure="true"]')];
    figs.forEach((fig, figureIndex) => {
      const capEl = fig.querySelector<HTMLElement>('figcaption[data-xiumi-caption="true"]');
      const imgEl = fig.querySelector<HTMLImageElement>('img');
      if (!capEl) return;
      const nextCap = (capEl.textContent ?? '').replace(/^▲\s*/, '').trim();
      const origCap = (imgEl?.getAttribute('alt') ?? '').trim();
      if (nextCap && nextCap !== origCap) {
        captionUpdates.push({ figureIndex, afterBlockId: fig.getAttribute('data-after-block') ?? undefined, caption: nextCap });
      }
    });

    if (titleChanged || Object.keys(blockUpdates).length > 0 || captionUpdates.length > 0) {
      isInternalEditRef.current = true;
      onUpdateCandidateText?.({
        ...(titleChanged ? { title: nextTitle } : {}),
        ...(Object.keys(blockUpdates).length > 0 ? { blockUpdates } : {}),
        ...(captionUpdates.length > 0 ? { captionUpdates } : {}),
      });
    }
  };
  const activeCanvasToolInfo = (() => {
    const timeline = editorialSession?.lastRun?.timeline;
    if (!busy || !timeline?.length || timeline.some(e => e.type === 'run.end')) return undefined;
    const endedIds = new Set(
      timeline
        .filter(e => e.type === 'tool.end')
        .map(e => (e.payload as { call?: { id?: string } }).call?.id)
        .filter(Boolean)
    );
    for (let i = timeline.length - 1; i >= 0; i--) {
      const event = timeline[i];
      if (event.type !== 'tool.start') continue;
      const payload = event.payload as { call?: { id?: string; name?: string }; startedAt?: number };
      const call = payload.call;
      if (call && (!call.id || !endedIds.has(call.id)) && (call.name === 'layout' || call.name === 'write' || call.name === 'edit_draft')) {
        return { name: call.name, startedAt: payload.startedAt };
      }
    }
    return undefined;
  })();
  const activeCanvasTool = activeCanvasToolInfo?.name;
  const [, setCanvasTick] = useState(0);
  useEffect(() => {
    if (!activeCanvasToolInfo?.startedAt || !Number.isFinite(activeCanvasToolInfo.startedAt)) return;
    const timer = window.setInterval(() => setCanvasTick(v => (v + 1) % 10_000), 200);
    return () => window.clearInterval(timer);
  }, [activeCanvasToolInfo?.startedAt]);
  const activeCanvasDuration = activeCanvasToolInfo?.startedAt && Number.isFinite(activeCanvasToolInfo.startedAt)
    ? `${Math.max(0, (Date.now() - activeCanvasToolInfo.startedAt) / 1000).toFixed(1)}s`
    : undefined;
  const activeCanvasProgress = (() => {
    if (!activeCanvasTool) return undefined;
    const timeline = editorialSession?.lastRun?.timeline ?? [];
    for (let i = timeline.length - 1; i >= 0; i--) {
      const event = timeline[i];
      if (event.type !== 'tool.progress') continue;
      const payload = event.payload as { stage?: string; label?: string } | undefined;
      if (payload?.stage === activeCanvasTool && payload.label) return payload.label;
    }
    return undefined;
  })();
  const snapshots = editorialSession?.snapshots ?? [];
  const activeSnapshotId = (() => {
    const cHash = editorialSession?.candidate?.contentHash;
    const lHash = editorialSession?.layout?.htmlHash;
    for (let i = snapshots.length - 1; i >= 0; i--) {
      const snap = snapshots[i];
      if (snap.candidate.contentHash === cHash && (snap.layout?.htmlHash ?? undefined) === (lHash ?? undefined)) {
        return snap.id;
      }
    }
    return snapshots[snapshots.length - 1]?.id ?? '';
  })();
  const highIssues = deliveryAudit?.resultJson.issues.filter(issue => issue.severity === 'high') ?? [];
  if (!generatedHtml && !generatedText && !editorialSession?.candidate) {
    if (editorialSession) return null;
    return <div className="flex h-full items-center justify-center p-8 text-center"><div>
      <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-2xl bg-stone-100 text-stone-500"><FileText className="h-5 w-5" /></div>
      <p className="font-medium text-stone-800">暂无生成内容</p>
      <p className="mt-2 text-sm text-stone-600">{isWebApp ? '生成文章或排版现有稿件后，预览会显示在这里' : '在左侧与 AI 对话生成推文后，预览将显示在这里'}</p>
    </div></div>;
  }
  const pending = (editorialSession?.candidate && !['confirmed', 'incomplete', 'failed'].includes(editorialSession.phase) || !editorialSession && editorial?.status === 'pending') && editorialSession?.mode !== 'audit_only';
  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-stone-100 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2 font-semibold text-stone-900">
          <FileText className="h-4 w-4 text-stone-500" />
          <span>生成结果</span>
          {editorialSession?.candidate && !editorialSession.lastRun?.stop && <span className="text-xs font-normal text-stone-500">第 {editorialSession.candidate.revision} 版</span>}
          {editorialSession?.lastRun?.stop && editorialSession.candidate && <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-800">
            第 {editorialSession.lastRun.stop.preserved.candidateRevision ?? editorialSession.candidate.revision} 版 · 本次失败未修改
          </span>}
          {snapshots.length > 1 && onRestoreSnapshot && (
            <div className="flex items-center gap-1 font-normal">
              {onUndoSnapshot && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label="撤销上一版"
                  disabled={busy}
                  onClick={onUndoSnapshot}
                  className="h-7 px-2 text-xs text-stone-600 hover:text-stone-900"
                >
                  撤销
                </Button>
              )}
              <select
                aria-label="历史版本"
                disabled={busy}
                value={activeSnapshotId}
                onChange={e => { if (e.target.value) onRestoreSnapshot(e.target.value); }}
                className="h-7 max-w-[132px] rounded-md border border-stone-200 bg-stone-50 px-1.5 text-xs text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              >
                {snapshots.map((snap, idx) => (
                  <option key={snap.id} value={snap.id}>
                    {`v${idx + 1} · ${snap.label}`}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1 text-xs">
          <Button variant={!wide ? 'secondary' : 'ghost'} size="sm" aria-pressed={!wide} onClick={() => setWide(false)}>手机宽度</Button>
          <Button variant={wide ? 'secondary' : 'ghost'} size="sm" aria-pressed={wide} onClick={() => setWide(true)}>适应宽度</Button>
          {onClose && <Button variant="ghost" size="icon-sm" aria-label="关闭排版预览" onClick={onClose}><X /></Button>}
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-4 sm:p-5">
          {activeCanvasTool && (
            <div className="flex justify-center">
              <div
                role="status"
                aria-live="polite"
                className="agent-step-enter inline-flex max-w-full items-center gap-2 rounded-full border border-stone-200/90 bg-white px-3 py-1.5 text-xs shadow-[0_1px_2px_rgb(28_25_23/4%)]"
              >
                <span className="relative flex size-2.5 shrink-0" aria-hidden="true">
                  <span className="agent-orb-pulse absolute inline-flex h-full w-full rounded-full bg-red-600" />
                  <span className="relative inline-flex size-2.5 rounded-full bg-red-600" />
                </span>
                <span className="agent-text-shimmer truncate font-medium">
                  {activeCanvasProgress ?? (activeCanvasTool === 'layout' ? '正在生成秀米创意排版…' : '正在撰写并更新候选稿…')}
                </span>
                {activeCanvasDuration && (
                  <span className="shrink-0 font-mono text-[11px] tabular-nums text-stone-400">{activeCanvasDuration}</span>
                )}
              </div>
            </div>
          )}
          {editorialSession?.layout?.fallbackReason && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {editorialSession.layout.fallbackReason === 'invalid_layout' ? '自由排版未通过 HTML 校验，已回退模板' : '自由排版模型调用失败，已回退模板'}
          </div>}
          {Boolean(editorialSession?.layout?.repairCount) && !editorialSession?.layout?.fallbackReason && <p role="status" className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-600">HTML 自动修复 {editorialSession?.layout?.repairCount} 处</p>}
          {editorial && !editorialSession && <section aria-label="稿件确认" className="space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm text-stone-700">
            <p role="status" className="font-semibold text-stone-900">{editorial.status === 'confirmed' ? '已确认成稿' : '待你确认成稿'}</p>
            {editorial.status === 'pending' && <p>核对正文、排版和事实后确认。如需改动，在对话中告诉 Agent。</p>}
            {editorial.notes.length > 0 && <><p className="font-medium">需人工核对</p><ul className="list-disc space-y-1 break-words pl-5">{editorial.notes.map((note, index) => <li key={index}>{note}</li>)}</ul></>}
            {editorial.sources.length > 0 && <p className="break-words">检索到的工作台素材：{editorial.sources.join('、')}</p>}
          </section>}
          <div
            ref={previewContainerRef}
            key={editorialSession?.sessionId ?? 'preview'}
            onInput={() => { if (canEditInline && !busy) commitInlineEditsFromDom(); }}
            onBlurCapture={() => { if (canEditInline && !busy) commitInlineEditsFromDom(); }}
            className={`agent-preview-enter ${canEditInline ? 'xiumi-editable-canvas ' : ''}mx-auto rounded-xl border border-stone-200 bg-stone-100 p-2 shadow-xs transition-[max-width,opacity,box-shadow] duration-240 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${activeCanvasTool ? 'opacity-80' : 'opacity-100'} ${wide ? 'max-w-[680px]' : 'max-w-[375px]'}`}
          >
            {generatedHtml ? (
              <div ref={htmlHostRef} className="overflow-hidden bg-white" />
            ) : (
              <article className="bg-white p-4 text-sm leading-6 text-stone-800">
                <h1 className="mb-4 text-xl font-semibold">{editorialSession?.candidate?.title}</h1>
                {editorialSession?.candidate?.blocks.length ? (
                  editorialSession.candidate.blocks.map((block, idx) => (
                    <p key={idx} data-editorial-block={block.id} className="my-2">{block.text.replace(/^#{1,6}\s+|^>\s+|^(?:[-*]|\d+\.)\s+/, '')}</p>
                  ))
                ) : (
                  <MarkdownContent content={editorialSession?.candidate?.bodyMarkdown ?? generatedText?.replace(/^#\s+[^\n]+\n?/, '') ?? ''} />
                )}
              </article>
            )}
          </div>
          {editorialSession?.layout?.fallbackReason && <details className="text-xs text-amber-800"><summary className="cursor-pointer">查看回退后的原始代码</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-stone-100 p-3">{generatedHtml}</pre></details>}
        </div>
      </ScrollArea>
      <div className="shrink-0 space-y-3 border-t border-stone-100 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {editorialSession?.phase === 'confirmed' && <p role="status" className="flex items-center gap-2 text-sm font-medium text-green-700"><CheckCircle2 className="h-4 w-4" />已确认成稿</p>}
        {highIssues.length > 0 && pending && <section aria-label="高危审核处理" className="motion-panel-enter space-y-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-medium">审核发现 {highIssues.length} 项高危问题，尚未排版。</p>
          <div className="flex flex-wrap gap-2"><Button disabled={confirming} onClick={onRepairAudit} className="bg-red-700 text-white hover:bg-red-800">让 Agent 修复</Button><Button disabled={confirming} variant="outline" onClick={onWaiveAudit}>我仍要确认（人工豁免）</Button></div>
        </section>}
        {pending && !highIssues.length && <div className="flex flex-wrap items-center gap-3">
          <Button onClick={onConfirmFinal} disabled={!canConfirm || confirming} className="h-10 w-full bg-red-700 text-white hover:bg-red-800 sm:w-auto">
            {confirming ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <CheckCircle2 className="h-4 w-4" />}{confirming ? '确认中' : '确认成稿'}
          </Button>
          {!canConfirm && onCheck && <button type="button" onClick={onCheck} className="min-h-11 text-xs text-red-700 underline underline-offset-4">查看 {editorialSession?.gate?.blockers.length ?? 0} 项阻塞</button>}
        </div>}
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" disabled={outputLocked} onClick={handleCopyHtmlClick} className="h-11 rounded-lg px-2">
            {copiedHtml ? (
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-green-600 motion-badge-pop" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path pathLength="1" className="motion-check-draw" d="M20 6 9 17l-5-5" />
              </svg>
            ) : (
              <Copy className="h-4 w-4" />
            )}
            复制 HTML
          </Button>
          <Button variant="outline" disabled={outputLocked} onClick={onSaveDraft} className="h-11 rounded-lg px-2"><FileText className="h-4 w-4" />保存草稿</Button>
          <Button variant="outline" disabled={outputLocked} onClick={onExportWord} className="h-11 rounded-lg px-2"><Download className="h-4 w-4" />导出 Word</Button>
        </div>
      </div>
    </div>
  );
}
