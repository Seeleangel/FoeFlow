import { useState } from 'react';
import type { EditorialSession } from '@/lib/editorialTypes';
import { isWebApp } from '@/lib/platform';
import { safeArticleHtml } from '@/lib/safeArticleHtml';
import type { EditorialHandoff } from '@/lib/editorialAgent';
import type { AuditRecord } from '@/types';
import { CheckCircle2, Copy, Download, FileText, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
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
}

export default function PreviewPanel({
  generatedHtml, generatedText, deliveryAudit, onRepairAudit, onWaiveAudit, editorial, editorialSession, canConfirm, outputLocked, onConfirmFinal, onClose, onCheck, confirming = false,
  onCopyHtml, onSaveDraft, onExportWord,
}: PreviewPanelProps) {
  const [wide, setWide] = useState(false);
  const highIssues = deliveryAudit?.resultJson.issues.filter(issue => issue.severity === 'high') ?? [];
  if (!generatedHtml && !generatedText && !editorialSession?.candidate) {
    if (editorialSession) return null;
    return <div className="flex h-full items-center justify-center p-8 text-center"><div>
      <FileText className="mx-auto mb-4 h-8 w-8 text-stone-500" />
      <p className="font-medium text-stone-700">暂无生成内容</p>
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
        </div>
        <div className="flex items-center gap-1 text-xs">
          <Button variant={!wide ? 'secondary' : 'ghost'} size="sm" aria-pressed={!wide} onClick={() => setWide(false)}>手机宽度</Button>
          <Button variant={wide ? 'secondary' : 'ghost'} size="sm" aria-pressed={wide} onClick={() => setWide(true)}>适应宽度</Button>
          {onClose && <Button variant="ghost" size="icon-sm" aria-label="关闭排版预览" onClick={onClose}><X /></Button>}
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-5 p-4 sm:p-5">
          {editorialSession?.layout?.fallbackReason && <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            {editorialSession.layout.fallbackReason === 'invalid_layout' ? '自由排版未通过 HTML 校验，已回退模板' : '自由排版模型调用失败，已回退模板'}
          </div>}
          {!!editorialSession?.layout?.repairCount && !editorialSession.layout.fallbackReason && <p role="status" className="rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-600">HTML 自动修复 {editorialSession.layout.repairCount} 处</p>}
          {editorial && !editorialSession && <section aria-label="稿件确认" className="space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm text-stone-700">
            <p role="status" className="font-semibold text-stone-900">{editorial.status === 'confirmed' ? '已确认成稿' : '待你确认成稿'}</p>
            {editorial.status === 'pending' && <p>核对正文、排版和事实后确认。如需改动，在对话中告诉 Agent。</p>}
            {editorial.notes.length > 0 && <><p className="font-medium">需人工核对</p><ul className="list-disc space-y-1 break-words pl-5">{editorial.notes.map((note, index) => <li key={index}>{note}</li>)}</ul></>}
            {editorial.sources.length > 0 && <p className="break-words">检索到的工作台素材：{editorial.sources.join('、')}</p>}
          </section>}
          <div className={`mx-auto rounded-xl border border-stone-200 bg-stone-100 p-2 ${wide ? 'max-w-[680px]' : 'max-w-[375px]'}`}>
            {generatedHtml ? <div className="overflow-hidden bg-white" dangerouslySetInnerHTML={{ __html: safeArticleHtml(generatedHtml) }} /> : <article className="bg-white p-4 text-sm leading-6 text-stone-800"><h1 className="mb-4 text-xl font-semibold">{editorialSession?.candidate?.title}</h1><div className="whitespace-pre-wrap">{editorialSession?.candidate?.bodyMarkdown ?? generatedText?.replace(/^#\s+[^\n]+\n?/, '')}</div></article>}
          </div>
          {editorialSession?.layout?.fallbackReason && <details className="text-xs text-amber-800"><summary className="cursor-pointer">查看回退后的原始代码</summary><pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-stone-100 p-3">{generatedHtml}</pre></details>}
        </div>
      </ScrollArea>
      <div className="shrink-0 space-y-3 border-t border-stone-100 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        {editorialSession?.phase === 'confirmed' && <p role="status" className="flex items-center gap-2 text-sm font-medium text-green-700"><CheckCircle2 className="h-4 w-4" />已确认成稿</p>}
        {!!highIssues.length && pending && <section aria-label="高危审核处理" className="space-y-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <p className="font-medium">审核发现 {highIssues.length} 项高危问题，尚未排版。</p>
          <div className="flex flex-wrap gap-2"><Button disabled={confirming} onClick={onRepairAudit} className="bg-red-700 text-white hover:bg-red-800">让 Agent 修复</Button><Button disabled={confirming} variant="outline" onClick={onWaiveAudit}>我仍要确认（人工豁免）</Button></div>
        </section>}
        {pending && !highIssues.length && <div className="flex flex-wrap items-center gap-3">
          <Button onClick={onConfirmFinal} disabled={!canConfirm || confirming} className="h-10 w-full bg-red-700 text-white hover:bg-red-800 sm:w-auto">
            {confirming ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" /> : <CheckCircle2 className="h-4 w-4" />}{confirming ? '确认中' : '确认成稿'}
          </Button>
          {!canConfirm && onCheck && <button type="button" onClick={onCheck} className="min-h-11 text-xs text-red-700 underline underline-offset-4">查看 {editorialSession?.gate?.blockers.length ?? 0} 项阻塞</button>}
        </div>}
        {outputLocked && <p className="text-xs text-stone-600">确认成稿后可复制、保存和导出；请先查看检查项解除阻塞。</p>}
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" disabled={outputLocked} onClick={onCopyHtml} className="h-11 rounded-lg px-2"><Copy className="h-4 w-4" />复制 HTML</Button>
          <Button variant="outline" disabled={outputLocked} onClick={onSaveDraft} className="h-11 rounded-lg px-2"><FileText className="h-4 w-4" />保存草稿</Button>
          <Button variant="outline" disabled={outputLocked} onClick={onExportWord} className="h-11 rounded-lg px-2"><Download className="h-4 w-4" />导出 Word</Button>
        </div>
      </div>
    </div>
  );
}
