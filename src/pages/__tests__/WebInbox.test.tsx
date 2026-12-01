import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WebInbox from '@/pages/WebInbox';
import { extractMailPlainText, mailRequest, parseMailSender, type MailDetail, type MailInbox } from '@/lib/webMail';
import { saveUserArticle } from '@/lib/libraryStorage';
import { showToast } from '@/components/ui/toaster';

vi.mock('@/lib/webMail', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/webMail')>();
  return {
    ...actual,
    mailRequest: vi.fn(),
    mailAttachment: vi.fn(),
  };
});

vi.mock('@/lib/libraryStorage', () => ({
  saveUserArticle: vi.fn(async () => {}),
}));

vi.mock('@/components/ui/toaster', () => ({
  showToast: vi.fn(),
}));

const sampleInbox: MailInbox = {
  total: 2,
  page: 1,
  pageSize: 30,
  mailboxVersion: 'v1',
  uidValidity: '19',
  syncedAt: '2026-11-10T02:00:00.000Z',
  messages: [
    {
      uid: 31,
      subject: '校园讲座投稿（测试）',
      sender: '张三 <zhangsan@163.com>',
      date: '2026-11-10T02:00:00.000Z',
      isRead: false,
    },
    {
      uid: 30,
      subject: '已归档投稿（测试）',
      sender: '李四 <lisi@163.com>',
      date: '2026-11-09T02:00:00.000Z',
      isRead: true,
    },
  ],
};

const sampleDetail: MailDetail = {
  uid: 31,
  subject: '校园讲座投稿（测试）',
  sender: '张三 <zhangsan@163.com>',
  date: '2026-11-10T02:00:00.000Z',
  isRead: true,
  body: {
    format: 'html',
    truncated: false,
    content: '<p>第一段讲座来稿内容。</p><p>第二段活动总结。</p><script>window.x=1</script>',
  },
  attachments: [{ part: '2', name: '投稿资料.txt', type: 'text/plain', size: 12 }],
};

describe('webMail helpers: parseMailSender & extractMailPlainText', () => {
  it('parses sender display name, angle-bracket email, and CJK/alphanumeric initial', () => {
    expect(parseMailSender('"张三" <zhangsan@163.com>')).toEqual({
      name: '张三',
      email: 'zhangsan@163.com',
      initial: '张',
    });
    expect(parseMailSender('<editor@163.com>')).toEqual({
      name: 'editor@163.com',
      email: 'editor@163.com',
      initial: 'E',
    });
    expect(parseMailSender('first@163.com')).toEqual({
      name: 'first@163.com',
      email: null,
      initial: 'F',
    });
    expect(parseMailSender('---')).toEqual({
      name: '---',
      email: null,
      initial: '信',
    });
  });

  it('extracts plain text from text and HTML mail bodies while stripping scripts', () => {
    expect(extractMailPlainText(undefined)).toBe('');
    expect(
      extractMailPlainText({
        ...sampleDetail,
        body: { format: 'text', content: '  纯文本来稿内容  ', truncated: false },
      }),
    ).toBe('纯文本来稿内容');
    expect(extractMailPlainText(sampleDetail)).toBe('第一段讲座来稿内容。\n\n第二段活动总结。');
  });
});

describe('WebInbox & MailMessageView redesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn(async () => {}),
      },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('renders unconnected 2-column onboarding card with 3-step 163 IMAP guide', async () => {
    vi.mocked(mailRequest).mockResolvedValueOnce({
      username: 'editor_user',
      workspaceId: 'ws-1',
      email: null,
    });

    render(<WebInbox />);

    expect(await screen.findByRole('heading', { name: '尚未连接邮箱' })).toBeInTheDocument();
    expect(screen.getByLabelText('163 邮箱地址')).toBeInTheDocument();
    expect(screen.getByLabelText('IMAP 授权码')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '连接并同步' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '如何获取 163 邮箱 IMAP 授权码' })).toBeInTheDocument();
    expect(screen.getByText(/1\. 登录网页版 163 邮箱/)).toBeInTheDocument();
    expect(screen.getByText(/2\. 找到「IMAP\/SMTP 服务」并开启/)).toBeInTheDocument();
    expect(screen.getByText(/3\. 点击下方「新增授权密码」/)).toBeInTheDocument();
  });

  it('renders connected inbox with filter pills and keyword search, and resets filters on sync', async () => {
    vi.mocked(mailRequest).mockImplementation(async (action: string) => {
      if (action === 'session') {
        return { username: 'editor_user', workspaceId: 'ws-1', email: 'first@163.com' };
      }
      return { email: 'first@163.com', inbox: sampleInbox };
    });

    render(<WebInbox />);

    expect(await screen.findByRole('heading', { name: '全部收件 · 2 封' })).toBeInTheDocument();
    expect(screen.queryByLabelText('IMAP 授权码')).not.toBeInTheDocument();
    expect(screen.getByText('first@163.com')).toBeInTheDocument();

    const unreadPill = screen.getByRole('button', { name: '未读 (1)' });
    const readPill = screen.getByRole('button', { name: '已读 (1)' });
    const allPill = screen.getByRole('button', { name: '全部 (2)' });

    fireEvent.click(unreadPill);
    expect(screen.getByText('校园讲座投稿（测试）')).toBeInTheDocument();
    expect(screen.queryByText('已归档投稿（测试）')).not.toBeInTheDocument();

    fireEvent.click(readPill);
    expect(screen.queryByText('校园讲座投稿（测试）')).not.toBeInTheDocument();
    expect(screen.getByText('已归档投稿（测试）')).toBeInTheDocument();

    fireEvent.click(allPill);
    const searchInput = screen.getByLabelText('搜索本页邮件');
    fireEvent.change(searchInput, { target: { value: '张三' } });
    expect(screen.getByText('校园讲座投稿（测试）')).toBeInTheDocument();
    expect(screen.queryByText('已归档投稿（测试）')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '立即同步' }));
    await waitFor(() => {
      expect(screen.getByText('已归档投稿（测试）')).toBeInTheDocument();
    });
  });

  it('opens a message and supports copying plain text and saving to workbench library', async () => {
    vi.mocked(mailRequest).mockImplementation(async (action: string) => {
      if (action === 'session') {
        return { username: 'editor_user', workspaceId: 'ws-1', email: 'first@163.com' };
      }
      if (action === 'inbox') {
        return { email: 'first@163.com', inbox: sampleInbox };
      }
      return { message: sampleDetail };
    });

    render(<WebInbox />);

    const unreadRowButton = await screen.findByRole('button', { name: /未读 校园讲座投稿（测试）/ });
    fireEvent.click(unreadRowButton);

    expect(await screen.findByText('第一段讲座来稿内容。')).toBeInTheDocument();
    expect(screen.getByText('为保护隐私，正文不加载远程图片。')).toBeInTheDocument();

    const copyBtn = screen.getByRole('button', { name: '复制正文' });
    fireEvent.click(copyBtn);
    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('第一段讲座来稿内容。\n\n第二段活动总结。');
      expect(showToast).toHaveBeenCalledWith('邮件正文已复制到剪贴板', 'success');
    });

    const saveBtn = screen.getByRole('button', { name: '存入工作台素材' });
    fireEvent.click(saveBtn);
    await waitFor(() => {
      expect(saveUserArticle).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '校园讲座投稿（测试）',
          content: '第一段讲座来稿内容。\n\n第二段活动总结。',
          tags: ['邮箱来稿'],
          templateId: null,
        }),
      );
      expect(showToast).toHaveBeenCalledWith('已存入工作台「我的文章」素材库', 'success');
    });
    expect(saveBtn).toBeDisabled();
  });
});
