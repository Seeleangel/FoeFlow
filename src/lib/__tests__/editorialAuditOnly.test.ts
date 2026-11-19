import { describe, expect, it, vi } from 'vitest';
import { classifyAuditOnlyIntent, explicitAuditOnlyIntent, prepareAuditOnlySession } from '../editorialAuditOnly';
import { createEditorialSession, EditorialSessionSchema } from '../editorialTypes';

vi.mock('@/lib/ai', () => ({ callAI: vi.fn(async () => ({ content: 'audit_only' })) }));

describe('audit_only intent and session preparation', () => {
  it('gives explicit read-only keywords priority over the model fallback', async () => {
    const { callAI } = await import('@/lib/ai');
    expect(explicitAuditOnlyIntent('只审核，不改动原文')).toBe(true);
    expect(explicitAuditOnlyIntent('请校对并直接改写')).toBe(false);
    expect(await classifyAuditOnlyIntent('只审核，不改动原文', new AbortController().signal)).toBe(true);
    expect(callAI).not.toHaveBeenCalled();
    expect(await classifyAuditOnlyIntent('帮我看看这篇稿子', new AbortController().signal)).toBe(true);
    expect(callAI).toHaveBeenCalledTimes(1);
  });

  it('keeps the user artifact as the locked candidate in the persisted schema', () => {
    const session = createEditorialSession('audit-only');
    prepareAuditOnlySession(session, '# 标题\n原稿正文');
    expect(session.mode).toBe('audit_only');
    expect(session.candidate).toMatchObject({ origin: 'user', title: '标题', bodyMarkdown: '原稿正文' });
    expect(() => EditorialSessionSchema.parse(session)).not.toThrow();
  });
});
