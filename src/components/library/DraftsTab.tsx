import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { PenTool, Trash2, Copy } from 'lucide-react';
import { showToast } from '@/components/ui/toaster';
import { safeArticleHtml } from '@/lib/safeArticleHtml';
import type { GeneratedDraft } from '@/types';

export interface DraftsTabProps {
  drafts: GeneratedDraft[];
  expandedId: string | null;
  onToggleExpand: (id: string | null) => void;
  onDelete: (id: string) => void;
  onNavigate?: (page: string) => void;
  searchQuery?: string;
}

const formatDateTime = (timestamp: number) =>
  new Date(timestamp).toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

const formatShortDate = (timestamp: number) => {
  const d = new Date(timestamp);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

function resolveDraftTitle(draft: GeneratedDraft): string {
  const paramTitle =
    typeof draft.paramsJson?.title === 'string' && draft.paramsJson.title.trim()
      ? draft.paramsJson.title.trim()
      : '';
  return (
    paramTitle ||
    draft.contentText.match(/^#\s+([^\r\n]+)/)?.[1]?.trim() ||
    '未命名草稿'
  );
}

function stripLeadingTitleLine(contentText: string, title: string): string {
  const lines = contentText.split(/\r?\n/);
  const firstNonEmptyIdx = lines.findIndex((line) => line.trim().length > 0);
  if (firstNonEmptyIdx === -1) return '';
  const firstLine = lines[firstNonEmptyIdx].trim();
  const normalizedTitle = title.trim();
  if (firstLine.startsWith('# ') || (normalizedTitle && firstLine === normalizedTitle)) {
    return lines.slice(firstNonEmptyIdx + 1).join('\n').trim();
  }
  return contentText.trim();
}

function getDraftExcerpt(draft: GeneratedDraft): string {
  const title = resolveDraftTitle(draft);
  const body = stripLeadingTitleLine(draft.contentText, title);
  return body
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s+/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 140);
}

function getDraftWordCount(draft: GeneratedDraft): number {
  const title = resolveDraftTitle(draft);
  const body = stripLeadingTitleLine(draft.contentText, title);
  return body.replace(/^#{1,6}\s+/gm, '').replace(/\s+/g, '').length;
}

function DraftCard({
  draft,
  onOpen,
  onRequestDelete,
}: {
  draft: GeneratedDraft;
  onOpen: (id: string) => void;
  onRequestDelete: (id: string) => void;
}) {
  const title = resolveDraftTitle(draft);
  const excerpt = getDraftExcerpt(draft);
  const wordCount = getDraftWordCount(draft);
  const hasHtml = Boolean(draft.contentHtml?.trim());

  return (
    <article
      onClick={() => onOpen(draft.id)}
      className="group flex flex-col justify-between rounded-xl border border-stone-200/90 bg-white p-4 transition-[transform,border-color,box-shadow,background-color] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-stone-300 hover:bg-stone-50/40 active:scale-[0.995] motion-reduce:transition-none cursor-pointer"
    >
      <div>
        <h3 className="font-semibold text-stone-900 text-[15px] leading-snug line-clamp-2 group-hover:text-red-700 transition-colors">
          {title}
        </h3>
        <p className="mt-2 text-xs text-stone-500 leading-relaxed line-clamp-2">
          {excerpt || '暂无正文摘要'}
        </p>
      </div>

      <div className="mt-3.5 pt-2.5 border-t border-stone-100 flex items-center justify-between gap-2 text-xs text-stone-400">
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden tabular-nums">
          {hasHtml ? (
            <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-medium shrink-0">
              秀米排版
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 font-medium shrink-0">
              纯文本
            </span>
          )}
          <span className="shrink-0">{wordCount} 字</span>
          <span className="truncate">{formatShortDate(draft.createdAt)}</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <Button
            variant="ghost"
            size="sm"
            aria-label={`复制 ${title} HTML`}
            title="复制 HTML"
            onClick={(e) => {
              e.stopPropagation();
              const payload = hasHtml
                ? safeArticleHtml(draft.contentHtml)
                : draft.contentText;
              const message = hasHtml
                ? 'HTML 已复制到剪贴板'
                : '文本已复制到剪贴板';
              navigator.clipboard
                ?.writeText(payload)
                .then(() => showToast(message, 'success'))
                .catch(() =>
                  showToast('无法访问剪贴板，请检查浏览器权限', 'error')
                );
            }}
            className="text-stone-500 hover:text-stone-900 hover:bg-stone-100 h-6 w-6 p-0 transition-colors"
          >
            <Copy className="w-3.5 h-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            aria-label={`删除 ${title}`}
            title="删除草稿"
            onClick={(e) => {
              e.stopPropagation();
              onRequestDelete(draft.id);
            }}
            className="text-red-600 hover:text-red-700 hover:bg-red-50 h-6 w-6 p-0 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </Button>
        </div>
      </div>
    </article>
  );
}

function SafeHtmlPreview({ html }: { html: string }) {
  const safeHtml = useMemo(() => safeArticleHtml(html), [html]);
  return (
    <div
      data-testid="draft-html-preview"
      className="rounded-lg border border-stone-100 bg-white p-4 overflow-x-auto"
      ref={(node) => {
        if (!node) return;
        const parsed = new DOMParser().parseFromString(safeHtml, 'text/html');
        const imported = [...parsed.body.childNodes].map((child) =>
          document.importNode(child, true)
        );
        node.replaceChildren(...imported);
      }}
    />
  );
}

function DraftReaderContent({
  draft,
  onClose,
  onRequestDelete,
}: {
  draft: GeneratedDraft;
  onClose: () => void;
  onRequestDelete: (id: string) => void;
}) {
  const hasHtml = Boolean(draft.contentHtml?.trim());
  const [viewMode, setViewMode] = useState<'html' | 'text'>(
    hasHtml ? 'html' : 'text'
  );
  const effectiveViewMode = hasHtml ? viewMode : 'text';
  const title = resolveDraftTitle(draft);
  const wordCount = getDraftWordCount(draft);
  const cleanBody = useMemo(
    () => stripLeadingTitleLine(draft.contentText, title),
    [draft.contentText, title]
  );
  const paragraphs = useMemo(
    () =>
      cleanBody
        .split(/\n\n+/)
        .map((b) => b.trim())
        .filter(Boolean),
    [cleanBody]
  );

  return (
    <>
      <div className="px-6 pt-5 pb-4 border-b border-stone-100 pr-12">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-stone-400">
          <div className="flex flex-wrap items-center gap-1.5">
            {hasHtml ? (
              <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 font-medium">
                秀米排版
              </span>
            ) : (
              <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600 font-medium">
                纯文本
              </span>
            )}
            <span className="tabular-nums ml-1">{wordCount} 字</span>
            <span className="tabular-nums">{formatDateTime(draft.createdAt)}</span>
          </div>

          {hasHtml && (
            <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-stone-100">
              <button
                type="button"
                onClick={() => setViewMode('html')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  effectiveViewMode === 'html'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                富文本预览
              </button>
              <button
                type="button"
                onClick={() => setViewMode('text')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  effectiveViewMode === 'text'
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                纯文本
              </button>
            </div>
          )}
        </div>

        <DialogTitle className="text-lg sm:text-xl font-bold text-stone-900 leading-snug mt-2">
          {title}
        </DialogTitle>
        <DialogDescription className="sr-only">
          草稿详情预览
        </DialogDescription>
      </div>

      <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-5 [scrollbar-gutter:stable]">
        {effectiveViewMode === 'html' && hasHtml ? (
          <SafeHtmlPreview html={draft.contentHtml} />
        ) : (
          <div className="space-y-3">
            {paragraphs.map((para, idx) => {
              if (/^#{1,6}\s+/.test(para)) {
                const heading = para.replace(/^#{1,6}\s+/, '').trim();
                return (
                  <h4
                    key={idx}
                    className="text-base font-bold text-stone-900 pt-2"
                  >
                    {heading}
                  </h4>
                );
              }
              return (
                <p
                  key={idx}
                  className="text-[15px] text-stone-700 leading-relaxed whitespace-pre-wrap"
                >
                  {para}
                </p>
              );
            })}
          </div>
        )}
      </div>

      <div className="px-6 py-3.5 border-t border-stone-100 bg-stone-50/60 flex flex-wrap items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="text-red-600 hover:text-red-700 hover:bg-red-50"
          onClick={() => {
            onClose();
            onRequestDelete(draft.id);
          }}
        >
          <Trash2 className="w-3.5 h-3.5 mr-1.5" />
          删除草稿
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              navigator.clipboard
                ?.writeText(cleanBody)
                .then(() => showToast('纯文本已复制到剪贴板', 'success'))
                .catch(() =>
                  showToast('无法访问剪贴板，请检查浏览器权限', 'error')
                );
            }}
          >
            <Copy className="w-3.5 h-3.5 mr-1.5" />
            复制纯文本
          </Button>
          {hasHtml && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(safeArticleHtml(draft.contentHtml))
                  .then(() => showToast('HTML 已复制到剪贴板', 'success'))
                  .catch(() =>
                    showToast('无法访问剪贴板，请检查浏览器权限', 'error')
                  );
              }}
            >
              <Copy className="w-3.5 h-3.5 mr-1.5" />
              复制 HTML
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onClose}>
            关闭
          </Button>
        </div>
      </div>
    </>
  );
}

function DraftReaderDialog({
  draft,
  onClose,
  onRequestDelete,
}: {
  draft: GeneratedDraft | null;
  onClose: () => void;
  onRequestDelete: (id: string) => void;
}) {
  return (
    <Dialog open={draft !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85dvh] flex flex-col p-0 gap-0 overflow-hidden overscroll-contain">
        {draft && (
          <DraftReaderContent
            key={draft.id}
            draft={draft}
            onClose={onClose}
            onRequestDelete={onRequestDelete}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeleteDraftDialog({
  deleteConfirmId,
  onCancel,
  onConfirm,
}: {
  deleteConfirmId: string | null;
  onCancel: () => void;
  onConfirm: (id: string) => void;
}) {
  return (
    <Dialog open={deleteConfirmId !== null} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>确认删除</DialogTitle>
          <DialogDescription>
            确定要删除此草稿吗？此操作不可恢复。
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            取消
          </Button>
          <Button
            className="bg-red-600 hover:bg-red-700 text-white"
            onClick={() => {
              if (deleteConfirmId) {
                onConfirm(deleteConfirmId);
              }
            }}
          >
            确认删除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function DraftsTab({
  drafts,
  expandedId,
  onToggleExpand,
  onDelete,
  searchQuery = '',
}: DraftsTabProps) {
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const isSearching = Boolean(searchQuery.trim());
  const activeDraft = useMemo(
    () => drafts.find((d) => d.id === expandedId) ?? null,
    [drafts, expandedId]
  );

  return (
    <>
      {drafts.length === 0 ? (
        <div className="text-center py-12 bg-stone-50 rounded-xl border border-stone-200/80">
          <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center mx-auto mb-3">
            <PenTool className="w-6 h-6 text-stone-400" />
          </div>
          <p className="text-stone-700 font-medium text-sm">
            {isSearching ? '未找到匹配的草稿' : '暂无草稿'}
          </p>
          <p className="text-xs text-stone-400 mt-1">
            {isSearching
              ? '请尝试其他关键词'
              : '在创作 Agent 页面保存的草稿会显示在这里'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {drafts.map((draft) => (
            <DraftCard
              key={draft.id}
              draft={draft}
              onOpen={(id) => onToggleExpand(id)}
              onRequestDelete={(id) => setDeleteConfirmId(id)}
            />
          ))}
        </div>
      )}

      <DraftReaderDialog
        draft={activeDraft}
        onClose={() => onToggleExpand(null)}
        onRequestDelete={(id) => setDeleteConfirmId(id)}
      />

      <DeleteDraftDialog
        deleteConfirmId={deleteConfirmId}
        onCancel={() => setDeleteConfirmId(null)}
        onConfirm={(id) => {
          onDelete(id);
          setDeleteConfirmId(null);
        }}
      />
    </>
  );
}
