import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AuditStation from '../../src/pages/AuditStation';

const storage = vi.hoisted(() => ({
  saveAuditRecord: vi.fn(async () => {}),
  updateAuditFeedback: vi.fn(async () => {}),
  loadAuditDraft: vi.fn(async () => null),
  saveAuditDraft: vi.fn(async () => {}),
}));

vi.mock('@/lib/apiClient', () => ({
  callSchoolLLM: vi.fn(async () => ({
    content: JSON.stringify([{ ruleId: 'typo', dimension: 'text', severity: 'high', excerpt: '登陆', message: '错别字', suggestion: '登录' }]),
    usage: null, latencyMs: 1, modelName: 'mock', responseModelName: 'mock',
  })),
  callSchoolLLMWithImages: vi.fn(),
  buildAuditPrompt: vi.fn(async () => 'prompt'),
}));
vi.mock('@/lib/settingsStorage', () => ({ loadSettings: vi.fn(async () => ({ enabledAuditRules: ['typo'] })) }));
vi.mock('@/lib/auditStorage', () => storage);

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('AuditStation feedback persistence', () => {
  it('should debounce rejection reason saves on change instead of waiting for blur', async () => {
    render(<AuditStation />);
    fireEvent.change(screen.getByPlaceholderText('请粘贴推文文字内容...'), { target: { value: '请登陆。' } });
    fireEvent.click(screen.getByRole('button', { name: '开始审核' }));
    fireEvent.click(await screen.findByRole('button', { name: '驳回' }));
    storage.updateAuditFeedback.mockClear();

    vi.useFakeTimers();
    fireEvent.change(screen.getByPlaceholderText('驳回理由（可选）'), { target: { value: '语境误判' } });
    expect(storage.updateAuditFeedback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(399);
    expect(storage.updateAuditFeedback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(storage.updateAuditFeedback).toHaveBeenCalledTimes(1);
    expect(Object.values(storage.updateAuditFeedback.mock.calls[0][1])[0]).toEqual({ status: 'rejected', reason: '语境误判', reasonCode: 'other' });
  });
});
