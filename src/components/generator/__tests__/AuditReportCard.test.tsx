import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AuditReportCard from '../../AuditReportCard';
import type { AuditRecord } from '@/types';

const issue = { issueId: 'issue-1#1', ruleId: 'typo', dimension: 'text' as const, severity: 'high' as const, location: '登陆', message: '用词错误', suggestion: '改为登录' };
const record = (id: string, inputHash: string, inputContent: string, issues = [issue]): AuditRecord => ({
  id, inputType: 'text', inputContent, resultJson: { issues, parseStatus: 'ok' }, usage: null, latencyMs: 10, modelName: 'model', feedback: {}, sessionId: 'session', inputHash, promptHash: 'prompt', createdAt: id === 'r1' ? 1 : 2,
});

describe('Agent audit report versions and feedback', () => {
  it('keeps both versions, shows the diff and persists feedback with reason codes', async () => {
    const onFeedback = vi.fn(async () => {});
    render(<AuditReportCard records={[record('r2', 'hash-2', '# 标题\n请登录平台', []), record('r1', 'hash-1', '# 标题\n请登陆平台')]} busy={false} onFeedback={onFeedback} />);
    expect(screen.getByText('第 1 轮 · 1 条问题')).toBeInTheDocument();
    expect(screen.getByText('第 2 轮 · 0 条问题')).toBeInTheDocument();
    expect(screen.getByText('已修复')).toBeInTheDocument();
    expect(screen.getByText(/- 请登陆平台/)).toBeInTheDocument();
    expect(screen.getByText(/\+ 请登录平台/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '采纳' }));
    expect(onFeedback).toHaveBeenCalledWith('r1', { 'issue-1#1': { status: 'accepted' } });
    fireEvent.click(screen.getByRole('button', { name: '驳回' }));
    fireEvent.click(screen.getByRole('combobox', { name: '驳回理由码' }));
    const option = await screen.findByRole('option', { name: '误报' });
    fireEvent.pointerEnter(option, { pointerType: 'touch' });
    fireEvent.click(option);
    await waitFor(() => expect(onFeedback).toHaveBeenLastCalledWith('r1', { 'issue-1#1': { status: 'rejected', reasonCode: 'false_positive' } }));
  });

  it('collapses and disables feedback during automatic repair', () => {
    const { container } = render(<AuditReportCard records={[record('r1', 'hash-1', '原稿')]} busy={true} onFeedback={async () => {}} />);
    expect(container.querySelector('details')).not.toHaveAttribute('open');
    expect(screen.queryByRole('button', { name: '采纳' })).not.toBeInTheDocument();
    expect(screen.getByText(/自动返工中，只读/)).toBeInTheDocument();
  });
});
