import { taskContractValid } from './editorialContract';
import { deriveGaps } from './editorialGaps';
import { makePublicDocument } from './editorialOutput';
import { validateAcceptance, sourceRequirementSatisfied, sourceWaiver } from './editorialAcceptance';
import type { SourcePort } from './editorialSources';
import type { AuditRecord } from '@/types';
import {
  currentInputKey,
  hashText,
  sameInputKey,
  type AuditToolResult,
  type EditorialSession,
  type EditorialToolEvent,
  type GateReport,
  type RunBudget,
  type ToolAction,
  type ToolResult,
} from './editorialTypes';
import type { ModelCallMetadata } from './editorialTypesV3';

export type EditorialStage = 'preflight' | 'extract' | 'decide' | 'write' | 'audit' | 'review' | 'layout' | 'repair' | 'mapping';
export type EditorialModelResult = string | ({ content: string } & ModelCallMetadata);
export type EditorialModelPort = (request: { stage: EditorialStage; data: Record<string, unknown> }, signal: AbortSignal) => Promise<EditorialModelResult>;
export interface ControllerOptions {
  session: EditorialSession; model: EditorialModelPort; signal: AbortSignal; sources?: SourcePort; budget?: Partial<RunBudget>;
  template?: { name: string; structureJson: Record<string, unknown> }; runId?: string; now?: () => number; isCurrent?: () => boolean; layoutMode?: 'free' | 'template';
  onEvent?: (event: EditorialToolEvent) => void; onCheckpoint?: (session: EditorialSession) => void; onToolResult?: (result: ToolResult) => void; onStep?: (label: string) => void;
  onAuditRecord?: (record: AuditRecord) => Promise<void>;
  /** Authoring stops at the candidate; delivery runs the explicit confirmation pipeline. */
  workflow?: 'authoring' | 'delivery';
  auditSeed?: { contentHash: string; result: AuditToolResult };
  auditWaiver?: { reason: string };
  /** Retry after a structured stop: reuse the persisted contract instead of re-planning it. */
  resumeFromStop?: boolean;
}

export const openGaps = (s: EditorialSession) => deriveGaps(s).filter(g => g.blocking && (g.state === 'open' || g.state === 'asked'));

/** One gate for review shortcuts, submit, resume and final confirmation. */
export function canHandoff(s: EditorialSession): GateReport {
  const gate = validateAcceptance(s, s.layout); const key = currentInputKey(s);
  const require = (id: string, passed: boolean, detail: string) => { gate.checks.push({ criterionId: id, status: passed ? 'pass' : 'unknown', verifier: 'controller', detail }); if (!passed) gate.blockers.push(id); };
  require('review_current', !!s.review && sameInputKey(s.review.inputKey, key) && !s.review.blocking.length && !s.review.issues.some(issue => issue.severity === 'blocking'), '同一输入版本须完成无阻断审稿。');
  require('layout_current', !!s.layout && s.layout.contentHash === key.contentHash && s.layout.htmlHash === hashText(s.layout.html), '同版公开正文须完成排版。');
  for (const gap of openGaps(s)) require(gap.id, false, gap.label + '：' + gap.reason);
  gate.blockers = [...new Set(gate.blockers)]; return gate;
}

export function allowedActions(s: EditorialSession, budget: RunBudget, auditedContentHash?: string, retryFailedAudit = false, authoring = false, explicitAudit = false, auditWaived = false): ToolAction['tool'][] {
  if (s.mode === 'audit_only') return s.candidate && budget.modelCalls > 0 && (auditedContentHash !== s.candidate.contentHash || retryFailedAudit) ? ['audit'] : [];
  const actions: ToolAction['tool'][] = [];
  if (budget.searches > 0) actions.push('search');
  if (s.task.requiredSources.some(source => !sourceRequirementSatisfied(s, source) && !sourceWaiver(s, source.id))) actions.push('read');
  if (openGaps(s).length) actions.push('ask');
  if (budget.writes > 0 && budget.modelCalls > 0 && !auditWaived && taskContractValid(s) && !openGaps(s).length) actions.push('write');
  if (s.candidate && budget.modelCalls > 0 && (!authoring || explicitAudit) && !auditWaived && (auditedContentHash !== s.candidate.contentHash || retryFailedAudit)) actions.push('audit');
  if (!authoring && s.candidate && budget.modelCalls > 0 && (!s.review || !sameInputKey(s.review.inputKey, currentInputKey(s)))) actions.push('review');
  if (!authoring && s.candidate && makePublicDocument(s).document && (!s.layout || s.layout.contentHash !== s.candidate.contentHash)) actions.push('layout');
  if (!canHandoff(s).blockers.length) actions.push('submit'); return actions;
}
