import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import AuditReportCard from '../../src/components/AuditReportCard';
import type { AuditRecord } from '@/types';

const record: AuditRecord = {
  id: 'audit-1', inputType: 'text', inputContent: '请登陆。',
  resultJson: { issues: [{ issueId: 'issue-1#1', ruleId: 'typo', dimension: 'text', severity: 'high', location: '登陆', message: '错别字', suggestion: '登录' }], parseStatus: 'ok' },
  usage: null, latencyMs: 1, modelName: 'mock', feedback: {}, sessionId: 'session', inputHash: 'hash', promptHash: 'prompt', createdAt: 1,
};

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('Agent audit feedback persistence', () => {
  it('should debounce rejection reason saves on change instead of waiting for blur', async () => {
    const onFeedback = vi.fn(async () => {});
    render(<AuditReportCard records={[record]} busy={false} onFeedback={onFeedback} />);
    fireEvent.click(screen.getByRole('button', { name: '驳回' }));
    onFeedback.mockClear();

    vi.useFakeTimers();
    fireEvent.change(screen.getByPlaceholderText('驳回理由（可选）'), { target: { value: '语境误判' } });
    expect(onFeedback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(399);
    expect(onFeedback).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(onFeedback).toHaveBeenCalledTimes(1);
    expect(Object.values(onFeedback.mock.calls[0][1])[0]).toEqual({ status: 'rejected', reason: '语境误判', reasonCode: 'other' });
  });
});
