import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DraftsTab from '../DraftsTab';
import type { GeneratedDraft } from '@/types';

afterEach(cleanup);

const xiumiDraft: GeneratedDraft = {
  id: 'draft-xiumi-001',
  templateId: 'tpl-1',
  mode: 'generator-draft',
  paramsJson: { title: '华东师大教育学部春季学术沙龙纪实' },
  contentHtml: '<section data-xiumi-preset="editorial"><p>秀米富文本段落内容</p></section>',
  contentText:
    '# 华东师大教育学部春季学术沙龙纪实\n\n## 沙龙亮点\n\n春季学术沙龙在文科大楼顺利举行，师生围绕智能教育展开深入研讨。',
  createdAt: 1750000000000,
};

const plainDraftWithMarkdownTitleOnly: GeneratedDraft = {
  id: 'draft-plain-002',
  templateId: '',
  mode: 'generator-draft',
  paramsJson: {},
  contentHtml: '',
  contentText: '# 芒种时节校园漫步\n\n芒种至，夏意浓，丽娃河畔荷叶田田。',
  createdAt: 1750100000000,
};

describe('DraftsTab helpers & UI', () => {
  const writeTextMock = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    writeTextMock.mockClear();
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });
  });

  it('resolves draft title and strips duplicate leading # Title line in excerpt and word count', () => {
    render(
      <DraftsTab
        drafts={[xiumiDraft, plainDraftWithMarkdownTitleOnly]}
        expandedId={null}
        onToggleExpand={vi.fn()}
        onDelete={vi.fn()}
      />
    );

    expect(
      screen.getByRole('heading', { level: 3, name: '华东师大教育学部春季学术沙龙纪实' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 3, name: '芒种时节校园漫步' })
    ).toBeInTheDocument();

    // Excerpt strips duplicate leading # Title line and markdown ## prefixes
    expect(
      screen.getByText('沙龙亮点 春季学术沙龙在文科大楼顺利举行，师生围绕智能教育展开深入研讨。')
    ).toBeInTheDocument();
    expect(
      screen.getByText('芒种至，夏意浓，丽娃河畔荷叶田田。')
    ).toBeInTheDocument();

    // Word count excludes leading # Title line
    const expectedPlainWords = '芒种至，夏意浓，丽娃河畔荷叶田田。'.length;
    expect(screen.getByText(`${expectedPlainWords} 字`)).toBeInTheDocument();
  });

  it('distinguishes between empty draft box and empty search result', () => {
    const { rerender } = render(
      <DraftsTab
        drafts={[]}
        expandedId={null}
        onToggleExpand={vi.fn()}
        onDelete={vi.fn()}
        searchQuery=""
      />
    );

    expect(screen.getByText('暂无草稿')).toBeInTheDocument();
    expect(
      screen.getByText('在创作 Agent 页面保存的草稿会显示在这里')
    ).toBeInTheDocument();

    rerender(
      <DraftsTab
        drafts={[]}
        expandedId={null}
        onToggleExpand={vi.fn()}
        onDelete={vi.fn()}
        searchQuery="不存在的关键词"
      />
    );

    expect(screen.getByText('未找到匹配的草稿')).toBeInTheDocument();
    expect(screen.getByText('请尝试其他关键词')).toBeInTheDocument();
  });

  it('renders multi-column card grid, format badges, quick copy, and delete confirmation', async () => {
    const onToggleExpand = vi.fn();
    const onDelete = vi.fn();

    const { container } = render(
      <DraftsTab
        drafts={[xiumiDraft, plainDraftWithMarkdownTitleOnly]}
        expandedId={null}
        onToggleExpand={onToggleExpand}
        onDelete={onDelete}
      />
    );

    const grid = container.querySelector('.grid.grid-cols-1.md\\:grid-cols-2.xl\\:grid-cols-3');
    expect(grid).not.toBeNull();
    expect(container.querySelectorAll('article')).toHaveLength(2);

    // Format badges
    expect(screen.getByText('秀米排版')).toBeInTheDocument();
    expect(screen.getByText('纯文本')).toBeInTheDocument();

    // Quick copy button on Xiumi card copies sanitized HTML without opening reader
    fireEvent.click(
      screen.getByRole('button', {
        name: `复制 ${xiumiDraft.paramsJson.title as string} HTML`,
      })
    );
    expect(onToggleExpand).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(writeTextMock).toHaveBeenCalledWith(
        '<section data-xiumi-preset="editorial"><p>秀米富文本段落内容</p></section>'
      )
    );

    // Delete icon button opens confirmation dialog and confirms deletion
    fireEvent.click(
      screen.getByRole('button', {
        name: `删除 ${xiumiDraft.paramsJson.title as string}`,
      })
    );
    expect(screen.getByText('确定要删除此草稿吗？此操作不可恢复。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));
    expect(onDelete).toHaveBeenCalledWith(xiumiDraft.id);
  });

  it('opens DraftReaderDialog on card click, toggles between 富文本预览 and 纯文本, and copies clean text', async () => {
    const onToggleExpand = vi.fn();
    const onDelete = vi.fn();

    const { rerender } = render(
      <DraftsTab
        drafts={[xiumiDraft, plainDraftWithMarkdownTitleOnly]}
        expandedId={null}
        onToggleExpand={onToggleExpand}
        onDelete={onDelete}
      />
    );

    fireEvent.click(screen.getByText('华东师大教育学部春季学术沙龙纪实'));
    expect(onToggleExpand).toHaveBeenCalledWith(xiumiDraft.id);

    rerender(
      <DraftsTab
        drafts={[xiumiDraft, plainDraftWithMarkdownTitleOnly]}
        expandedId={xiumiDraft.id}
        onToggleExpand={onToggleExpand}
        onDelete={onDelete}
      />
    );

    // Defaults to 富文本预览 when HTML exists
    expect(screen.getByTestId('draft-html-preview')).toHaveTextContent('秀米富文本段落内容');

    // Switch to 纯文本 mode inside reader dialog
    fireEvent.click(screen.getByRole('button', { name: '纯文本' }));
    expect(screen.queryByTestId('draft-html-preview')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: '沙龙亮点' })).toBeInTheDocument();
    expect(
      screen.getByText('春季学术沙龙在文科大楼顺利举行，师生围绕智能教育展开深入研讨。')
    ).toBeInTheDocument();

    // Copy plain text from reader footer strips leading # Title
    fireEvent.click(screen.getByRole('button', { name: '复制纯文本' }));
    await waitFor(() =>
      expect(writeTextMock).toHaveBeenCalledWith(
        '## 沙龙亮点\n\n春季学术沙龙在文科大楼顺利举行，师生围绕智能教育展开深入研讨。'
      )
    );
  });
});
