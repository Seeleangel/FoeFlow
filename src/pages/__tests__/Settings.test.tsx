import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Settings from '../Settings';
import { loadSettings, saveSettings } from '@/lib/settingsStorage';
import { callSchoolLLM } from '@/lib/apiClient';
import { loadUserApiKey, saveUserApiKey } from '@/lib/userApiKey';

vi.mock('@/hooks/useDb', () => ({
  initDb: vi.fn(async () => ({})),
  getDb: vi.fn(async () => ({
    syncStatus: vi.fn(async () => ({ pending: 2, conflicts: 0, lastSyncedAt: null })),
    syncConflicts: vi.fn(async () => []),
  })),
}));

vi.mock('@/lib/webWorkspace', () => ({
  currentWebWorkspace: () => 'ws-settings-test',
}));

vi.mock('@/lib/settingsStorage', () => ({
  loadSettings: vi.fn(async () => ({
    apiUrl: 'https://chat.ecnu.edu.cn/open/api/v1/chat/completions',
    apiKey: '',
    modelName: 'ecnu-max',
    imapEmail: '',
    imapAuthCode: '',
    brandColor: '#8B1A1A',
    enabledAuditRules: [],
  })),
  saveSettings: vi.fn(async () => {}),
}));

vi.mock('@/lib/apiClient', () => ({
  callSchoolLLM: vi.fn(async () => ({
    content: 'OK',
    usage: null,
    latencyMs: 12,
    modelName: 'ecnu-max',
    responseModelName: 'ecnu-max',
  })),
}));

vi.mock('@/components/ui/toaster', () => ({
  showToast: vi.fn(),
}));

describe('Settings page redesign and user API key support', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
  });

  it('renders centered layout, model name and API Key inputs, updated guide and about sections, and omits pricing, mailbox config, and brand color', async () => {
    saveUserApiKey('sk-initial-key');
    const { container } = render(<Settings />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '设置' })).toBeInTheDocument();
    });

    expect(container.firstElementChild?.className).toContain('mx-auto');
    expect(container.firstElementChild?.className).toContain('max-w-4xl');

    const modelInput = screen.getByLabelText('模型名称') as HTMLInputElement;
    const apiKeyInput = screen.getByLabelText('API Key') as HTMLInputElement;
    expect(modelInput.value).toBe('ecnu-max');
    expect(apiKeyInput.value).toBe('sk-initial-key');
    expect(apiKeyInput.type).toBe('password');

    // Removed sections/fields must not exist
    expect(screen.queryByLabelText(/模型单价/)).not.toBeInTheDocument();
    expect(screen.queryByText('163 邮箱配置')).not.toBeInTheDocument();
    expect(screen.queryByText('品牌色')).not.toBeInTheDocument();

    // Sync button preserved
    expect(screen.getByRole('button', { name: '立即同步' })).toBeInTheDocument();

    // Updated 4-card guide & about info
    expect(screen.getByText('创作 Agent')).toBeInTheDocument();
    expect(screen.getByText('工作台')).toBeInTheDocument();
    expect(screen.getByText('邮件箱')).toBeInTheDocument();
    expect(screen.getByText('多端同步与离线保护')).toBeInTheDocument();
    expect(screen.getByText('Violet·致义无反顾的自己')).toBeInTheDocument();
  });

  it('toggles API Key visibility, saves workspace-scoped API Key in localStorage, and passes it to connection test', async () => {
    render(<Settings />);

    const apiKeyInput = (await screen.findByLabelText('API Key')) as HTMLInputElement;
    expect(apiKeyInput.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: '显示 API Key' });
    fireEvent.click(toggleBtn);
    expect(apiKeyInput.type).toBe('text');
    expect(screen.getByRole('button', { name: '隐藏 API Key' })).toBeInTheDocument();

    fireEvent.change(apiKeyInput, { target: { value: '  sk-user-custom-key  ' } });

    fireEvent.click(screen.getByRole('button', { name: '测试模型连接' }));
    await waitFor(() => {
      expect(callSchoolLLM).toHaveBeenCalledWith(
        [{ role: 'user', content: '请只回复 OK' }],
        0,
        16,
        undefined,
        expect.objectContaining({
          apiKey: 'sk-user-custom-key',
          modelName: 'ecnu-max',
        }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: '保存设置' }));
    await waitFor(() => {
      expect(saveSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          modelName: 'ecnu-max',
          apiKey: '',
        }),
      );
    });
    expect(loadUserApiKey('ws-settings-test')).toBe('sk-user-custom-key');
    expect(loadSettings).toHaveBeenCalled();
  });
});
