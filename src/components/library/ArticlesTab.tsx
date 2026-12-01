import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { showToast } from '@/components/ui/toaster';
import { isBuiltinArticle } from '@/lib/seedBuiltinArticles';
import { Book, Copy, ExternalLink, Plus, Trash2 } from 'lucide-react';
import type { UserArticle } from '@/types';

const PRESET_ARTICLE_TAGS = [
  '团校风采',
  '影子校长',
  '社会实践',
  '学术讲座',
  '志愿服务',
  '节气与校园',
  '人物专访',
  '师德师风',
] as const;

export const PAGE_SIZE = 24;

type SourceFilter = 'all' | 'builtin' | 'custom';

export interface ArticlesTabProps {
  newTitle: string;
  newContent: string;
  newTags?: string[];
  onTitleChange: (v: string) => void;
  onContentChange: (v: string) => void;
  onTagsChange?: (tags: string[]) => void;
  onAdd: () => void;
  articles: UserArticle[];
  emptyMessage: string;
  emptyHint: string;
  expandedId: string | null;
  onToggleExpand: (id: string | null) => void;
  onDelete: (id: string) => void;
  canAdd: boolean;
  isAddOpen?: boolean;
  onAddOpenChange?: (open: boolean) => void;
}

const formatDate = (timestamp: number) =>
  new Date(timestamp).toLocaleDateString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

const formatShortDate = (timestamp: number) => {
  const d = new Date(timestamp);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
};

const getArticleExcerpt = (content: string) =>
  content
    .split(/\r?\n/)
    .map((line) => line.replace(/^#{1,6}\s+/, '').trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 140);

const getWordCount = (content: string) =>
  content.replace(/^#{1,6}\s+/gm, '').replace(/\s+/g, '').length;

function computeTopTags(articles: UserArticle[]): string[] {
  const counts = new Map<string, number>();
  for (const article of articles) {
    for (const rawTag of article.tags ?? []) {
      const tag = rawTag.trim();
      if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([tag]) => tag);
}

function ArticleCard({
  article,
  onOpen,
  onRequestDelete,
}: {
  article: UserArticle;
  onOpen: (id: string) => void;
  onRequestDelete: (id: string) => void;
}) {
  const builtin = isBuiltinArticle(article.id);
  const visibleTags = (article.tags ?? []).slice(0, 2);

  return (
    <article
      onClick={() => onOpen(article.id)}
      className="group flex flex-col justify-between rounded-xl border border-stone-200/90 bg-white p-4 transition-[transform,border-color,box-shadow,background-color] duration-180 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-stone-300 hover:bg-stone-50/40 active:scale-[0.995] motion-reduce:transition-none cursor-pointer"
    >
      <div>
        <h3 className="font-semibold text-stone-900 text-[15px] leading-snug line-clamp-2 group-hover:text-red-700 transition-colors">
          {article.title}
        </h3>
        <p className="mt-2 text-xs text-stone-500 leading-relaxed line-clamp-2">
          {getArticleExcerpt(article.content)}
        </p>
      </div>

      <div className="mt-3.5 pt-2.5 border-t border-stone-100 flex items-center justify-between gap-2 text-xs text-stone-400">
        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden">
          {builtin ? (
            <span className="px-1.5 py-0.5 rounded bg-red-50 text-red-700 font-medium shrink-0">
              官方范文
            </span>
          ) : (
            <span className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 font-medium shrink-0">
              自建
            </span>
          )}
          {visibleTags.map((tag) => (
            <span
              key={tag}
              className="px-1.5 py-0.5 rounded bg-stone-100 text-stone-600 truncate"
            >
              {tag}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0 tabular-nums">
          <span>{getWordCount(article.content)} 字</span>
          <span>{formatShortDate(article.createdAt)}</span>
          {!builtin && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`删除 ${article.title}`}
              onClick={(e) => {
                e.stopPropagation();
                onRequestDelete(article.id);
              }}
              className="text-red-600 hover:text-red-700 hover:bg-red-50 h-6 w-6 p-0 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}

function ArticleReaderDialog({
  article,
  onClose,
  onRequestDelete,
}: {
  article: UserArticle | null;
  onClose: () => void;
  onRequestDelete: (id: string) => void;
}) {
  const builtin = article ? isBuiltinArticle(article.id) : true;
  const blocks = useMemo(
    () =>
      article
        ? article.content
            .split(/\n\n+/)
            .map((b) => b.trim())
            .filter(Boolean)
        : [],
    [article]
  );

  return (
    <Dialog open={article !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl max-h-[85dvh] flex flex-col p-0 gap-0 overflow-hidden overscroll-contain">
        {article && (
          <>
            <div className="px-6 pt-5 pb-4 border-b border-stone-100 pr-12">
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-stone-400">
                {builtin ? (
                  <span className="px-2 py-0.5 rounded bg-red-50 text-red-700 font-medium">
                    官方范文
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-stone-100 text-stone-600 font-medium">
                    自建素材
                  </span>
                )}
                {(article.tags ?? []).map((tag) => (
                  <span
                    key={tag}
                    className="px-2 py-0.5 rounded bg-stone-100 text-stone-600"
                  >
                    {tag}
                  </span>
                ))}
                <span className="tabular-nums ml-1">
                  {getWordCount(article.content)} 字
                </span>
                <span className="tabular-nums">
                  {formatDate(article.createdAt)}
                </span>
              </div>
              <DialogTitle className="text-lg sm:text-xl font-bold text-stone-900 leading-snug mt-2">
                {article.title}
              </DialogTitle>
              <DialogDescription className="sr-only">
                文章全文阅读
              </DialogDescription>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-6 py-5 space-y-3 [scrollbar-gutter:stable]">
              {blocks.map((block, idx) => {
                if (/^#{1,6}\s+/.test(block)) {
                  const headingText = block.replace(/^#{1,6}\s+/, '').trim();
                  return (
                    <h4
                      key={idx}
                      className="text-base font-bold text-stone-900 pt-2"
                    >
                      {headingText}
                    </h4>
                  );
                }
                return (
                  <p
                    key={idx}
                    className="text-[15px] text-stone-700 leading-relaxed whitespace-pre-wrap"
                  >
                    {block}
                  </p>
                );
              })}
            </div>

            <div className="px-6 py-3.5 border-t border-stone-100 bg-stone-50/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                {article.sourceUrl && (
                  <a
                    href={article.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-stone-500 hover:text-stone-800 transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    查看原文链接
                  </a>
                )}
                {!builtin && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      const targetId = article.id;
                      onClose();
                      onRequestDelete(targetId);
                    }}
                    className="text-red-600 hover:text-red-700 hover:bg-red-50 h-8 px-2.5 text-xs"
                  >
                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                    删除文章
                  </Button>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(article.content)
                      .then(() => showToast('文章全文已复制', 'success'))
                      .catch(() =>
                        showToast('无法访问剪贴板，请检查浏览器权限', 'error')
                      );
                  }}
                >
                  <Copy className="w-3.5 h-3.5 mr-1.5" />
                  复制全文
                </Button>
                <Button variant="outline" size="sm" onClick={onClose}>
                  关闭
                </Button>
              </div>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function AddArticleDialog({
  open,
  onOpenChange,
  newTitle,
  newContent,
  selectedTags,
  onTitleChange,
  onContentChange,
  onTagsChange,
  onSubmit,
  canAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  newTitle: string;
  newContent: string;
  selectedTags: string[];
  onTitleChange: (v: string) => void;
  onContentChange: (v: string) => void;
  onTagsChange: (tags: string[]) => void;
  onSubmit: () => void;
  canAdd: boolean;
}) {
  const [customTagInput, setCustomTagInput] = useState('');

  const toggleTag = (tag: string) => {
    if (selectedTags.includes(tag)) {
      onTagsChange(selectedTags.filter((t) => t !== tag));
    } else {
      onTagsChange([...selectedTags, tag]);
    }
  };

  const handleAddCustomTag = () => {
    const trimmed = customTagInput.trim();
    if (!trimmed) return;
    if (!selectedTags.includes(trimmed)) {
      onTagsChange([...selectedTags, trimmed]);
    }
    setCustomTagInput('');
  };

  const allTagOptions = Array.from(
    new Set([...PRESET_ARTICLE_TAGS, ...selectedTags])
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg overscroll-contain">
        <DialogHeader>
          <DialogTitle className="text-base font-bold text-stone-900">
            添加文章素材
          </DialogTitle>
          <DialogDescription className="sr-only">
            添加自定义文章到素材库
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div>
            <label
              htmlFor="new-article-title"
              className="text-xs font-medium text-stone-700 mb-1.5 block"
            >
              文章标题
            </label>
            <Input
              id="new-article-title"
              placeholder="请输入文章标题"
              value={newTitle}
              onChange={(e) => onTitleChange(e.target.value)}
            />
          </div>

          <div>
            <label className="text-xs font-medium text-stone-700 mb-1.5 block">
              分类标签（可选）
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {allTagOptions.map((tag) => {
                const active = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => toggleTag(tag)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      active
                        ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 hover:text-stone-900'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
            <Input
              placeholder="输入自定义标签后按回车..."
              value={customTagInput}
              onChange={(e) => setCustomTagInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddCustomTag();
                }
              }}
              className="h-8 text-xs"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="new-article-content"
                className="text-xs font-medium text-stone-700"
              >
                文章内容
              </label>
              <span className="text-xs text-stone-400 tabular-nums">
                {newContent.trim().length} 字
              </span>
            </div>
            <Textarea
              id="new-article-content"
              placeholder="粘贴文章正文内容..."
              value={newContent}
              onChange={(e) => onContentChange(e.target.value)}
              rows={8}
              className="resize-y max-h-[40dvh]"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button
            onClick={onSubmit}
            disabled={canAdd}
            className="bg-red-600 hover:bg-red-700 text-white"
          >
            确认添加
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function ArticlesTab({
  newTitle,
  newContent,
  newTags,
  onTitleChange,
  onContentChange,
  onTagsChange,
  onAdd,
  articles,
  emptyMessage,
  emptyHint,
  expandedId,
  onToggleExpand,
  onDelete,
  canAdd,
  isAddOpen,
  onAddOpenChange,
}: ArticlesTabProps) {
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all');
  const [activeTag, setActiveTag] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [internalAddOpen, setInternalAddOpen] = useState(false);
  const [internalTags, setInternalTags] = useState<string[]>([]);

  const addModalOpen = isAddOpen ?? internalAddOpen;
  const setAddModalOpen = onAddOpenChange ?? setInternalAddOpen;
  const selectedNewTags = newTags ?? internalTags;
  const setSelectedNewTags = onTagsChange ?? setInternalTags;

  const builtinCount = useMemo(
    () => articles.filter((a) => isBuiltinArticle(a.id)).length,
    [articles]
  );
  const customCount = articles.length - builtinCount;

  const sourceFilteredArticles = useMemo(() => {
    if (sourceFilter === 'builtin') {
      return articles.filter((a) => isBuiltinArticle(a.id));
    }
    if (sourceFilter === 'custom') {
      return articles.filter((a) => !isBuiltinArticle(a.id));
    }
    return articles;
  }, [articles, sourceFilter]);

  const topTags = useMemo(
    () => computeTopTags(sourceFilteredArticles),
    [sourceFilteredArticles]
  );

  const effectiveTag =
    activeTag !== 'all' && topTags.includes(activeTag) ? activeTag : 'all';

  const visibleArticles = useMemo(() => {
    if (effectiveTag === 'all') return sourceFilteredArticles;
    return sourceFilteredArticles.filter((a) =>
      a.tags?.includes(effectiveTag)
    );
  }, [sourceFilteredArticles, effectiveTag]);

  const totalPages = Math.max(1, Math.ceil(visibleArticles.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pagedArticles = useMemo(
    () =>
      visibleArticles.slice(
        (safePage - 1) * PAGE_SIZE,
        safePage * PAGE_SIZE
      ),
    [visibleArticles, safePage]
  );

  const activeArticle = useMemo(
    () => articles.find((a) => a.id === expandedId) ?? null,
    [articles, expandedId]
  );

  const sourceOptions: { key: SourceFilter; label: string }[] = [
    { key: 'all', label: `全部 (${articles.length})` },
    { key: 'builtin', label: `官方范文 (${builtinCount})` },
    { key: 'custom', label: `自建素材 (${customCount})` },
  ];

  return (
    <>
      {/* 来源与高频标签筛选栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-stone-100">
            {sourceOptions.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setSourceFilter(opt.key);
                  setCurrentPage(1);
                }}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors tabular-nums ${
                  sourceFilter === opt.key
                    ? 'bg-white text-stone-900 shadow-xs'
                    : 'text-stone-600 hover:text-stone-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {topTags.length > 0 && (
            <>
              <span className="h-3.5 w-px bg-stone-200 mx-0.5 hidden sm:inline-block" />
              {topTags.map((tag) => {
                const isSelected = effectiveTag === tag;
                return (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => {
                      setActiveTag(isSelected ? 'all' : tag);
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      isSelected
                        ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70 hover:text-stone-900'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </>
          )}
        </div>

        {!onAddOpenChange && (
          <Button
            onClick={() => setAddModalOpen(true)}
            className="bg-red-600 hover:bg-red-700 text-white shrink-0"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            添加文章
          </Button>
        )}
      </div>

      {/* 文章多列卡片网格 */}
      {visibleArticles.length === 0 ? (
        <div className="text-center py-12 bg-stone-50 rounded-xl border border-stone-200/80">
          <div className="w-12 h-12 rounded-full bg-stone-100 flex items-center justify-center mx-auto mb-3">
            <Book className="w-6 h-6 text-stone-400" />
          </div>
          <p className="text-stone-700 font-medium text-sm">
            {sourceFilter === 'custom' && articles.length > 0
              ? '暂无自建文章素材'
              : emptyMessage}
          </p>
          <p className="text-xs text-stone-400 mt-1">
            {sourceFilter === 'custom' && articles.length > 0
              ? '点击右上角「添加文章」录入自定义推文素材'
              : emptyHint}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {pagedArticles.map((article) => (
              <ArticleCard
                key={article.id}
                article={article}
                onOpen={(id) => onToggleExpand(id)}
                onRequestDelete={(id) => setDeleteConfirmId(id)}
              />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="mt-6 pt-4 border-t border-stone-200/80 flex items-center justify-between gap-4 text-xs text-stone-500">
              <span className="tabular-nums">
                {`共 ${visibleArticles.length} 篇 · 第 ${safePage} / ${totalPages} 页`}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(safePage - 1)}
                  className="h-8 px-3 text-xs"
                >
                  上一页
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(safePage + 1)}
                  className="h-8 px-3 text-xs"
                >
                  下一页
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {/* 独立阅读弹窗 */}
      <ArticleReaderDialog
        article={activeArticle}
        onClose={() => onToggleExpand(null)}
        onRequestDelete={(id) => setDeleteConfirmId(id)}
      />

      {/* 添加文章弹窗 */}
      <AddArticleDialog
        open={addModalOpen}
        onOpenChange={setAddModalOpen}
        newTitle={newTitle}
        newContent={newContent}
        selectedTags={selectedNewTags}
        onTitleChange={onTitleChange}
        onContentChange={onContentChange}
        onTagsChange={setSelectedNewTags}
        onSubmit={() => {
          onAdd();
          if (!onAddOpenChange) setInternalAddOpen(false);
        }}
        canAdd={canAdd}
      />

      {/* 删除确认弹窗 */}
      <Dialog
        open={deleteConfirmId !== null}
        onOpenChange={(open) => !open && setDeleteConfirmId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定要删除这篇文章吗？此操作不可恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)}>
              取消
            </Button>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={() => {
                if (deleteConfirmId && !isBuiltinArticle(deleteConfirmId)) {
                  onDelete(deleteConfirmId);
                }
                setDeleteConfirmId(null);
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
