import type { AuditRecord } from '@/types';
import { auditIssueId } from './auditFeedback';
import { getGoldenCandidateIds } from './analyticsRetention';
import { getAllAuditRecords } from './auditStorage';

export interface GoldenArticle {
  id: string;
  title: string;
  text: string;
  expectedIssues: { ruleId: string | null; severity: 'high' | 'medium' | 'low' | 'pass'; excerpt: string; note: string }[];
}

export function buildGoldenArticles(audits: AuditRecord[], candidateIds: string[], warnings: string[] = []): GoldenArticle[] {
  const candidates = audits.filter(audit => candidateIds.includes(audit.id));
  const groups = new Map<string, { audit: AuditRecord; expected: Map<string, GoldenArticle['expectedIssues'][number]> }>();
  for (const audit of candidates) {
    if (audit.inputType !== 'text') throw new Error(`审核 ${audit.id} 不是文本审核，无法加入黄金集`);
    if (!audit.inputHash) throw new Error(`审核 ${audit.id} 缺少 inputHash`);
    const group = groups.get(audit.inputHash) ?? { audit, expected: new Map() };
    const warningCount = warnings.length;
    for (const issue of audit.resultJson.issues) {
      if (audit.feedback[auditIssueId(issue)]?.status !== 'accepted') continue;
      if (!issue.ruleId) {
        warnings.push(`审核 ${audit.id} 有未归属 issue，已跳过；请人工归类`);
        continue;
      }
      const excerpt = issue.location || issue.message;
      if (!excerpt || !audit.inputContent.includes(excerpt)) throw new Error(`审核 ${audit.id} 的 excerpt 未逐字命中原文`);
      const key = `${audit.inputHash}:${issue.ruleId ?? ''}:${excerpt}`;
      if (!group.expected.has(key)) group.expected.set(key, { ruleId: issue.ruleId ?? null, severity: issue.severity, excerpt, note: issue.message });
    }
    if (!group.expected.size && warnings.length > warningCount) {
      warnings.push(`审核 ${audit.id} 没有合法 expectedIssue，不可用于跑批，已跳过该篇`);
      continue;
    }
    groups.set(audit.inputHash, group);
  }
  return [...groups.values()].map(({ audit, expected }) => ({
    id: `online_${audit.id}`,
    title: '线上人工标注',
    text: audit.inputContent,
    expectedIssues: [...expected.values()],
  }));
}

export async function exportGoldenCandidates(): Promise<{ content: string; warnings: string[] }> {
  const [ids, audits] = await Promise.all([getGoldenCandidateIds(), getAllAuditRecords()]);
  const warnings: string[] = [];
  const content = JSON.stringify(buildGoldenArticles(audits, ids, warnings), null, 2) + '\n';
  return { content, warnings };
}

function cell(value: unknown): string {
  return '"' + String(value ?? '').replace(/"/g, '""') + '"';
}

export async function exportRejectedBadCases(): Promise<string> {
  const audits = await getAllAuditRecords();
  const rows = audits.flatMap(audit => audit.resultJson.issues.flatMap(issue => {
    const feedback = audit.feedback[auditIssueId(issue)];
    if (feedback?.status !== 'rejected') return [];
    return [[audit.id, issue.ruleId ?? '', issue.location || issue.message, feedback.reasonCode ?? 'unclassified', audit.promptHash ?? '', audit.modelName ?? '']];
  }));
  return ['auditId,ruleId,excerpt,reasonCode,promptHash,modelName', ...rows.map(row => row.map(cell).join(','))].join('\n') + '\n';
}
