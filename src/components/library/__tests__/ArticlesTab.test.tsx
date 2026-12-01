import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ArticlesTab, { PAGE_SIZE } from '../ArticlesTab';
import { BUILTIN_ARTICLES, BUILTIN_ARTICLE_IDS, isBuiltinArticle } from '@/lib/seedBuiltinArticles';
import type { UserArticle } from '@/types';

afterEach(cleanup);

const customArticle: UserArticle = {
  id: 'custom-uuid-1234',
  title: '自建推文 | 教育学部春季学术沙龙顺利举行',
  sourceUrl: 'https://ed.ecnu.edu.cn/custom/1',
  content: '## 沙龙纪实\n\n春季学术沙龙在文科大楼顺利举行，师生围绕智能教育展开深入研讨。',
  templateId: null,
  tags: ['学术讲座', '自建标签'],
  createdAt: 1750000000000,
};

describe('isBuiltinArticle & ArticlesTab', () => {
  it('identifies all 335 built-in ECNU articles and returns false for custom UUIDs', () => {
    expect(BUILTIN_ARTICLE_IDS.size).toBe(335);
    for (const article of BUILTIN_ARTICLES) {
      expect(isBuiltinArticle(article.id)).toBe(true);
    }
    expect(isBuiltinArticle('ecnu-foeflow-001')).toBe(true);
    expect(isBuiltinArticle('ecnu-foeflow-031')).toBe(true);
    expect(isBuiltinArticle('ecnu-wx-001')).toBe(true);
    expect(isBuiltinArticle('ecnu-wx-304')).toBe(true);
    expect(isBuiltinArticle('custom-uuid-1234')).toBe(false);
    expect(isBuiltinArticle('a1b2c3d4-e5f6-7890-abcd-ef1234567890')).toBe(false);
  });

  it('renders the multi-column grid, hides delete buttons on built-in articles, and shows delete button on custom articles', () => {
    const sampleArticles = [BUILTIN_ARTICLES[0], BUILTIN_ARTICLES[4], customArticle];
    const onDelete = vi.fn();

    const { container } = render(
      <ArticlesTab
        newTitle=""
        newContent=""
        onTitleChange={vi.fn()}
        onContentChange={vi.fn()}
        onAdd={vi.fn()}
        articles={sampleArticles}
        emptyMessage="暂无文章"
        emptyHint="添加第一篇文章素材吧"
        expandedId={null}
        onToggleExpand={vi.fn()}
        onDelete={onDelete}
        canAdd={true}
      />
    );

    const grid = container.querySelector('.grid.grid-cols-1.md\\:grid-cols-2.xl\\:grid-cols-3');
    expect(grid).not.toBeNull();
    expect(container.querySelectorAll('article')).toHaveLength(3);

    // Built-in articles must not have delete buttons
    expect(
      screen.queryByRole('button', { name: `删除 ${BUILTIN_ARTICLES[0].title}` })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: `删除 ${BUILTIN_ARTICLES[4].title}` })
    ).not.toBeInTheDocument();

    // Custom article has a delete button
    const customDeleteBtn = screen.getByRole('button', {
      name: `删除 ${customArticle.title}`,
    });
    expect(customDeleteBtn).toBeInTheDocument();

    // Clicking custom delete button opens confirmation dialog and confirms deletion
    fireEvent.click(customDeleteBtn);
    expect(screen.getByText('确定要删除这篇文章吗？此操作不可恢复。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    expect(onDelete).toHaveBeenCalledWith(customArticle.id);
  });

  it('filters articles by source and tag pills and falls back to all when active tag disappears', () => {
    const sampleArticles = [BUILTIN_ARTICLES[0], BUILTIN_ARTICLES[4], customArticle];

    render(
      <ArticlesTab
        newTitle=""
        newContent=""
        onTitleChange={vi.fn()}
        onContentChange={vi.fn()}
        onAdd={vi.fn()}
        articles={sampleArticles}
        emptyMessage="暂无文章"
        emptyHint="添加第一篇文章素材吧"
        expandedId={null}
        onToggleExpand={vi.fn()}
        onDelete={vi.fn()}
        canAdd={true}
      />
    );

    expect(screen.getByRole('button', { name: '全部 (3)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '官方范文 (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '自建素材 (1)' })).toBeInTheDocument();

    // Filter by custom tag '学术讲座'
    fireEvent.click(screen.getByRole('button', { name: '学术讲座' }));
    expect(screen.getByText(customArticle.title)).toBeInTheDocument();
    expect(screen.queryByText(BUILTIN_ARTICLES[0].title)).not.toBeInTheDocument();

    // Switch source filter to '官方范文 (2)' -> '学术讲座' is not in builtin set, so it automatically falls back to showing all 2 builtin articles
    fireEvent.click(screen.getByRole('button', { name: '官方范文 (2)' }));
    expect(screen.getByText(BUILTIN_ARTICLES[0].title)).toBeInTheDocument();
    expect(screen.getByText(BUILTIN_ARTICLES[4].title)).toBeInTheDocument();
    expect(screen.queryByText(customArticle.title)).not.toBeInTheDocument();
  });

  it('opens the Reader Dialog when clicking a card and opens the Add Article Dialog when clicking 添加文章', () => {
    const onToggleExpand = vi.fn();
    const sampleArticles = [BUILTIN_ARTICLES[0], customArticle];

    const { rerender } = render(
      <ArticlesTab
        newTitle="新文章标题"
        newContent="新文章正文"
        onTitleChange={vi.fn()}
        onContentChange={vi.fn()}
        onAdd={vi.fn()}
        articles={sampleArticles}
        emptyMessage="暂无文章"
        emptyHint="添加第一篇文章素材吧"
        expandedId={null}
        onToggleExpand={onToggleExpand}
        onDelete={vi.fn()}
        canAdd={false}
      />
    );

    // Click card triggers onToggleExpand with article id
    fireEvent.click(screen.getByText(BUILTIN_ARTICLES[0].title));
    expect(onToggleExpand).toHaveBeenCalledWith(BUILTIN_ARTICLES[0].id);

    // Rerender with expandedId set to built-in article -> Reader Dialog opens without delete button
    rerender(
      <ArticlesTab
        newTitle="新文章标题"
        newContent="新文章正文"
        onTitleChange={vi.fn()}
        onContentChange={vi.fn()}
        onAdd={vi.fn()}
        articles={sampleArticles}
        emptyMessage="暂无文章"
        emptyHint="添加第一篇文章素材吧"
        expandedId={BUILTIN_ARTICLES[0].id}
        onToggleExpand={onToggleExpand}
        onDelete={vi.fn()}
        canAdd={false}
      />
    );

    expect(screen.getByRole('button', { name: '复制全文' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '删除文章' })).not.toBeInTheDocument();

    // Close reader and open Add Article Dialog
    rerender(
      <ArticlesTab
        newTitle="新文章标题"
        newContent="新文章正文"
        onTitleChange={vi.fn()}
        onContentChange={vi.fn()}
        onAdd={vi.fn()}
        articles={sampleArticles}
        emptyMessage="暂无文章"
        emptyHint="添加第一篇文章素材吧"
        expandedId={null}
        onToggleExpand={onToggleExpand}
        onDelete={vi.fn()}
        canAdd={false}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /添加文章/ }));
    expect(screen.getByText('添加文章素材')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('请输入文章标题')).toHaveValue('新文章标题');
    expect(screen.getByRole('button', { name: '确认添加' })).not.toBeDisabled();
  });

  it('paginates when more than 24 articles are passed and navigates across pages', () => {
    const thirtyArticles = BUILTIN_ARTICLES.slice(0, 30);

    const { container } = render(
      <ArticlesTab
        newTitle=""
        newContent=""
        onTitleChange={vi.fn()}
        onContentChange={vi.fn()}
        onAdd={vi.fn()}
        articles={thirtyArticles}
        emptyMessage="暂无文章"
        emptyHint="添加第一篇文章素材吧"
        expandedId={null}
        onToggleExpand={vi.fn()}
        onDelete={vi.fn()}
        canAdd={true}
      />
    );

    expect(PAGE_SIZE).toBe(24);
    expect(container.querySelectorAll('article')).toHaveLength(24);
    expect(screen.getByText('共 30 篇 · 第 1 / 2 页')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一页' })).toBeDisabled();

    const nextBtn = screen.getByRole('button', { name: '下一页' });
    expect(nextBtn).not.toBeDisabled();
    fireEvent.click(nextBtn);

    expect(container.querySelectorAll('article')).toHaveLength(6);
    expect(screen.getByText('共 30 篇 · 第 2 / 2 页')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一页' })).toBeDisabled();
    expect(screen.getByText(thirtyArticles[24].title)).toBeInTheDocument();
  });
});
