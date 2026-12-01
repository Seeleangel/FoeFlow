import { useEffect, useRef, useState } from 'react';
import { Book, History, Image, PenTool, Plus, Search, Activity } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { showToast } from '@/components/ui/toaster';
import ImageCompressorPanel from '@/components/ImageCompressorPanel';
import ArticlesTab from '@/components/library/ArticlesTab';
import DraftsTab from '@/components/library/DraftsTab';
import AuditsTab from '@/components/library/AuditsTab';
import AnalyticsPanel from '@/components/library/AnalyticsPanel';
import { getAllUserArticles, saveUserArticle, deleteUserArticle } from '@/lib/libraryStorage';
import { isBuiltinArticle, seedBuiltinArticles } from '@/lib/seedBuiltinArticles';
import { getAllDrafts, deleteDraft } from '@/lib/draftStorage';
import { getAllAuditRecords, deleteAuditRecord } from '@/lib/auditStorage';
import type { UserArticle, GeneratedDraft, AuditRecord } from '@/types';

const LIBRARY_TABS = [
  { key: 'articles' as const, icon: Book, label: '我的文章' },
  { key: 'drafts' as const, icon: PenTool, label: '草稿箱' },
  { key: 'audits' as const, icon: History, label: '审核历史' },
  { key: 'analytics' as const, icon: Activity, label: '指标' },
  { key: 'image-compress' as const, icon: Image, label: '图片压缩' },
];

function filterArticlesByQuery(articles: UserArticle[], query: string): UserArticle[] {
  const q = query.trim().toLowerCase();
  if (!q) return articles;
  return articles.filter(
    (article) =>
      article.title.toLowerCase().includes(q) ||
      article.content.toLowerCase().includes(q) ||
      (article.tags?.some((t) => t.toLowerCase().includes(q)) ?? false)
  );
}

function filterDraftsByQuery(drafts: GeneratedDraft[], query: string): GeneratedDraft[] {
  const q = query.trim().toLowerCase();
  if (!q) return drafts;
  return drafts.filter((draft) => {
    const paramTitle =
      typeof draft.paramsJson?.title === 'string' ? draft.paramsJson.title.trim() : '';
    const title = paramTitle || draft.contentText.match(/^#\s+([^\r\n]+)/)?.[1]?.trim() || '';
    return title.toLowerCase().includes(q) || draft.contentText.toLowerCase().includes(q);
  });
}

function filterAuditsByQuery(audits: AuditRecord[], query: string): AuditRecord[] {
  const q = query.trim().toLowerCase();
  if (!q) return audits;
  return audits.filter((audit) => {
    const contentMatch = audit.inputContent.toLowerCase().includes(q);
    const issueMatch = audit.resultJson.issues.some(
      (issue) =>
        issue.message.toLowerCase().includes(q) ||
        issue.suggestion?.toLowerCase().includes(q)
    );
    return contentMatch || issueMatch;
  });
}

export default function Library({
  onNavigate,
}: {
  onNavigate?: (page: string) => void;
}) {
  const [articles, setArticles] = useState<UserArticle[]>([]);
  const [drafts, setDrafts] = useState<GeneratedDraft[]>([]);
  const [audits, setAudits] = useState<AuditRecord[]>([]);
  const [activeTab, setActiveTab] = useState<'articles' | 'drafts' | 'audits' | 'image-compress' | 'analytics'>('articles');
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState<string[]>([]);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [mounted, setMounted] = useState(false);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const [sliderStyle, setSliderStyle] = useState({ left: 0, width: 0 });

  const EASE_OUT_QUART = 'cubic-bezier(0.25, 1, 0.5, 1)';

  const refresh = async () => {
    const [a, d, au] = await Promise.all([getAllUserArticles(), getAllDrafts(), getAllAuditRecords()]);
    setArticles(a);
    setDrafts(d);
    setAudits(au);
  };

  useEffect(() => {
    setMounted(true);
    seedBuiltinArticles()
      .catch(() => {})
      .then(() => refresh())
      .finally(() => setLoading(false));
  }, []);

  const handleAddArticle = async () => {
    if (!newTitle.trim() || !newContent.trim()) return;
    const article: UserArticle = {
      id: crypto.randomUUID(),
      title: newTitle.trim(),
      sourceUrl: '',
      content: newContent,
      templateId: null,
      tags: newTags,
      createdAt: Date.now(),
    };
    await saveUserArticle(article);
    setNewTitle('');
    setNewContent('');
    setNewTags([]);
    setIsAddOpen(false);
    showToast('文章已添加到素材库', 'success');
    await refresh();
  };

  const handleDelete = async (id: string) => {
    if (isBuiltinArticle(id)) return;
    await deleteUserArticle(id);
    await refresh();
  };

  const filteredArticles = filterArticlesByQuery(articles, searchQuery);
  const filteredDrafts = filterDraftsByQuery(drafts, searchQuery);
  const filteredAudits = filterAuditsByQuery(audits, searchQuery);

  const handleDeleteDraft = async (id: string) => {
    await deleteDraft(id);
    await refresh();
  };

  const handleDeleteAudit = async (id: string) => {
    await deleteAuditRecord(id);
    await refresh();
  };

  // Tab slider position indicator
  useEffect(() => {
    const updateSlider = () => {
      const container = tabContainerRef.current;
      if (!container) return;
      const activeIndex = LIBRARY_TABS.findIndex((t) => t.key === activeTab);
      const activeBtn = container.children[activeIndex + 1] as HTMLElement;
      if (activeBtn) {
        setSliderStyle({
          left: activeBtn.offsetLeft,
          width: activeBtn.offsetWidth,
        });
      }
    };
    updateSlider();
    window.addEventListener('resize', updateSlider);
    return () => window.removeEventListener('resize', updateSlider);
  }, [activeTab]);

  const handleTabChange = (key: typeof activeTab) => {
    if (key === activeTab) return;
    setActiveTab(key);
  };

  let searchPlaceholder = '搜索审核内容或问题...';
  if (activeTab === 'articles') {
    searchPlaceholder = '搜索文章标题、正文或标签...';
  } else if (activeTab === 'drafts') {
    searchPlaceholder = '搜索草稿标题或正文...';
  }

  return (
    <div className="px-5 sm:px-8 pt-8 pb-12">
      {/* 页面标题 */}
      <div
        className="mb-6"
        style={{
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(8px)',
          transition: `opacity 0.5s ${EASE_OUT_QUART}, transform 0.5s ${EASE_OUT_QUART}`,
        }}
      >
        <h1 className="text-2xl font-bold text-stone-900 tracking-tight">工作台</h1>
        <p className="text-sm text-stone-500 mt-1">管理文章素材、草稿、审核记录和图片压缩</p>
      </div>

      {/* 模式选择 - 滑动分段控制器 */}
      <div
        ref={tabContainerRef}
        className="relative flex flex-wrap gap-1 mb-6 p-1 bg-stone-100 rounded-lg w-fit"
        style={{
          opacity: mounted ? 1 : 0,
          transform: mounted ? 'translateY(0)' : 'translateY(6px)',
          transition: `opacity 0.45s ${EASE_OUT_QUART} 60ms, transform 0.45s ${EASE_OUT_QUART} 60ms`,
        }}
      >
        {/* 滑动背景 */}
        <div
          className="absolute top-1 bottom-1 left-0 bg-white rounded-md shadow-sm motion-reduce:transition-none"
          style={{
            width: sliderStyle.width,
            transform: `translate3d(${sliderStyle.left}px, 0, 0)`,
            transition: 'transform 220ms var(--ease-apple-spring), width 220ms var(--ease-apple-spring)',
          }}
        />
        {LIBRARY_TABS.map(({ key, icon: Icon, label }) => (
          <button
            key={key}
            onClick={() => handleTabChange(key)}
            className={`relative z-10 px-2 sm:px-4 py-2 rounded-md text-xs sm:text-sm font-medium transition-colors duration-200 ${
              activeTab === key ? 'text-stone-900' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Icon className="w-4 h-4 inline mr-2" />
            {label}
          </button>
        ))}
      </div>

      {/* 搜索栏 — 图片压缩以外显示 */}
      {activeTab !== 'image-compress' && activeTab !== 'analytics' && (
        <div
          className="flex items-center gap-3 mb-4"
          style={{
            opacity: mounted ? 1 : 0,
            transform: mounted ? 'translateY(0)' : 'translateY(4px)',
            transition: `opacity 0.4s ${EASE_OUT_QUART} 120ms, transform 0.4s ${EASE_OUT_QUART} 120ms`,
          }}
        >
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-400" />
            <Input
              placeholder={searchPlaceholder}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9"
            />
          </div>
          {activeTab === 'articles' && (
            <Button
              onClick={() => setIsAddOpen(true)}
              className="bg-red-600 hover:bg-red-700 text-white shrink-0"
            >
              <Plus className="w-4 h-4 mr-1.5" />
              添加文章
            </Button>
          )}
        </div>
      )}

      {/* Tab 内容区 */}
      <div>

      {/* Skeleton loading — crossfade to content */}
      <div className="relative">
        <div
          className={`space-y-3 transition-opacity duration-300 ${loading ? 'opacity-100' : 'opacity-0 pointer-events-none absolute inset-0'}`}
        >
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-32 w-full" />
        </div>
        <div className={`transition-opacity duration-300 ${loading ? 'opacity-0' : 'opacity-100'}`}>
          {activeTab !== 'image-compress' && (
            <div key={activeTab} className="motion-surface-enter">
              {activeTab === 'articles' && (
                <ArticlesTab
                  newTitle={newTitle}
                  newContent={newContent}
                  newTags={newTags}
                  onTitleChange={setNewTitle}
                  onContentChange={setNewContent}
                  onTagsChange={setNewTags}
                  onAdd={handleAddArticle}
                  articles={filteredArticles}
                  emptyMessage={searchQuery.trim() ? '未找到匹配的文章' : '暂无文章'}
                  emptyHint={searchQuery.trim() ? '请尝试其他关键词' : '添加第一篇文章素材吧'}
                  expandedId={expandedId}
                  onToggleExpand={setExpandedId}
                  onDelete={handleDelete}
                  canAdd={!newTitle.trim() || !newContent.trim()}
                  isAddOpen={isAddOpen}
                  onAddOpenChange={setIsAddOpen}
                />
              )}

              {activeTab === 'drafts' && (
                <DraftsTab
                  drafts={filteredDrafts}
                  expandedId={expandedId}
                  onToggleExpand={setExpandedId}
                  onDelete={handleDeleteDraft}
                  onNavigate={onNavigate}
                  searchQuery={searchQuery}
                />
              )}

              {activeTab === 'audits' && (
                <AuditsTab
                  audits={filteredAudits}
                  expandedId={expandedId}
                  onToggleExpand={setExpandedId}
                  onDelete={handleDeleteAudit}
                />
              )}

              {activeTab === 'analytics' && <AnalyticsPanel />}
            </div>
          )}

          {/* 图片压缩标签页 */}
          <div className={activeTab === 'image-compress' ? 'motion-surface-enter' : ''} style={{ display: activeTab === 'image-compress' ? 'block' : 'none' }}>
            <ImageCompressorPanel isActive={activeTab === 'image-compress'} />
          </div>

        </div>
      </div>
      </div>
    </div>
  );
}
