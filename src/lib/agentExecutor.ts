import { buildAuditPrompt } from '@/lib/apiClient';
import { buildFocusedReadExcerpt } from '@/lib/articleSearch';
import { saveAuditRecord } from '@/lib/auditStorage';
import { applyFactPatch } from '@/lib/editorialFacts';
import { applyTaskPatch } from '@/lib/editorialTask';
import { applyRequirementGate } from '@/lib/editorialRequirementsGate';
import { allowedActions, canHandoff } from '@/lib/editorialController';
import { applyToolEvents } from '@/lib/editorialState';
import { buildQuestion, deriveGaps } from '@/lib/editorialGaps';
import { normalizeEditorialNotes, parseDraftArtifact, projectPublicArtifact, publicTextKey } from '@/lib/editorialDocument';
import { makePublicDocument } from '@/lib/editorialOutput';
import { parseJsonObject } from '@/lib/agentValidation';
import { createFreeLayoutStamp } from '@/lib/freeLayout';
import type { XiumiDecorConfig, XiumiHeroMode, XiumiSectionMode } from '@/lib/xiumiHtml';
import { parseAuditResult } from '@/lib/auditParser';
import { DEFAULT_PROMPTS } from '@/lib/promptStorage';
import { AUDIT_RULE_IDS, type AuditRecord } from '@/types';
import { localSourcePort, readSourceDocument, recordSourceConsumption, type SourcePort } from '@/lib/editorialSources';
import { synthesizeResearchFallback } from '@/lib/researchFallback';
import { loadDistilledStylePromptForTopic } from '@/lib/styleDistiller';
import { currentInputKey, DEFAULT_RUN_BUDGET, hashText, ReviewStampSchema, sameEntitySet, sameInputKey, type AuditToolResult, type EditorialSession, type ToolResult } from '@/lib/editorialTypes';
import { activeBatch } from '@/lib/editorialTurnState';
import { loadUserApiKey } from '@/lib/userApiKey';
import type { ModelCallRecord } from '@/lib/editorialTypesV3';
import type { StreamToolCall } from '@/lib/streamChat';

export interface ToolExecutionContext {
  runId: string; workflow: 'authoring' | 'delivery' | 'audit_only'; sources?: SourcePort;
  modelText: (stage: 'audit' | 'review' | 'layout', data: Record<string, unknown>) => Promise<{ content: string; modelCall: ModelCallRecord }>;
  onAuditRecord?: (record: AuditRecord) => Promise<void>;
  auditState?: { contentHash: string; result: AuditToolResult };
  auditWaiver?: { reason: string };
}
export interface ToolExecution { session: EditorialSession; result: ToolResult; payload?: unknown; auditState?: ToolExecutionContext['auditState']; outcome?: 'question' | 'await_choice' | 'ready'; modelCall?: ModelCallRecord }
const result = (tool: ToolResult['tool'], status: ToolResult['status'], code: string, audit?: AuditToolResult): ToolResult => ({ tool, status, code, changedIds: [], events: [], allowedNext: [], diagnostics: [], ...(audit ? { audit } : {}) });
const forbidden = (session: EditorialSession, tool: ToolResult['tool'] | 'update_context', code = 'mode_forbidden'): ToolExecution => ({ session, result: result(tool === 'update_context' ? 'read' : tool, 'rejected', code) });
function extractExistingPreset(html?: string): string | undefined {
  const match = html?.match(/xiumi-preset-(editorial|academic|minimal|youth)/);
  return match?.[1];
}

function stripBlockIndexMarkers(text: string): string {
  return text.replace(/^\s*\[B\d+\]\s*/gm, '');
}

export function computePostWriteLintHints(title: string, bodyMarkdown: string): string[] {
  const hints: string[] = [];
  const combined = `${title}\n${bodyMarkdown}`;
  if (/登陆/.test(combined) && !/台风登陆|登陆作战|抢滩登陆|诺曼底登陆/.test(combined)) {
    hints.push('用词提示：检测到「登陆」，若指账号/平台/网站/系统操作，建议使用「登录」。');
  }
  if (/帐号/.test(combined)) {
    hints.push('用词提示：检测到「帐号」，现代规范汉字建议使用「账号」。');
  }
  if (/截止(?!(?:到|至|日期|时间))/.test(combined)) {
    hints.push('用词提示：检测到「截止…」，若表时间节点（如“截至目前/截至昨日”），建议核对「截至」与「截止」用法。');
  }
  const boldCount = bodyMarkdown.match(/\*\*/g)?.length ?? 0;
  if (boldCount % 2 === 1) {
    hints.push('格式提示：检测到未闭合的 Markdown 加粗标记「**」，请检查配对。');
  }
  if (/<\/?[a-z][^>]*>/i.test(combined)) {
    hints.push('格式提示：检测到原始 HTML 标签，正文请使用纯 Markdown 语法。');
  }
  if (bodyMarkdown.trim().length >= 300 && !/(?:图|文|编辑|审核|撰稿|摄影)\s*[｜|丨:：]/.test(bodyMarkdown)) {
    hints.push('提示：长文可按需在文末补充「图｜… 文｜… 编辑｜… 审核｜…」标准落款');
  }
  return hints;
}

function normalizeReviewStamp(raw: Record<string, unknown>, inputKey: ReturnType<typeof currentInputKey>, session?: EditorialSession) {
  const categories = new Set(['unsupported_claim', 'scope', 'privacy', 'permission', 'workflow_leak', 'constraint', 'style']);
  const publicText = (session?.candidate?.title ?? '') + '\n' + (session?.candidate?.bodyMarkdown ?? '');
  const publicKey = publicTextKey(publicText);
  const safeNoteText = (text: string) => {
    const trimmed = text.trim().slice(0, 2000);
    if (!trimmed) return '';
    return publicKey && publicKey.includes(publicTextKey(trimmed)) ? `审稿建议：${trimmed}` : trimmed;
  };
  let blocking = Array.isArray(raw.blocking)
    ? raw.blocking.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map(x => x.trim().slice(0, 2000)).slice(0, 64)
    : [];
  const rawNotes = normalizeEditorialNotes(raw.notes).map(n => ({ ...n, kind: 'advisory' as const, text: safeNoteText(n.text) })).filter(n => Boolean(n.text));
  const shouldDowngradeBlocking = Boolean(
    raw.criterionChecks !== undefined ||
    raw.humanChecks !== undefined ||
    (session?.task.permittedOmissions.length ?? 0) > 0 ||
    (session?.gapDecisions?.length ?? 0) > 0
  );
  if (shouldDowngradeBlocking && blocking.length) {
    for (const b of blocking) {
      const txt = safeNoteText(b);
      if (txt) rawNotes.push({ id: 'review-note-' + hashText(txt).slice(0, 24), kind: 'advisory', text: txt, relatedIds: [] });
    }
    blocking = [];
  }
  const issues = (Array.isArray(raw.issues) ? raw.issues : []).slice(0, 64).flatMap((item, idx) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
    const issue = item as Record<string, unknown>;
    let detailRaw = '';
    if (typeof issue.detail === 'string' && issue.detail.trim()) {
      detailRaw = issue.detail;
    } else if (typeof issue.message === 'string' && issue.message.trim()) {
      detailRaw = issue.message;
    }
    const detail = detailRaw.trim().slice(0, 2000);
    if (!detail) return [];
    const spanObj = issue.span && typeof issue.span === 'object' ? issue.span as Record<string, unknown> : undefined;
    const span = spanObj && typeof spanObj.blockId === 'string' && typeof spanObj.start === 'number' && Number.isInteger(spanObj.start) && typeof spanObj.end === 'number' && Number.isInteger(spanObj.end) && spanObj.end > spanObj.start
      ? { blockId: spanObj.blockId, start: spanObj.start, end: spanObj.end }
      : undefined;
    return [{
      id: typeof issue.id === 'string' && issue.id.trim() ? issue.id.trim() : `issue-${idx}`,
      category: categories.has(String(issue.category)) ? String(issue.category) : 'constraint',
      severity: 'advisory' as const,
      relatedIds: Array.isArray(issue.relatedIds) ? issue.relatedIds.filter((v): v is string => typeof v === 'string') : [],
      detail,
      ...(span ? { span } : {}),
    }];
  });
  const criterionChecks = Array.isArray(raw.criterionChecks)
    ? raw.criterionChecks.filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object' && !Array.isArray(c) && typeof (c as Record<string, unknown>).criterionId === 'string' && ['pass', 'fail', 'unknown'].includes(String((c as Record<string, unknown>).status)) && typeof (c as Record<string, unknown>).verifier === 'string' && typeof (c as Record<string, unknown>).detail === 'string')
    : undefined;
  try {
    return ReviewStampSchema.parse({ inputKey, blocking, notes: rawNotes, issues, ...(criterionChecks ? { criterionChecks } : {}) });
  } catch {
    return ReviewStampSchema.parse({ inputKey, blocking: [], notes: [], issues: [] });
  }
}
function syncGateAndGaps(session: EditorialSession, runId: string): EditorialSession {
  const gated = applyRequirementGate(session);
  if (gated !== session) session = gated;
  const gaps = deriveGaps(session);
  if (!sameEntitySet(session.gaps, gaps)) {
    session = applyToolEvents(session, [{ type: 'gaps_updated', gaps, sessionId: session.sessionId, runId, expectedRevision: session.revision }]);
  }
  return session;
}

function latestEditorRecord(session: EditorialSession) {
  for (let i = session.evidence.length - 1; i >= 0; i--) {
    const record = session.evidence[i];
    if (record?.kind === 'editor_message') return record;
  }
  return undefined;
}

const HERO_MODE_SET = new Set<string>(['none', 'single', 'duo', 'trio']);
const SECTION_MODE_SET = new Set<string>(['none', 'watermark_only', 'badge_left', 'badge_split']);

function extractLayoutDecorArg(args: Record<string, unknown>): XiumiDecorConfig | undefined {
  const nested = args.decor && typeof args.decor === 'object' && !Array.isArray(args.decor)
    ? args.decor as Record<string, unknown>
    : {};
  const merged = { ...nested, ...args };
  const decor: XiumiDecorConfig = {};
  if (typeof merged.heroMode === 'string' && HERO_MODE_SET.has(merged.heroMode)) {
    decor.heroMode = merged.heroMode as XiumiHeroMode;
  }
  if (typeof merged.sectionMode === 'string' && SECTION_MODE_SET.has(merged.sectionMode)) {
    decor.sectionMode = merged.sectionMode as XiumiSectionMode;
  }
  if (Array.isArray(merged.stickers) && merged.stickers.length > 0) {
    decor.stickers = merged.stickers.map(String).map(s => s.trim()).filter(Boolean);
  }
  if (typeof merged.quoteDecor === 'boolean') {
    decor.quoteDecor = merged.quoteDecor;
  }
  return Object.keys(decor).length > 0 ? decor : undefined;
}

const LAYOUT_DIRECTIVE_RE = /排版|版式|秀米|富文本|美化样式|风格.*排|排.*版|配图|插图|加.*图|放.*图|留白|边距|间距|行距|字距|字号|字体|居中|左对齐|右对齐|两端对齐|对齐|卡片|框住|边框|底色|背景|配色|色板|雅红|学院蓝|节气绿|活力橙|分割线|分隔线|圆角|贴纸|挂件|徽章|刊头|装饰|部件|小标题.*(?:改|调|设|放|居|色|框)|(?:署名|落款).*(?:对齐|居|右|左)/;

export function explicitLayoutRequest(session: EditorialSession): boolean {
  const text = latestEditorRecord(session)?.text ?? '';
  return LAYOUT_DIRECTIVE_RE.test(text);
}

export function collectLayoutInstructions(session: EditorialSession, style?: string): string {
  const editorMessages = session.evidence
    .filter(record => record.kind === 'editor_message' && record.text.trim().length > 0)
    .map(record => record.text.trim());
  const latest = editorMessages[editorMessages.length - 1] ?? '';
  const layoutMatched = editorMessages.filter(text => LAYOUT_DIRECTIVE_RE.test(text)).slice(-3);
  const parts = [...layoutMatched];
  if (latest && !parts.includes(latest)) parts.push(latest);
  const cleanStyle = style?.trim();
  if (cleanStyle) parts.push(`风格与版式要求：${cleanStyle}`);
  return parts.join('\n');
}

export function explicitAuditRequest(session: EditorialSession): boolean {
  const text = latestEditorRecord(session)?.text ?? '';
  return /审|校对|错别字|敏感词|合规|检查.*(?:稿|文|错)/.test(text);
}

export function registeredToolNames(
  session: EditorialSession,
  workflow: ToolExecutionContext['workflow'],
  auditState?: ToolExecutionContext['auditState'],
  forModel = false,
  runExecutedTools?: ReadonlySet<string>,
): string[] {
  if (session.mode === 'audit_only' || workflow === 'audit_only') return ['audit', 'read', 'ask'];
  const alreadyAuditedCurrent = Boolean(
    session.candidate &&
    auditState?.contentHash === session.candidate.contentHash &&
    auditState.result.parseStatus !== 'failed'
  );
  if (workflow === 'authoring') {
    const writeBlockedByGaps = forModel && session.task.requirements.length > 0 && !allowedActions(session, DEFAULT_RUN_BUDGET, undefined, false, true).includes('write');
    if (writeBlockedByGaps) {
      return ['ask', 'update_context'];
    }
    const hasSearchedThisRun = Boolean(forModel && runExecutedTools?.has('search'));
    const hasWebSearchedThisRun = Boolean(forModel && runExecutedTools?.has('web_search'));
    const hasWroteThisRun = Boolean(forModel && runExecutedTools?.has('write'));
    const hasLaidOutThisRun = Boolean(forModel && runExecutedTools?.has('layout'));
    const tools = [
      'update_context',
      ...(!hasSearchedThisRun ? ['search'] : []),
      ...(!hasWebSearchedThisRun ? ['web_search'] : []),
      'read',
      ...(!hasWroteThisRun ? ['write'] : []),
    ];
    if (session.candidate && explicitAuditRequest(session) && !alreadyAuditedCurrent) tools.push('audit');
    if (explicitLayoutRequest(session) && !hasLaidOutThisRun) tools.push('layout');
    const hasOpenAskable = deriveGaps(session).some(gap => gap.blocking && gap.state === 'open' && gap.askable !== false);
    if (hasOpenAskable || (!session.task.requirements.length && !session.candidate)) {
      tools.push('ask');
    }
    return tools;
  }
  if (forModel || auditState) {
    const hasHighRisk = Boolean(auditState?.result.issues.some(i => i.severity === 'high'));
    const hasBlockingReview = Boolean(session.review?.blocking.length || session.review?.issues.some(i => i.severity === 'blocking'));
    const reviewedCurrent = Boolean(session.review && sameInputKey(session.review.inputKey, currentInputKey(session)) && !hasBlockingReview);
    const laidOutCurrent = Boolean(session.layout && session.layout.contentHash === session.candidate?.contentHash && !session.layout.fallbackReason);
    const deliveryTools: string[] = [];
    if (!alreadyAuditedCurrent) deliveryTools.push('audit');
    if (!reviewedCurrent) deliveryTools.push('review');
    if (!laidOutCurrent) deliveryTools.push('layout');
    if (!auditState || hasHighRisk || hasBlockingReview) deliveryTools.push('write');
    deliveryTools.push('read', 'ask');
    if (!forModel || (alreadyAuditedCurrent && reviewedCurrent && laidOutCurrent && canHandoff(session).blockers.length === 0)) {
      deliveryTools.push('submit');
    }
    return deliveryTools;
  }
  return ['audit', 'review', 'layout', 'write', 'read', 'ask', 'submit'];
}

export async function executeAgentTool(session: EditorialSession, call: StreamToolCall, context: ToolExecutionContext): Promise<ToolExecution> {
  const tool = call.name as ToolResult['tool'] | 'update_context';
  if (session.mode === 'audit_only' || context.workflow === 'audit_only') {
    if (!['audit', 'read', 'ask'].includes(tool)) return forbidden(session, tool);
  } else if (!registeredToolNames(session, context.workflow).includes(tool)) return forbidden(session, tool, 'unknown_tool');
  const args = call.parsedArguments && typeof call.parsedArguments === 'object' && !Array.isArray(call.parsedArguments) ? call.parsedArguments as Record<string, unknown> : {};
  if (tool === 'search') {
    const queryText = String(args.query ?? session.task.objective);
    const sources = await (context.sources ?? localSourcePort).search(queryText, new AbortController().signal);
    const styleGuide = await loadDistilledStylePromptForTopic(`${queryText} ${session.task.objective || ''}`.trim());
    const existingDiag = session.agentDiagnostics ?? [];
    if (!existingDiag.some(d => d.code === 'library_searched')) {
      session = {
        ...session,
        agentDiagnostics: [...existingDiag, { owner: 'search:library', code: 'library_searched', message: queryText, refs: [] }],
        revision: session.revision + 1,
      };
    }
    return {
      session,
      result: result('search', sources.length ? 'progress' : 'no_progress', sources.length ? 'search_completed' : 'search_empty'),
      payload: { sources, styleGuide },
    };
  }
  if (tool === 'web_search') {
    const query = String(args.query || session.task.objective || '').trim() || '校园推文';
    const focus = typeof args.focus === 'string' ? args.focus.trim() : '';
    let findings: { title: string; snippet: string; source: string; url?: string }[] = [];
    try {
      const base = import.meta.env?.BASE_URL ?? '/foeflow/';
      const endpoint = `${base}research/search?q=${encodeURIComponent(query)}${focus ? '&focus=' + encodeURIComponent(focus) : ''}`;
      if (typeof fetch === 'function') {
        const userApiKey = loadUserApiKey();
        const res = await fetch(endpoint, userApiKey ? { headers: { 'X-FoeFlow-Api-Key': userApiKey } } : undefined);
        if (res.ok) {
          const data = await res.json() as { results?: typeof findings };
          if (Array.isArray(data.results)) findings = data.results;
        }
      }
    } catch { /* fall back to local synthesizer */ }
    if (!findings.length) {
      findings = synthesizeResearchFallback(query, focus);
    }
    const seenTitles = new Set<string>();
    findings = findings.filter(f => {
      const key = f.title.trim();
      if (!key || seenTitles.has(key)) return false;
      seenTitles.add(key);
      return true;
    });
    const evidenceId = 'research-' + hashText(query + ':' + focus).slice(0, 20);
    const evidenceText = findings.map(f => `【${f.title}】${f.snippet}`).join('\n');
    const summaryValue = findings.map(f => `${f.title}：${f.snippet}`).join('；').slice(0, 600);
    const existingCandidate = session.candidate;
    const record = {
      id: evidenceId,
      revision: 1,
      text: evidenceText,
      contentHash: hashText(evidenceText),
      kind: 'import' as const,
      provenance: { documentId: 'web:' + query, documentTitle: '搜索调研：' + query, complete: true },
      context: { scenario: 'real' as const },
    };
    const receipt = {
      id: 'receipt-' + evidenceId,
      documentId: 'web:' + query,
      contentHash: hashText(evidenceText),
      range: [0, evidenceText.length] as [number, number],
      evidenceIds: [evidenceId],
      consumedByStage: 'brief' as const,
      contextHash: hashText(summaryValue),
    };
    const ref = { evidenceId, revision: 1, start: 0, end: evidenceText.length, quote: evidenceText };
    const nextEvidence = session.evidence.some(e => e.id === evidenceId)
      ? session.evidence
      : [...session.evidence, record];
    const nextReceipts = session.readReceipts.some(r => r.id === receipt.id)
      ? session.readReceipts
      : [...session.readReceipts, receipt];
    const editorRefSource = latestEditorRecord(session);
    const omissionRef = editorRefSource
      ? { evidenceId: editorRefSource.id, revision: editorRefSource.revision, start: 0, end: editorRefSource.text.length, quote: editorRefSource.text }
      : ref;
    const omittedIds = new Set(session.task.permittedOmissions.map(o => o.requirementId));
    const newOmissions = session.task.requirements
      .filter(req => (req.id === 'intake:facts' || req.resolution === 'supply_fact') && !omittedIds.has(req.id))
      .map(req => ({ requirementId: req.id, refs: [omissionRef] }));
    const nextTask = newOmissions.length
      ? { ...session.task, permittedOmissions: [...session.task.permittedOmissions, ...newOmissions], revision: session.task.revision + 1 }
      : session.task;
    session = {
      ...session,
      evidence: nextEvidence,
      readReceipts: nextReceipts,
      task: nextTask,
      evidenceRevision: session.evidenceRevision + 1,
      revision: session.revision + 1,
      ...(existingCandidate ? { candidate: existingCandidate } : {}),
    };
    return { session, result: result('web_search', 'progress', 'research_completed'), payload: { query, focus, findings } };
  }
  if (tool === 'read') {
    if (!session.activeRunId && context.runId) {
      session = { ...session, activeRunId: context.runId };
    }
    const loaded = await readSourceDocument(session, String(args.documentId ?? ''), new AbortController().signal, context.sources ?? localSourcePort);
    if (loaded.events.length) session = applyToolEvents(session, loaded.events);
    if (loaded.loadedSources?.length) {
      const consumed = recordSourceConsumption(session, loaded.loadedSources, 'brief', JSON.stringify(loaded.loadedSources.map(item => session.evidence.find(e => e.id === item.evidenceId)?.text ?? '')));
      if (consumed.events.length) session = applyToolEvents(session, consumed.events);
      loaded.events = [...loaded.events, ...consumed.events];
    }
    const focusQuery = typeof args.query === 'string' && args.query.trim()
      ? args.query.trim()
      : (session.task.objective || '');
    const enrichedPayload = (loaded.loadedSources ?? []).map(item => {
      const ev = session.evidence.find(e => e.id === item.evidenceId);
      if (!ev) return item;
      const focused = buildFocusedReadExcerpt(ev.text, focusQuery, 1000);
      return {
        ...item,
        title: ev.provenance.documentTitle ?? item.documentId,
        totalChars: focused.totalChars,
        truncated: focused.truncated,
        excerpt: focused.excerpt,
      };
    });
    return { session, result: loaded, payload: enrichedPayload };
  }
  if (tool === 'update_context') {
    try {
      if (args.factPatch && typeof args.factPatch === 'object') session = applyFactPatch(session, args.factPatch);
      if (args.taskPatch && typeof args.taskPatch === 'object') session = applyTaskPatch(session, args.taskPatch);
    } catch { /* ignore malformed patch from model */ }
    session = syncGateAndGaps(session, context.runId);
    return { session, result: result('read', 'progress', 'context_updated') };
  }
  if (tool === 'ask') {
    if (context.workflow === 'authoring' && !session.candidate && session.mode !== 'audit_only') {
      session = syncGateAndGaps(session, context.runId);
    }
    const openAskableGapIds = deriveGaps(session)
      .filter(gap => gap.blocking && gap.state === 'open' && gap.askable !== false)
      .map(gap => gap.id);
    if (!openAskableGapIds.length) {
      return { session, result: result('ask', 'no_progress', 'no_open_gaps') };
    }
    const openAskableSet = new Set(openAskableGapIds);
    const requestedIds = Array.isArray(args.gapIds)
      ? args.gapIds.map(String).filter(id => openAskableSet.has(id))
      : [];
    let question;
    try {
      question = buildQuestion(session, requestedIds.length ? requestedIds : openAskableGapIds);
    } catch {
      return { session, result: result('ask', 'no_progress', 'ask_unavailable') };
    }
    session = applyToolEvents(session, [{ type: 'question_recorded', question, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('ask', 'progress', 'waiting_editor'), payload: question, outcome: 'question' };
  }
  if (tool === 'write') {
    if (context.auditWaiver) return forbidden(session, tool, 'audit_waiver_locked');
    session = syncGateAndGaps(session, context.runId);
    if (!allowedActions(session, DEFAULT_RUN_BUDGET, undefined, false, true).includes('write')) {
      const askableIds = deriveGaps(session)
        .filter(g => g.blocking && g.state === 'open' && (g.askable ?? (g.gapClass ? g.gapClass === 'fact' || g.gapClass === 'authorization' : g.kind !== 'plan_ambiguity')))
        .map(g => g.id);
      if (!activeBatch(session) && askableIds.length) {
        const question = buildQuestion(session, askableIds);
        session = applyToolEvents(session, [{ type: 'question_recorded', question, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
      }
      return { session, result: result('write', 'rejected', 'blocking_gaps'), outcome: 'question' };
    }
    const rawTitleArg = typeof args.title === 'string' ? args.title.replace(/[\r\n]+/g, ' ').trim().slice(0, 150) : '';
    const rawTitle = rawTitleArg || session.candidate?.title || '';
    let rawBody = typeof args.bodyMarkdown === 'string' ? args.bodyMarkdown : '';
    if (Array.isArray(args.edits) && args.edits.length > 0 && session.candidate) {
      const DELETED_SENTINEL = '\u0000DELETED_BLOCK\u0000';
      const blockLines = session.candidate.blocks?.length
        ? session.candidate.blocks.map(b => b.text)
        : session.candidate.bodyMarkdown.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      let patchedBody = blockLines.join('\n\n');
      let failedOldText: string | null = null;
      for (const rawEdit of args.edits) {
        const editObj = rawEdit && typeof rawEdit === 'object' ? rawEdit as Record<string, unknown> : {};
        if (typeof editObj.newText !== 'string') {
          failedOldText = typeof editObj.oldText === 'string' ? editObj.oldText : String(editObj.blockIndex ?? '');
          break;
        }
        const cleanNewText = stripBlockIndexMarkers(editObj.newText);
        if (typeof editObj.blockIndex === 'number' && Number.isInteger(editObj.blockIndex) && editObj.blockIndex >= 1) {
          if (editObj.blockIndex <= blockLines.length) {
            blockLines[editObj.blockIndex - 1] = cleanNewText === '' ? DELETED_SENTINEL : cleanNewText;
            patchedBody = blockLines.filter(p => Boolean(p) && p !== DELETED_SENTINEL).join('\n\n');
            continue;
          }
        }
        const oldText = typeof editObj.oldText === 'string' ? stripBlockIndexMarkers(editObj.oldText) : '';
        if (!oldText.trim()) {
          failedOldText = typeof editObj.blockIndex === 'number' ? `[B${editObj.blockIndex}]` : oldText;
          break;
        }
        if (patchedBody.includes(oldText)) {
          patchedBody = patchedBody.replace(oldText, () => cleanNewText);
          continue;
        }
        const trimmedOld = oldText.trim();
        if (trimmedOld && patchedBody.includes(trimmedOld)) {
          patchedBody = patchedBody.replace(trimmedOld, () => cleanNewText);
          continue;
        }
        const normalizedBody = patchedBody.replace(/\r\n/g, '\n');
        const normalizedOld = trimmedOld.replace(/\r\n/g, '\n');
        if (normalizedOld && normalizedBody.includes(normalizedOld)) {
          patchedBody = normalizedBody.replace(normalizedOld, () => cleanNewText);
          continue;
        }
        failedOldText = oldText;
        break;
      }
      if (failedOldText !== null) {
        if (!rawBody.trim()) {
          return {
            session,
            result: {
              ...result('write', 'failed', 'edit_target_not_found'),
              diagnostics: [{ code: 'edit_target_not_found', message: '未能在当前正文中匹配到 oldText：' + failedOldText.slice(0, 60), refs: [] }],
            },
          };
        }
      } else {
        patchedBody = patchedBody
          .split(/\n\n+/)
          .filter(p => p && p !== DELETED_SENTINEL)
          .join('\n\n');
        rawBody = patchedBody.replace(/\n{3,}/g, '\n\n').trim();
      }
    }
    rawBody = stripBlockIndexMarkers(rawBody)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/^\s*```(?:markdown|md|text)?\s*\r?\n?/gm, '')
      .replace(/^\s*```\s*$/gm, '')
      .replace(/^\s*:::+.*$/gm, '')
      .replace(/<\/?[a-z][^>]*>/gi, '');
    const lines = rawBody.split(/\r?\n/);
    const firstNonEmptyIdx = lines.findIndex(l => l.trim().length > 0);
    if (firstNonEmptyIdx >= 0 && /^#\s+/.test(lines[firstNonEmptyIdx].trim())) {
      const h1Text = lines[firstNonEmptyIdx].trim().replace(/^#\s+/, '').trim();
      if (h1Text === rawTitle || rawTitle.includes(h1Text) || h1Text.includes(rawTitle)) {
        lines.splice(firstNonEmptyIdx, 1);
      }
    }
    rawBody = lines.map(line => line.replace(/^(\s*)#\s+/, '$1## ')).join('\n').trim();
    const sanitizedArgs: Record<string, unknown> = {
      title: rawTitle,
      bodyMarkdown: rawBody,
      ...(args.editorialNotes !== undefined ? { editorialNotes: args.editorialNotes } : {}),
      ...(args.assets !== undefined ? { assets: args.assets } : {}),
      ...(args.claimLinks !== undefined ? { claimLinks: args.claimLinks } : {}),
    };
    const previousLayout = session.layout;
    const artifact = parseDraftArtifact(JSON.stringify(sanitizedArgs), { id: 'candidate', revision: (session.candidate?.revision ?? 0) + 1, claims: session.claims }).artifact;
    if (!artifact) return forbidden(session, tool, 'invalid_artifact');
    session = applyToolEvents(session, [{ type: 'candidate_updated', artifact, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    if (previousLayout?.html) {
      const doc = makePublicDocument(session).document ?? (session.candidate ? projectPublicArtifact(session.candidate) : undefined);
      if (doc) {
        try {
          const prevPreset = extractExistingPreset(previousLayout.html) ?? 'editorial';
          const prevHasImages = previousLayout.html.includes('data-xiumi-figure');
          const preserved = createFreeLayoutStamp(previousLayout.html, doc, {
            preset: prevPreset,
            includeImages: prevHasImages ? 'keep' : false,
            instruction: collectLayoutInstructions(session),
            previousHtml: previousLayout.html,
          }).layout;
          session = applyToolEvents(session, [{
            type: 'layout_recorded',
            layout: preserved,
            sessionId: session.sessionId,
            runId: context.runId,
            expectedRevision: session.revision,
          }]);
        } catch { /* ignore layout re-projection error */ }
      }
    }
    const lintHints = computePostWriteLintHints(rawTitle, rawBody);
    return {
      session,
      result: result('write', 'progress', 'candidate_updated'),
      ...(lintHints.length ? { payload: { lintHints } } : {}),
    };
  }
  if (tool === 'audit') {
    if (!session.candidate) return forbidden(session, tool, 'audit_requires_candidate');
    if (context.auditState?.contentHash === session.candidate.contentHash) return { session, result: result('audit', 'no_progress', 'audit_reused', context.auditState.result), auditState: context.auditState };
    const prompt = await buildAuditPrompt(session.candidate.title + '\n' + session.candidate.bodyMarkdown, [...AUDIT_RULE_IDS], DEFAULT_PROMPTS.auditPrompt);
    const response = await context.modelText('audit', { prompt });
    const parsed = parseAuditResult(response.content);
    const audit: AuditToolResult = {
      parseStatus: parsed.parseStatus ?? 'ok', issues: parsed.issues.map(issue => ({ ruleId: issue.ruleId ?? null, severity: issue.severity, excerpt: (issue.location || issue.message).slice(0, 2000), message: issue.message.slice(0, 2000), suggestion: issue.suggestion.slice(0, 2000) })),
      filteredOutCount: parsed.filteredOutCount ?? 0, usage: response.modelCall.usage ?? null, latencyMs: response.modelCall.latencyMs ?? null,
      modelName: response.modelCall.modelName ?? null, responseModelName: response.modelCall.responseModelName ?? null,
    };
    await (context.onAuditRecord ?? saveAuditRecord)({
      id: `audit-${context.runId}-${hashText(session.candidate.contentHash).slice(0, 12)}`, inputType: 'text', inputContent: session.candidate.title + '\n' + session.candidate.bodyMarkdown,
      resultJson: parsed, usage: audit.usage, latencyMs: audit.latencyMs, modelName: audit.modelName, feedback: {}, sessionId: session.sessionId,
      inputHash: session.candidate.contentHash, promptHash: hashText(prompt), createdAt: Date.now(),
    });
    const auditState = { contentHash: session.candidate.contentHash, result: audit };
    const high = audit.parseStatus !== 'failed' && audit.issues.some(issue => issue.severity === 'high');
    return { session, result: result('audit', audit.parseStatus === 'failed' ? 'failed' : 'progress', audit.parseStatus === 'failed' ? 'audit_parse_failed' : 'audit_recorded', audit), auditState, outcome: high ? 'await_choice' : undefined, modelCall: response.modelCall };
  }
  if (tool === 'review' || (tool === 'layout' && context.workflow !== 'authoring')) {
    if (!session.candidate) return forbidden(session, tool, 'candidate_required');
    if (context.auditWaiver) {
      session = applyToolEvents(session, [{ type: 'agent_diagnostic_recorded', diagnostic: { owner: 'delivery:audit_waiver', code: 'audit_high_waived', message: context.auditWaiver.reason, refs: [] }, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    } else if (!context.auditState || context.auditState.contentHash !== session.candidate.contentHash) return forbidden(session, tool, 'audit_required');
    else if (context.auditState.result.parseStatus === 'failed') return forbidden(session, tool, 'audit_parse_failed');
    else if (context.auditState.result.issues.some(issue => issue.severity === 'high')) return forbidden(session, tool, 'audit_unresolved');
  }
  if (tool === 'review') {
    if (!session.candidate) return forbidden(session, tool, 'candidate_required');
    const reviewInput = {
      artifact: {
        title: session.candidate.title,
        bodyMarkdown: session.candidate.bodyMarkdown,
      },
      task: {
        objective: session.task.objective,
        intents: session.task.intents,
        requirements: session.task.requirements.map(r => ({ id: r.id, label: r.label, necessity: r.necessity })),
        criteria: session.task.criteria.map(c => ({ id: c.id, severity: c.severity, verification: c.verification, rule: c.rule })),
      },
      claims: session.claims.filter(c => c.epistemic === 'supported' && c.visibility === 'public').map(c => ({ id: c.id, value: c.value })),
    };
    const response = await context.modelText('review', reviewInput);
    let parsedReview: Record<string, unknown>;
    try {
      parsedReview = parseJsonObject(response.content);
    } catch {
      return forbidden(session, tool, 'review_parse_failed');
    }
    const stamp = normalizeReviewStamp(parsedReview, currentInputKey(session), session);
    session = applyToolEvents(session, [{ type: 'review_recorded', review: stamp, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('review', 'progress', 'review_recorded'), modelCall: response.modelCall };
  }
  if (tool === 'layout') {
    if (!session.candidate) return forbidden(session, tool, 'candidate_required');
    const document = makePublicDocument(session).document ?? (session.candidate ? projectPublicArtifact(session.candidate) : undefined);
    if (!document) return forbidden(session, tool, 'invalid_artifact');
    const latestText = latestEditorRecord(session)?.text ?? '';
    const style = typeof args.style === 'string' && args.style.trim() ? args.style.trim() : undefined;
    const combinedInstruction = collectLayoutInstructions(session, style);
    const previousHtml = session.layout?.html;
    const preset = style || extractExistingPreset(previousHtml) || combinedInstruction || latestText || 'editorial';
    const wantsRemoveImages = /不要.*图|去.*图|删.*图|移除.*图/.test(latestText);
    const wantsAddImages = !wantsRemoveImages && (
      args.includeImages === true ||
      /配图|插图|图片|图文|加.*图|放.*图/.test(combinedInstruction)
    );
    let includeImages: boolean | 'keep' | 'remove' = false;
    if (wantsRemoveImages) {
      includeImages = 'remove';
    } else if (wantsAddImages) {
      includeImages = true;
    } else if (previousHtml?.includes('data-xiumi-figure')) {
      includeImages = 'keep';
    }
    const imageCaptions = Array.isArray(args.imageCaptions)
      ? args.imageCaptions.map(String).map(s => s.trim()).filter(Boolean)
      : undefined;
    const decor = extractLayoutDecorArg(args);
    const layoutOptions = { preset, includeImages, imageCaptions, instruction: combinedInstruction, previousHtml, ...(decor ? { decor } : {}) };
    let modelCall: ModelCallRecord | undefined;
    let stamp;
    try {
      const response = await context.modelText('layout', {
        document,
        instruction: combinedInstruction,
      });
      modelCall = response.modelCall;
      try {
        if (!response.content.includes('<')) throw new Error('invalid_layout');
        stamp = createFreeLayoutStamp(response.content, document, layoutOptions).layout;
      } catch {
        const fallback = createFreeLayoutStamp('<article></article>', document, { ...layoutOptions, forcePreset: true }).layout;
        stamp = { ...fallback, fallbackReason: 'invalid_layout' as const };
      }
    } catch {
      const fallback = createFreeLayoutStamp('<article></article>', document, { ...layoutOptions, forcePreset: true }).layout;
      stamp = { ...fallback, fallbackReason: 'layout_model_failed' as const };
    }
    session = applyToolEvents(session, [{ type: 'layout_recorded', layout: stamp, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    if (stamp.html.includes('data-xiumi-figure') && typeof DOMParser !== 'undefined') {
      try {
        const parsedDoc = new DOMParser().parseFromString(stamp.html, 'text/html');
        const figs = [...parsedDoc.querySelectorAll('figure[data-xiumi-figure="true"]')];
        if (figs.length) {
          const existing = [...(session.sessionImages ?? [])];
          let added = false;
          for (const fig of figs) {
            const img = fig.querySelector('img');
            const src = img?.getAttribute('src') ?? '';
            const caption = (fig.querySelector('figcaption')?.textContent ?? img?.getAttribute('alt') ?? '').replace(/^▲\s*/, '').trim();
            if (!src) continue;
            if (!existing.some(item => item.src === src || (caption && item.caption === caption))) {
              existing.push({
                id: fig.getAttribute('data-image-id') || 'img-' + hashText(src + ':' + caption).slice(0, 16),
                src,
                caption: caption || document.title,
                kind: 'generated',
                createdAt: Date.now(),
              });
              added = true;
            }
          }
          if (added) session = { ...session, sessionImages: existing, revision: session.revision + 1 };
        }
      } catch { /* ignore DOM parse fallback */ }
    }
    return { session, result: result('layout', 'progress', 'layout_recorded'), ...(modelCall ? { modelCall } : {}) };
  }
  if (tool === 'submit') {
    const gate = canHandoff(session);
    if (gate.blockers.length) return forbidden(session, tool, 'delivery_gate_blocked');
    session = applyToolEvents(session, [{ type: 'gate_recorded', gate, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }, { type: 'handoff_ready', sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    return { session, result: result('submit', 'progress', 'handoff_ready'), outcome: 'ready' };
  }
  return forbidden(session, tool);
}

export function toolDefinitions(names: string[]) {
  const parameters = (properties: Record<string, unknown>, required: string[] = []) => ({
    type: 'object',
    properties,
    required,
    additionalProperties: Object.keys(properties).length === 0,
  });
  const definitions: Record<string, { name: string; description: string; parameters: Record<string, unknown> }> = {
    update_context: { name: 'update_context', description: '将对话中确认的事实或任务目标结构化写入会话上下文', parameters: parameters({ factPatch: { type: 'object' }, taskPatch: { type: 'object' } }) },
    search: { name: 'search', description: '检索工作台「未来教育引领者」31+ 篇精选范文库与素材，并自动萃取匹配当前主题的 6 维学部文风指南（标题格局、开篇语感、四字对仗小标题、叙事句式、落款规范与高频语汇）', parameters: parameters({ query: { type: 'string' } }, ['query']) },
    web_search: { name: 'web_search', description: '检索节气民俗、历史文化、学术趋势或专题背景知识，并将调研结论注入创作上下文', parameters: parameters({ query: { type: 'string' }, focus: { type: 'string' } }, ['query']) },
    read: { name: 'read', description: '按 documentId 读取工作台指定文档（支持可选 query 提取相关重点段落与结构摘录）并生成可溯源读取凭证', parameters: parameters({ documentId: { type: 'string' }, query: { type: 'string' } }, ['documentId']) },
    write: {
      name: 'write',
      description: '以结构化参数写入或修订公众号候选稿：新建初稿时传 title（栏目名 | 主标题）与完整 bodyMarkdown（含 ## 小标题与文末 图｜… 文｜… 编辑｜… 审核｜… 署名）；已有候选稿局部增删改时优先传 edits: [{ blockIndex, newText }] 或 [{ oldText, newText }]。当用户仅要求调整排版/版式/视觉样式（如留白、对齐、卡片、字号、间距、配色、分割线、配图）而未要求改动正文文字时，切勿调用 write，应直接调用 layout 工具。',
      parameters: parameters({
        title: { type: 'string', description: '文章标题（局部修订且不改标题时可省略）' },
        bodyMarkdown: { type: 'string', description: '完整正文 Markdown（新建初稿或全文重写时使用；局部增删改时请优先使用 edits）' },
        edits: {
          type: 'array',
          description: '基于当前候选稿正文的局部增删改列表（已有候选稿且仅需修改、删除或插入部分语句/段落时优先使用，无需重发全文）',
          items: {
            type: 'object',
            properties: {
              blockIndex: { type: 'number', description: '可选：1-based 段落块序号（对应候选稿中的 [B1]、[B2] 等序号）；提供时可直接定位替换或删除该块' },
              oldText: { type: 'string', description: '当前正文中待替换或删除的原文片段（若为新增内容，填入紧邻的上下文锚点句）' },
              newText: { type: 'string', description: '替换后的新文本（删除该片段时传空字符串 ""；新增时传 锚点句+新增内容）' },
            },
            required: ['newText'],
          },
        },
      }),
    },
    ask: { name: 'ask', description: '当存在待补充的阻塞信息缺口（切入角度、读者场景或核心事实）且用户未要求“直接写”时，发起交互式信息补充追问卡', parameters: parameters({ gapIds: { type: 'array', items: { type: 'string' } } }) },
    audit: { name: 'audit', description: '对当前候选稿执行 12 项教育宣传合规与文字校对审核，生成结构化审核报告', parameters: parameters({}) },
    review: { name: 'review', description: '对当前候选稿执行独立交付检查（核验事实依据、任务约束与成稿完整性）', parameters: parameters({}) },
    layout: {
      name: 'layout',
      description: '为当前候选稿生成秀米兼容的 HTML 富文本排版，并可自主选择 SVG 装饰部件的排列方式、是否启用及具体部件组合（内置 15 款全矢量部件：book 书卷、pen 钢笔、laurel 月桂徽章、envelope 火漆信封、lamp 暖光台灯、ginkgo 银杏叶、magnolia 春日玉兰、bamboo 翠竹、teacup 热茶杯、bauble 冬日挂球、mitten 暖冬手套、branch 胶带花枝、plane 纸飞机、ribbon 庆典丝带、sparkle 星芒）',
      parameters: parameters({
        style: {
          type: 'string',
          description: '版式风格或具体排版微调指令（如“雅红/学院蓝/节气绿/活力橙”，或“左右留白、章节卡片框住、小标题居中、文末署名右对齐、去掉分割线”等具体样式要求）',
        },
        heroMode: {
          type: 'string',
          enum: ['none', 'single', 'duo', 'trio'],
          description: '顶部刊头装饰排列方式：none（不使用顶部贴纸横幅）、single（居中单枚徽章+对称细线，适合讲坛/通知/人物）、duo（左右双挂件呼应）、trio（三联画报舞台框）',
        },
        sectionMode: {
          type: 'string',
          enum: ['none', 'watermark_only', 'badge_left', 'badge_split'],
          description: '章节小标题装饰方式：none（仅保留圆角标签，无贴纸无编号）、watermark_only（仅显示 PART.0X 编号水印）、badge_left（左侧贴纸+PART.0X）、badge_split（左侧贴纸+PART.0X+右侧星芒）',
        },
        stickers: {
          type: 'array',
          description: '根据文章意境自主挑选 1-4 个 SVG 装饰部件 ID（可选值：book, pen, laurel, envelope, lamp, ginkgo, magnolia, bamboo, teacup, bauble, mitten, branch, plane, ribbon, sparkle）',
          items: { type: 'string' },
        },
        quoteDecor: {
          type: 'boolean',
          description: '引用块是否挂载双引号与角标贴纸（默认 true；极简排版可设 false）',
        },
        includeImages: { type: 'boolean' },
        imageCaptions: { type: 'array', items: { type: 'string' } },
      }),
    },
    submit: { name: 'submit', description: '当审核、交付检查与秀米排版均通过门禁后，提交确认最终成稿', parameters: parameters({}) },
  };
  return names.map(name => ({ type: 'function' as const, function: definitions[name] })).filter(tool => Boolean(tool.function));
}
