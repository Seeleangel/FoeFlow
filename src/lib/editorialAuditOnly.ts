import { callAI } from './ai';
import { parseDraftArtifact } from './editorialDocument';
import type { EditorialSession } from './editorialTypes';

export function explicitAuditOnlyIntent(text: string): boolean {
  const audit = /审|校对/;
  const readOnly = /只审|只校对|不改|别改|不要改|不用改|只.{0,4}意见/;
  return (audit.test(text) && readOnly.test(text)) || /只(?:做)?(?:审核|校对)/.test(text);
}

export async function classifyAuditOnlyIntent(text: string, signal: AbortSignal): Promise<boolean> {
  if (explicitAuditOnlyIntent(text)) return true;
  if (!/审|校对|检查|看看/.test(text)) return false;
  const response = await callAI({
    messages: [
      { role: 'system', content: '判断用户是否只想要审核意见且明确不希望改写文章。只输出 audit_only 或 write。' },
      { role: 'user', content: text },
    ],
    temperature: 0,
    maxTokens: 16,
    purpose: 'general',
    signal,
  });
  return response.content.trim().includes('audit_only');
}

export function hasPastedArticleContent(text: string): boolean {
  const lines = text.trim().split('\n');
  const colon = lines[0]?.search(/[:：]/) ?? -1;
  const source = (lines.length > 1 && explicitAuditOnlyIntent(lines[0])
    ? lines.slice(1).join('\n')
    : colon >= 0 && explicitAuditOnlyIntent(lines[0])
      ? lines[0].slice(colon + 1)
      : text).trim();
  if (!source) return false;
  return (source.includes('\n') && source.length >= 40) || /^#\s+\S/.test(source) || source.length >= 80;
}

export function prepareAuditOnlySession(session: EditorialSession, text: string): void {
  if (session.candidate && !hasPastedArticleContent(text)) {
    const keepLayout = session.layout?.contentHash === session.candidate.contentHash;
    session.candidate = { ...session.candidate, origin: 'user' };
    session.mode = 'audit_only';
    session.phase = 'writing';
    session.selectedOutput = 'candidate';
    delete session.review;
    if (!keepLayout) delete session.layout;
    delete session.gate;
    return;
  }
  const lines = text.split('\n');
  const colon = lines[0].search(/[:：]/);
  const source = lines.length > 1 && explicitAuditOnlyIntent(lines[0]) ? lines.slice(1).join('\n') : colon >= 0 && explicitAuditOnlyIntent(lines[0]) ? lines[0].slice(colon + 1) : text;
  const parsed = parseDraftArtifact(source, { id: 'candidate', revision: (session.candidate?.revision ?? 0) + 1, legacyTitle: '用户稿件' });
  if (!parsed.artifact) throw new Error('audit_requires_candidate');
  session.candidate = { ...parsed.artifact, origin: 'user' };
  session.mode = 'audit_only';
  session.phase = 'writing';
  session.selectedOutput = 'candidate';
  delete session.review;
  delete session.layout;
  delete session.gate;
}
