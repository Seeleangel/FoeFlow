import type { EditorialSession } from '@/lib/editorialTypes';
import { isWebApp } from '@/lib/platform';
import { safeArticleHtml } from '@/lib/safeArticleHtml';
import type { EditorialHandoff } from '@/lib/editorialAgent';
import { FileText, Copy, Download, CheckCircle2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface PreviewPanelProps {
  generatedHtml: string;
  generatedTitle?: string;
  editorial?: EditorialHandoff;
  editorialSession?: EditorialSession;
  canConfirm: boolean;
  outputLocked: boolean;
  onConfirmFinal: () => void;
  onClose?: () => void;
  onCopyHtml: () => void;
  onSaveDraft: () => void;
  onExportWord: () => void;
}

export default function PreviewPanel({
  generatedHtml, editorial, editorialSession, canConfirm, outputLocked, onConfirmFinal, onClose,
  onCopyHtml, onSaveDraft, onExportWord,
}: PreviewPanelProps) {
  return (
    <div className="h-full overflow-y-auto">
      {generatedHtml && (
        <div className="border border-stone-200 rounded-2xl bg-white shadow-lg shadow-stone-100/50 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-100 bg-gradient-to-r from-stone-50/50 to-white px-7 py-5">
            <div className="flex min-w-0 flex-wrap items-center gap-2.5 font-semibold text-stone-900">
              <FileText className="w-5 h-5 text-green-600 animate-pulse-slow" />
              <span className="text-lg">生成结果</span>
              {editorialSession?.lastRun?.stop && editorialSession.candidate && <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-800">
                第 {editorialSession.lastRun.stop.preserved.candidateRevision ?? editorialSession.candidate.revision} 版 · 本次失败未修改
              </span>}
              {editorialSession?.layout?.fallbackReason && <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-normal text-amber-800">自由排版失败，已回退模板（{editorialSession.layout.fallbackReason === 'invalid_layout' ? 'HTML 未通过校验' : '模型调用失败'}）</span>}
              {!!editorialSession?.layout?.repairCount && !editorialSession.layout.fallbackReason && <span className="rounded-full border border-stone-300 bg-stone-50 px-2 py-0.5 text-xs font-normal text-stone-600">HTML 自动修复 {editorialSession.layout.repairCount} 处</span>}
            </div>
            {onClose && <button type="button" aria-label="关闭排版预览" onClick={onClose} className="rounded-md p-2 text-stone-500 hover:bg-stone-100 hover:text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"><X className="h-4 w-4" /></button>}
          </div>
          <div className="space-y-6 p-4 sm:p-7">
            {editorial && !editorialSession && (
              <section aria-label="稿件确认" className="space-y-2 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm text-stone-700">
                <p role="status" className="font-semibold text-stone-900">{editorial.status === 'confirmed' ? '已确认成稿' : '待你确认成稿'}</p>
                {editorial.status === 'pending' && <p>核对正文、排版和事实后确认。如需改动，在对话中告诉 Agent。</p>}
                {editorial.notes.length > 0 && <>
                  <p className="font-medium">需人工核对</p>
                  <ul className="list-disc space-y-1 break-words pl-5">{editorial.notes.map((note, index) => <li key={index}>{note}</li>)}</ul>
                </>}
                {editorial.sources.length > 0 && <p className="break-words">检索到的工作台素材：{editorial.sources.join('、')}</p>}
              </section>
            )}
            <div className="border border-stone-200 rounded-xl overflow-hidden" dangerouslySetInnerHTML={{ __html: safeArticleHtml(generatedHtml) }} />
            {(editorialSession?.phase === 'pending_confirmation' || !editorialSession && editorial?.status === 'pending') && (
              <Button onClick={onConfirmFinal} disabled={!canConfirm} className="h-11 bg-red-700 px-4 text-white hover:bg-red-800">
                <CheckCircle2 className="size-4" aria-hidden="true" /> 确认成稿
              </Button>
            )}
            <div className="flex flex-wrap gap-3 pt-4 border-t border-stone-100">
              <Button variant="outline" disabled={outputLocked} onClick={onCopyHtml} className="flex-1 h-11 rounded-xl"><Copy className="w-4 h-4 mr-2" />复制 HTML</Button>
              <Button variant="outline" disabled={outputLocked} onClick={onSaveDraft} className="flex-1 h-11 rounded-xl"><FileText className="w-4 h-4 mr-2" />保存草稿</Button>
              <Button variant="outline" disabled={outputLocked} onClick={onExportWord} className="flex-1 h-11 rounded-xl"><Download className="w-4 h-4 mr-2" />导出 Word</Button>
            </div>
          </div>
        </div>
      )}

      {!generatedHtml && !editorialSession && (
        <div className="bg-gradient-to-b from-stone-50/90 to-white rounded-2xl border border-stone-100 p-12 text-center">
          <FileText className="w-8 h-8 text-green-600 mx-auto mb-4" />
          <p className="text-stone-700 font-medium">暂无生成内容</p>
          <p className="text-sm text-stone-600 mt-1.5">{isWebApp ? '生成文章或排版现有稿件后，预览会显示在这里' : '在左侧与 AI 对话生成推文后，预览将显示在这里'}</p>
        </div>
      )}
    </div>
  );
}
