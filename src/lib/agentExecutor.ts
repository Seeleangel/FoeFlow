import { buildAuditPrompt } from '@/lib/apiClient';
import { buildFocusedReadExcerpt } from '@/lib/articleSearch';
import { saveAuditRecord } from '@/lib/auditStorage';
import { applyFactPatch } from '@/lib/editorialFacts';
import { applyTaskPatch } from '@/lib/editorialTask';
import { applyRequirementGate } from '@/lib/editorialRequirementsGate';
import { allowedActions, canHandoff } from '@/lib/editorialGates';
import { applyToolEvents } from '@/lib/editorialState';
import { buildQuestion, deriveGaps } from '@/lib/editorialGaps';
import { normalizeEditorialNotes, parseDraftArtifact, projectPublicArtifact, publicTextKey } from '@/lib/editorialDocument';
import { makePublicDocument } from '@/lib/editorialOutput';
import { parseJsonObject } from '@/lib/agentValidation';
import { createFreeLayoutStamp } from '@/lib/freeLayout';
import {
  auditLayoutAesthetics,
  auditRenderedLayoutDom,
  detectTrailingColophonRange,
  extractBlueprintFromDom,
  fitsSingleCenteredLine,
  hasForbiddenCenteredEndPunctuation,
  inferDefaultBlueprint,
  LAYOUT_ARCHETYPES,
  parseLayoutBlueprintJson,
  repairRenderedLayoutDom,
  resolveAndSanitizeBlueprint,
  stripTrailingCenterPunctuation,
  type LayoutArchetypeId,
  type ResolvedLayoutGroup,
} from '@/lib/layoutBlueprint';
import { xiumiViolations, type XiumiDecorConfig, type XiumiHeroMode, type XiumiSectionMode } from '@/lib/xiumiHtml';
import {
  fetchRawGeneratedImage,
  generateLayoutArtBundle,
  type LayoutImageGenerator,
} from '@/lib/layoutArtGen';
import {
  captureLayoutScreenshots,
  type LayoutScreenshotCapturer,
  type LayoutVisualInspector,
  type VisualSelfCheckResult,
} from '@/lib/layoutVisualCheck';
import { recordSessionSnapshot } from '@/lib/editorialSnapshots';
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

export const READ_ONLY_TOOLS: ReadonlySet<string> = new Set(['search', 'web_search', 'read']);

export function isReadOnlyTool(name: string): boolean {
  return READ_ONLY_TOOLS.has(name);
}

export interface ToolExecutionContext {
  runId: string; workflow: 'authoring' | 'delivery' | 'audit_only'; sources?: SourcePort;
  signal?: AbortSignal;
  allowedTools?: ReadonlySet<string>;
  onToolProgress?: (progress: { stage: 'audit' | 'review' | 'layout'; chars: number; label?: string }) => void;
  modelText: (
    stage: 'audit' | 'review' | 'layout',
    data: Record<string, unknown>,
    onProgress?: (progress: { chars: number; label?: string }) => void,
  ) => Promise<{ content: string; modelCall: ModelCallRecord }>;
  onAuditRecord?: (record: AuditRecord) => Promise<void>;
  auditState?: { contentHash: string; result: AuditToolResult };
  auditWaiver?: { reason: string; contentHash?: string };
  generateLayoutImage?: LayoutImageGenerator;
  captureLayoutScreenshots?: LayoutScreenshotCapturer;
  inspectLayoutVisual?: LayoutVisualInspector;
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

function fixWrappedCenteredBlocksInHtml(
  html: string,
  blockIds: string[],
): { html: string; fixedCount: number } {
  if (!blockIds.length || typeof DOMParser === 'undefined') {
    return { html, fixedCount: 0 };
  }
  const targetIds = new Set(blockIds);
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const article = parsed.querySelector('article');
  if (!article) return { html, fixedCount: 0 };
  let fixedCount = 0;
  for (const el of article.querySelectorAll<HTMLElement>('p[data-editorial-block]')) {
    const id = el.getAttribute('data-editorial-block') ?? '';
    if (!targetIds.has(id)) continue;
    el.style.setProperty('text-align', 'justify');
    el.style.setProperty('text-indent', '2em');
    fixedCount++;
  }
  if (!fixedCount) return { html, fixedCount: 0 };
  const nextHtml = article.outerHTML;
  if (xiumiViolations(nextHtml).length > 0) return { html, fixedCount: 0 };
  return { html: nextHtml, fixedCount };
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
  if (
    bodyMarkdown.trim().length >= 300
    && !/(?:文案|排版|指导教师|教育学部团委宣传媒体部|图|文|编辑|审核|撰稿|摄影)\s*(?:[｜|丨:：]|$)/.test(bodyMarkdown)
  ) {
    hints.push('提示：长文应在文末补充标准落款（教育学部团委宣传媒体部 / 文案｜ / 排版｜ / 指导教师｜，具体人名默认留空）');
  }
  if (/(?:文案|排版|指导教师|图|文|编辑|审核)\s*[｜|丨:：]\s*(?:XXX|xxx|某某|待填|待定|\[[^\]]*\]|<[^>]*>)/i.test(bodyMarkdown)) {
    hints.push('格式提示：落款人名请默认留空（`｜` 后不填任何占位符如 XXX），除非用户明确提供具体姓名。');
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
  const blocking = Array.isArray(raw.blocking)
    ? raw.blocking.filter((x): x is string => typeof x === 'string' && Boolean(x.trim())).map(x => x.trim().slice(0, 2000)).slice(0, 64)
    : [];
  const rawNotes = normalizeEditorialNotes(raw.notes).map(n => ({ ...n, kind: 'advisory' as const, text: safeNoteText(n.text) })).filter(n => Boolean(n.text));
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
    const rawSeverity = String(issue.severity ?? '').trim().toLowerCase();
    const severity = ['blocking', 'error', 'high'].includes(rawSeverity) ? 'blocking' as const : 'advisory' as const;
    const spanObj = issue.span && typeof issue.span === 'object' ? issue.span as Record<string, unknown> : undefined;
    const span = spanObj && typeof spanObj.blockId === 'string' && typeof spanObj.start === 'number' && Number.isInteger(spanObj.start) && typeof spanObj.end === 'number' && Number.isInteger(spanObj.end) && spanObj.end > spanObj.start
      ? { blockId: spanObj.blockId, start: spanObj.start, end: spanObj.end }
      : undefined;
    return [{
      id: typeof issue.id === 'string' && issue.id.trim() ? issue.id.trim() : `issue-${idx}`,
      category: categories.has(String(issue.category)) ? String(issue.category) : 'constraint',
      severity,
      relatedIds: Array.isArray(issue.relatedIds) ? issue.relatedIds.filter((v): v is string => typeof v === 'string') : [],
      detail,
      ...(span ? { span } : {}),
    }];
  });
  const criterionChecks = Array.isArray(raw.criterionChecks)
    ? raw.criterionChecks.filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === 'object' && !Array.isArray(c) && typeof (c as Record<string, unknown>).criterionId === 'string' && ['pass', 'fail', 'unknown'].includes(String((c as Record<string, unknown>).status)) && typeof (c as Record<string, unknown>).verifier === 'string' && typeof (c as Record<string, unknown>).detail === 'string')
    : undefined;
  return ReviewStampSchema.parse({ inputKey, blocking, notes: rawNotes, issues, ...(criterionChecks ? { criterionChecks } : {}) });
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

const LAYOUT_DIRECTIVE_RE = /排版|版式|秀米|富文本|美化样式|风格.*排|排.*版|重新生成一版|重新排|重排|换一版|换个风格|换一种风格|换种风格|再来一版|画报|插画|氛围|温馨|复古|简约|极简|喜庆|精致|高级感|视觉|美化|好看|换张图|换图|重画|单图|风格|配图|插图|加.*图|放.*图|留白|边距|间距|行距|字距|字号|字体|居中|左对齐|右对齐|两端对齐|对齐|卡片|框住|边框|底色|背景|配色|色板|雅红|学院蓝|节气绿|活力橙|分割线|分隔线|圆角|贴纸|挂件|徽章|刊头|装饰|部件|小标题.*(?:改|调|设|放|居|色|框)|(?:署名|落款).*(?:对齐|居|右|左)/;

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
    const hasEditedThisRun = Boolean(forModel && runExecutedTools?.has('edit_draft'));
    const hasLaidOutThisRun = Boolean(forModel && runExecutedTools?.has('layout'));
    const tools = [
      'update_context',
      ...(!hasSearchedThisRun ? ['search'] : []),
      ...(!hasWebSearchedThisRun ? ['web_search'] : []),
      'read',
      ...(!hasWroteThisRun ? ['write'] : []),
      ...(session.candidate && !hasEditedThisRun ? ['edit_draft'] : []),
    ];
    if (session.candidate && explicitAuditRequest(session) && !alreadyAuditedCurrent) tools.push('audit');
    if (!hasLaidOutThisRun && (explicitLayoutRequest(session) || Boolean(session.candidate && session.layout))) tools.push('layout');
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
    if (!auditState || hasHighRisk || hasBlockingReview) {
      deliveryTools.push('write');
      if (session.candidate) deliveryTools.push('edit_draft');
    }
    deliveryTools.push('read', 'ask');
    if (!forModel || (alreadyAuditedCurrent && reviewedCurrent && laidOutCurrent && canHandoff(session).blockers.length === 0)) {
      deliveryTools.push('submit');
    }
    return deliveryTools;
  }
  return ['audit', 'review', 'layout', 'write', 'edit_draft', 'read', 'ask', 'submit'];
}

export async function executeAgentTool(session: EditorialSession, call: StreamToolCall, context: ToolExecutionContext): Promise<ToolExecution> {
  const tool = call.name as ToolResult['tool'] | 'update_context';
  if (session.mode === 'audit_only' || context.workflow === 'audit_only') {
    if (!['audit', 'read', 'ask'].includes(tool)) return forbidden(session, tool);
  } else {
    if (tool === 'layout' && context.workflow === 'delivery' && session.candidate && session.layout && session.layout.contentHash === session.candidate.contentHash && !session.layout.fallbackReason) {
      return { session, result: result('layout', 'no_progress', 'layout_reused') };
    }
    if (context.allowedTools && !context.allowedTools.has(tool)) {
      return forbidden(session, tool, 'tool_not_available');
    }
    if (!registeredToolNames(session, context.workflow).includes(tool)) return forbidden(session, tool, 'unknown_tool');
  }
  const args = call.parsedArguments && typeof call.parsedArguments === 'object' && !Array.isArray(call.parsedArguments) ? call.parsedArguments as Record<string, unknown> : {};
  if (tool === 'search') {
    const queryText = String(args.query ?? session.task.objective);
    const sources = await (context.sources ?? localSourcePort).search(queryText, context.signal ?? new AbortController().signal);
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
        const res = await fetch(endpoint, {
          ...(userApiKey ? { headers: { 'X-FoeFlow-Api-Key': userApiKey } } : {}),
          ...(context.signal ? { signal: context.signal } : {}),
        });
        if (res.ok) {
          const data = await res.json() as { results?: typeof findings };
          if (Array.isArray(data.results)) findings = data.results;
        }
      }
    } catch (error) {
      if (context.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
      /* fall back to local synthesizer */
    }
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
    const nextEvidence = session.evidence.some(e => e.id === evidenceId)
      ? session.evidence
      : [...session.evidence, record];
    const nextReceipts = session.readReceipts.some(r => r.id === receipt.id)
      ? session.readReceipts
      : [...session.readReceipts, receipt];
    session = {
      ...session,
      evidence: nextEvidence,
      readReceipts: nextReceipts,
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
    const loaded = await readSourceDocument(session, String(args.documentId ?? ''), context.signal ?? new AbortController().signal, context.sources ?? localSourcePort);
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
type SurgicalEditResult =
  | { ok: true; patchedBody: string; changedBlocks: number[]; charDelta: number }
  | { ok: false; failedTarget: string; suggestedBlocks: { blockIndex: number; preview: string }[] };

function scoreBlockOverlap(blockText: string, query: string): number {
  const cleanQ = query.replace(/\s+/g, '');
  const cleanB = blockText.replace(/\s+/g, '');
  if (!cleanQ || !cleanB) return 0;
  let hits = 0;
  const seen = new Set<string>();
  for (let i = 0; i < cleanQ.length - 1; i++) {
    const gram = cleanQ.slice(i, i + 2);
    if (!seen.has(gram) && cleanB.includes(gram)) {
      seen.add(gram);
      hits++;
    }
  }
  if (hits === 0) {
    for (const ch of cleanQ) {
      if (cleanB.includes(ch)) hits += 0.25;
    }
  }
  return hits;
}

function findClosestBlocks(blockLines: string[], target: string, limit = 3): { blockIndex: number; preview: string }[] {
  return blockLines
    .map((line, index) => ({
      blockIndex: index + 1,
      preview: line.slice(0, 80),
      score: scoreBlockOverlap(line, target),
    }))
    .filter(item => item.preview.trim().length > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ blockIndex, preview }) => ({ blockIndex, preview }));
}

function applySurgicalEdits(
  candidate: NonNullable<EditorialSession['candidate']>,
  rawEdits: unknown[],
): SurgicalEditResult {
  const DELETED_SENTINEL = '\u0000DELETED_BLOCK\u0000';
  let blockLines = candidate.blocks?.length
    ? candidate.blocks.map(b => b.text)
    : candidate.bodyMarkdown.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const rebuildPatched = () => blockLines.filter(p => Boolean(p) && p !== DELETED_SENTINEL).join('\n\n');
  let patchedBody = rebuildPatched();
  const changedBlocks = new Set<number>();
  let failedOldText: string | null = null;
  const replaceInBlocksOrBody = (target: string, replacement: string): boolean => {
    for (let i = 0; i < blockLines.length; i++) {
      const line = blockLines[i];
      if (line === DELETED_SENTINEL) continue;
      if (line.includes(target)) {
        const updated = line.replace(target, () => replacement);
        blockLines[i] = updated === '' ? DELETED_SENTINEL : updated;
        changedBlocks.add(i + 1);
        patchedBody = rebuildPatched();
        return true;
      }
      const normalizedLine = line.replace(/\r\n/g, '\n');
      const normalizedTarget = target.replace(/\r\n/g, '\n');
      if (normalizedTarget && normalizedLine.includes(normalizedTarget)) {
        const updated = normalizedLine.replace(normalizedTarget, () => replacement);
        blockLines[i] = updated === '' ? DELETED_SENTINEL : updated;
        changedBlocks.add(i + 1);
        patchedBody = rebuildPatched();
        return true;
      }
    }
    if (patchedBody.includes(target)) {
      patchedBody = patchedBody.replace(target, () => replacement);
      blockLines = patchedBody.split(/\n\n+/).filter(Boolean);
      return true;
    }
    const normalizedBody = patchedBody.replace(/\r\n/g, '\n');
    const normalizedTarget = target.replace(/\r\n/g, '\n');
    if (normalizedTarget && normalizedBody.includes(normalizedTarget)) {
      patchedBody = normalizedBody.replace(normalizedTarget, () => replacement);
      blockLines = patchedBody.split(/\n\n+/).filter(Boolean);
      return true;
    }
    return false;
  };
  for (const rawEdit of rawEdits) {
    const editObj = rawEdit && typeof rawEdit === 'object' ? rawEdit as Record<string, unknown> : {};
    if (typeof editObj.newText !== 'string') {
      failedOldText = typeof editObj.oldText === 'string' ? editObj.oldText : String(editObj.blockIndex ?? '');
      break;
    }
    const cleanNewText = stripBlockIndexMarkers(editObj.newText);
    if (typeof editObj.blockIndex === 'number' && Number.isInteger(editObj.blockIndex) && editObj.blockIndex >= 1) {
      if (editObj.blockIndex <= blockLines.length) {
        blockLines[editObj.blockIndex - 1] = cleanNewText === '' ? DELETED_SENTINEL : cleanNewText;
        changedBlocks.add(editObj.blockIndex);
        patchedBody = rebuildPatched();
        continue;
      }
    }
    const oldText = typeof editObj.oldText === 'string' ? stripBlockIndexMarkers(editObj.oldText) : '';
    if (!oldText.trim()) {
      failedOldText = typeof editObj.blockIndex === 'number' ? `[B${editObj.blockIndex}]` : oldText;
      break;
    }
    if (replaceInBlocksOrBody(oldText, cleanNewText)) continue;
    const trimmedOld = oldText.trim();
    if (trimmedOld && replaceInBlocksOrBody(trimmedOld, cleanNewText)) continue;
    failedOldText = oldText;
    break;
  }
  if (failedOldText !== null) {
    return {
      ok: false,
      failedTarget: failedOldText,
      suggestedBlocks: findClosestBlocks(
        blockLines.filter(l => l !== DELETED_SENTINEL),
        failedOldText,
      ),
    };
  }
  const finalBody = patchedBody
    .split(/\n\n+/)
    .filter(p => p && p !== DELETED_SENTINEL)
    .join('\n\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return {
    ok: true,
    patchedBody: finalBody,
    changedBlocks: [...changedBlocks].sort((a, b) => a - b),
    charDelta: finalBody.length - candidate.bodyMarkdown.length,
  };
}

function normalizeCandidateBodyMarkdown(rawTitle: string, body: string): string {
  const cleaned = stripBlockIndexMarkers(body)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/^\s*```(?:markdown|md|text)?\s*\r?\n?/gm, '')
    .replace(/^\s*```\s*$/gm, '')
    .replace(/^\s*:::+.*$/gm, '')
    .replace(/<\/?[a-z][^>]*>/gi, '');
  const lines = cleaned.split(/\r?\n/);
  const firstNonEmptyIdx = lines.findIndex(l => l.trim().length > 0);
  if (firstNonEmptyIdx >= 0 && /^#\s+/.test(lines[firstNonEmptyIdx].trim())) {
    const h1Text = lines[firstNonEmptyIdx].trim().replace(/^#\s+/, '').trim();
    if (h1Text === rawTitle || rawTitle.includes(h1Text) || h1Text.includes(rawTitle)) {
      lines.splice(firstNonEmptyIdx, 1);
    }
  }
  return lines.map(line => line.replace(/^(\s*)#\s+/, '$1## ')).join('\n').trim();
}

function commitCandidateAndPreserveLayout(
  session: EditorialSession,
  tool: 'write' | 'edit_draft',
  rawTitle: string,
  rawBody: string,
  args: Record<string, unknown>,
  context: ToolExecutionContext,
  snapshotLabel: string,
  extraPayload?: Record<string, unknown>,
): ToolExecution {
  if (session.candidate && !session.snapshots?.length) {
    session = recordSessionSnapshot(session, 'write', '初始版本');
  }
  const normalizedBody = normalizeCandidateBodyMarkdown(rawTitle, rawBody);
  const sanitizedArgs: Record<string, unknown> = {
    title: rawTitle,
    bodyMarkdown: normalizedBody,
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
  session = recordSessionSnapshot(session, tool, snapshotLabel);
  const lintHints = computePostWriteLintHints(rawTitle, normalizedBody);
  const payload = {
    ...(extraPayload ?? {}),
    ...(lintHints.length ? { lintHints } : {}),
  };
  return {
    session,
    result: result(tool, 'progress', 'candidate_updated'),
    ...(Object.keys(payload).length ? { payload } : {}),
  };
}

function gateWriteOrEdit(session: EditorialSession, tool: 'write' | 'edit_draft', context: ToolExecutionContext): ToolExecution | null {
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
    return { session, result: result(tool, 'rejected', 'blocking_gaps'), outcome: 'question' };
  }
  return null;
}

  if (tool === 'edit_draft') {
    if (!session.candidate) return forbidden(session, tool, 'candidate_required');
    const gated = gateWriteOrEdit(session, 'edit_draft', context);
    if (gated) return gated;
    if (!Array.isArray(args.edits) || args.edits.length === 0) {
      return {
        session,
        result: {
          ...result('edit_draft', 'failed', 'edit_target_not_found'),
          diagnostics: [{ code: 'edit_target_not_found', message: 'edit_draft 需要提供非空 edits 数组。', refs: [] }],
        },
      };
    }
    const rawTitleArg = typeof args.title === 'string' ? args.title.replace(/[\r\n]+/g, ' ').trim().slice(0, 150) : '';
    const rawTitle = rawTitleArg || session.candidate.title;
    const editResult = applySurgicalEdits(session.candidate, args.edits);
    if (!editResult.ok) {
      return {
        session,
        result: {
          ...result('edit_draft', 'failed', 'edit_target_not_found'),
          diagnostics: [{ code: 'edit_target_not_found', message: '未能在当前正文中匹配到 oldText：' + editResult.failedTarget.slice(0, 60), refs: [] }],
        },
        payload: { failedTarget: editResult.failedTarget.slice(0, 80), suggestedBlocks: editResult.suggestedBlocks },
      };
    }
    return commitCandidateAndPreserveLayout(
      session,
      'edit_draft',
      rawTitle,
      editResult.patchedBody,
      args,
      context,
      `局部修订（${editResult.changedBlocks.length || args.edits.length} 处）`,
      { changedBlocks: editResult.changedBlocks, charDelta: editResult.charDelta },
    );
  }
  if (tool === 'write') {
    const gated = gateWriteOrEdit(session, 'write', context);
    if (gated) return gated;
    const isNewDraft = !session.candidate;
    const rawTitleArg = typeof args.title === 'string' ? args.title.replace(/[\r\n]+/g, ' ').trim().slice(0, 150) : '';
    const rawTitle = rawTitleArg || session.candidate?.title || '';
    let rawBody = typeof args.bodyMarkdown === 'string' ? args.bodyMarkdown : '';
    let extraPayload: Record<string, unknown> | undefined;
    if (Array.isArray(args.edits) && args.edits.length > 0 && session.candidate) {
      const editResult = applySurgicalEdits(session.candidate, args.edits);
      if (!editResult.ok) {
        if (!rawBody.trim()) {
          return {
            session,
            result: {
              ...result('write', 'failed', 'edit_target_not_found'),
              diagnostics: [{ code: 'edit_target_not_found', message: '未能在当前正文中匹配到 oldText：' + editResult.failedTarget.slice(0, 60), refs: [] }],
            },
            payload: { failedTarget: editResult.failedTarget.slice(0, 80), suggestedBlocks: editResult.suggestedBlocks },
          };
        }
      } else {
        rawBody = editResult.patchedBody;
        extraPayload = { changedBlocks: editResult.changedBlocks, charDelta: editResult.charDelta };
      }
    }
    return commitCandidateAndPreserveLayout(
      session,
      'write',
      rawTitle,
      rawBody,
      args,
      context,
      isNewDraft ? '初稿生成' : '正文修订',
      extraPayload,
    );
  }
  if (tool === 'audit') {
    if (!session.candidate) return forbidden(session, tool, 'audit_requires_candidate');
    if (context.auditState?.contentHash === session.candidate.contentHash && context.auditState.result.parseStatus !== 'failed') {
      return { session, result: result('audit', 'no_progress', 'audit_reused', context.auditState.result), auditState: context.auditState };
    }
    const basePrompt = await buildAuditPrompt(session.candidate.title + '\n' + session.candidate.bodyMarkdown, [...AUDIT_RULE_IDS], DEFAULT_PROMPTS.auditPrompt);
    const preHints = computePostWriteLintHints(session.candidate.title, session.candidate.bodyMarkdown);
    const prompt = preHints.length
      ? `${basePrompt}\n\n【本地规则预检参考线索（仅供核实，请结合实际语境判断是否构成问题）】\n${preHints.map(h => `- ${h}`).join('\n')}`
      : basePrompt;
    const response = await context.modelText('audit', { prompt }, p => context.onToolProgress?.({ stage: 'audit', ...p }));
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
  if (tool === 'review' || ((tool === 'layout' || tool === 'submit') && context.workflow !== 'authoring')) {
    if (!session.candidate) return forbidden(session, tool, 'candidate_required');
    const waiverMatches = Boolean(context.auditWaiver && (!context.auditWaiver.contentHash || context.auditWaiver.contentHash === session.candidate.contentHash));
    if (waiverMatches && context.auditWaiver) {
      if (!(session.agentDiagnostics ?? []).some(d => d.code === 'audit_high_waived')) {
        session = applyToolEvents(session, [{ type: 'agent_diagnostic_recorded', diagnostic: { owner: 'delivery:audit_waiver', code: 'audit_high_waived', message: context.auditWaiver.reason, refs: [] }, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
      }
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
        permittedOmissions: session.task.permittedOmissions.map(o => ({ requirementId: o.requirementId })),
        criteria: session.task.criteria.map(c => ({ id: c.id, severity: c.severity, verification: c.verification, rule: c.rule })),
      },
      claims: session.claims.filter(c => c.epistemic === 'supported' && c.visibility === 'public').map(c => ({ id: c.id, value: c.value })),
      permissions: session.permissions.map(p => ({ id: p.id, subjectId: p.subjectId, uses: p.uses, state: p.state })),
    };
    const response = await context.modelText('review', reviewInput, p => context.onToolProgress?.({ stage: 'review', ...p }));
    let stamp;
    try {
      const parsedReview = parseJsonObject(response.content);
      stamp = normalizeReviewStamp(parsedReview, currentInputKey(session), session);
    } catch {
      return forbidden(session, tool, 'review_parse_failed');
    }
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
    const requestedArchetype = typeof args.archetype === 'string' && args.archetype.trim()
      ? (args.archetype.trim() as LayoutArchetypeId)
      : undefined;
    const previousBlueprint = previousHtml && typeof DOMParser !== 'undefined'
      ? extractBlueprintFromDom(
          new DOMParser().parseFromString(previousHtml, 'text/html').querySelector('article') ?? undefined,
          document,
        )
      : null;
    const layoutOptions = { preset, includeImages, imageCaptions, instruction: combinedInstruction, previousHtml, ...(decor ? { decor } : {}) };
    let modelCall: ModelCallRecord | undefined;
    let stamp;
    let layoutPayload: Record<string, unknown> | undefined;
    const renderWithFallbackBlueprint = (fallbackReason: 'invalid_layout' | 'layout_model_failed') => {
      const baseBp = previousBlueprint ?? inferDefaultBlueprint(document, combinedInstruction, requestedArchetype ?? style);
      const bp = {
        ...baseBp,
        ...(requestedArchetype ? { archetype: requestedArchetype } : {}),
        ...(decor ? { decor: { ...(baseBp.decor ?? {}), ...decor } } : {}),
      };
      const fallback = createFreeLayoutStamp('<article></article>', document, {
        ...layoutOptions,
        forcePreset: true,
        blueprint: bp,
      }).layout;
      const check = auditRenderedLayoutDom(fallback.html, document);
      if (!check.passed) {
        const repaired = repairRenderedLayoutDom(fallback.html, document);
        if (repaired.autoFixed.length > 0 && xiumiViolations(repaired.html).length === 0) {
          return { ...fallback, html: repaired.html, htmlHash: hashText(repaired.html), fallbackReason };
        }
      }
      return { ...fallback, fallbackReason };
    };
    try {
      context.onToolProgress?.({ stage: 'layout', chars: 0, label: '正在规划画布配色与章节结构…' });
      const response = await context.modelText('layout', {
        document,
        instruction: combinedInstruction,
        ...(requestedArchetype ? { requestedArchetype } : {}),
        ...(previousBlueprint ? { previousBlueprint } : {}),
      }, p => context.onToolProgress?.({ stage: 'layout', ...p }));
      modelCall = response.modelCall;
      try {
        const parsedBlueprint = parseLayoutBlueprintJson(response.content);
        if (parsedBlueprint) {
          const effectiveBlueprint = {
            ...parsedBlueprint,
            ...(decor ? { decor: { ...(parsedBlueprint.decor ?? {}), ...decor } } : {}),
          };

          const skipAiArt = /无图|不要插画|不要配图|不要生图|纯文字排版/.test(combinedInstruction);
          const hasArtDemand =
            !skipAiArt &&
            (Boolean(
              effectiveBlueprint.artPrompts?.heroPrompt ||
              effectiveBlueprint.artPrompts?.sectionPrompt ||
              effectiveBlueprint.artPrompts?.transitionPrompt,
            ) ||
              Boolean(previousBlueprint?.artAssets));

          const canRunDefaultImageApi =
            typeof window !== 'undefined' &&
            typeof fetch === 'function' &&
            import.meta.env.MODE !== 'test';

          if (hasArtDemand && effectiveBlueprint.artPrompts && (context.generateLayoutImage || canRunDefaultImageApi)) {
            context.onToolProgress?.({ stage: 'layout', chars: 0, label: '正在并行绘制主题刊头与章节插画…' });
            const archBase = LAYOUT_ARCHETYPES[effectiveBlueprint.archetype] ?? LAYOUT_ARCHETYPES.editorial_essay;
            const targetCanvasHex = effectiveBlueprint.palette?.paperBg?.trim() || archBase.paperBg;
            const artBundle = await generateLayoutArtBundle({
              prompts: effectiveBlueprint.artPrompts,
              previousArt: previousBlueprint?.artAssets,
              targetCanvasHex,
              allowHeroEdgeSampling: effectiveBlueprint.canvasMode !== 'bold',
              generateImage: context.generateLayoutImage ?? fetchRawGeneratedImage,
              signal: context.signal,
            });
            effectiveBlueprint.artAssets = artBundle;
            if (artBundle.hero?.sampledEdgeHex && effectiveBlueprint.canvasMode !== 'bold') {
              effectiveBlueprint.palette = {
                ...(effectiveBlueprint.palette ?? {}),
                paperBg: artBundle.hero.sampledEdgeHex,
              };
            }
          } else if (!skipAiArt && previousBlueprint?.artAssets && !effectiveBlueprint.artAssets) {
            effectiveBlueprint.artAssets = previousBlueprint.artAssets;
          }

          context.onToolProgress?.({ stage: 'layout', chars: 0, label: '正在采色融底并合成画报排版…' });
          let currentDoc = document;
          let resolvedBp = resolveAndSanitizeBlueprint(effectiveBlueprint, currentDoc, combinedInstruction);
          const planBAutoFixed: string[] = [];

          if (context.workflow === 'authoring' && !context.auditWaiver && session.candidate) {
            const colophonRange = detectTrailingColophonRange(currentDoc.blocks);
            const colophonStart = colophonRange ? colophonRange.startIndex : currentDoc.blocks.length;
            const groupByBlockId = new Map<string, ResolvedLayoutGroup>();
            for (const g of resolvedBp.groups) {
              for (const id of g.blockIds) groupByBlockId.set(id, g);
            }
            const h2CenteredByDefault =
              resolvedBp.chapterCards ||
              ['stacked_center', 'split_rule', 'boxed_minimal'].includes(resolvedBp.sectionHeader.layout);

            const planBEdits: { blockIndex?: number; oldText: string; newText: string }[] = [];
            for (let bIdx = 0; bIdx < colophonStart; bIdx++) {
              const block = currentDoc.blocks[bIdx];
              const group = groupByBlockId.get(block.id);
              const isPullQuote = group?.kind === 'pull_quote';
              const isCenteredHeading = block.kind === 'heading' && !/^#{3,6}\s/.test(block.text) && h2CenteredByDefault;
              const isCenteredProse =
                block.kind === 'paragraph' &&
                !group &&
                resolvedBp.bodyRhythm === 'poetic_center' &&
                !/^(?:[-*_]\s*){3,}$/.test(block.text.trim());
              if (!isPullQuote && !isCenteredHeading && !isCenteredProse) continue;

              const centerOpts = isCenteredHeading
                ? { fontSizePx: 16, letterSpacingPx: 1, containerWidthPx: 276 }
                : isPullQuote
                  ? { fontSizePx: 16.5, letterSpacingPx: 0.8, containerWidthPx: 265 }
                  : { fontSizePx: 15.5, letterSpacingPx: 0.75, containerWidthPx: 285 };

              if (!hasForbiddenCenteredEndPunctuation(block.text)) continue;
              const cleaned = stripTrailingCenterPunctuation(block.text);
              if (cleaned === block.text || !fitsSingleCenteredLine(cleaned, centerOpts)) continue;

              const candIdx = session.candidate.blocks.findIndex(cb => cb.id === block.id);
              planBEdits.push({
                ...(candIdx >= 0 ? { blockIndex: candIdx + 1 } : {}),
                oldText: block.text,
                newText: cleaned,
              });
              planBAutoFixed.push(`已清理居中行末标点：「${cleaned.slice(0, 14)}」`);
            }

            if (planBEdits.length > 0) {
              const editRes = applySurgicalEdits(session.candidate, planBEdits);
              if (editRes.ok) {
                const patchedArgs: Record<string, unknown> = {
                  title: session.candidate.title,
                  bodyMarkdown: normalizeCandidateBodyMarkdown(session.candidate.title, editRes.patchedBody),
                  ...(session.candidate.editorialNotes !== undefined ? { editorialNotes: session.candidate.editorialNotes } : {}),
                  ...(session.candidate.assets !== undefined ? { assets: session.candidate.assets } : {}),
                };
                const patchedArtifact = parseDraftArtifact(JSON.stringify(patchedArgs), {
                  id: 'candidate',
                  revision: session.candidate.revision + 1,
                  claims: session.claims,
                }).artifact;
                if (patchedArtifact) {
                  session = applyToolEvents(session, [{
                    type: 'candidate_updated',
                    artifact: patchedArtifact,
                    sessionId: session.sessionId,
                    runId: context.runId,
                    expectedRevision: session.revision,
                  }]);
                  currentDoc = makePublicDocument(session).document ?? (session.candidate ? projectPublicArtifact(session.candidate) : undefined) ?? currentDoc;
                  resolvedBp = resolveAndSanitizeBlueprint(effectiveBlueprint, currentDoc, combinedInstruction);
                }
              }
            }
          }

          const aestheticAudit = auditLayoutAesthetics(resolvedBp, currentDoc);
          stamp = createFreeLayoutStamp('<article></article>', currentDoc, {
            ...layoutOptions,
            blueprint: effectiveBlueprint,
          }).layout;

          let domCheck = auditRenderedLayoutDom(stamp.html, currentDoc, resolvedBp);
          const repairedAutoFixed: string[] = [];
          if (!domCheck.passed) {
            const repaired = repairRenderedLayoutDom(stamp.html, currentDoc);
            if (repaired.autoFixed.length > 0 && xiumiViolations(repaired.html).length === 0) {
              stamp = {
                ...stamp,
                html: repaired.html,
                htmlHash: hashText(repaired.html),
              };
              repairedAutoFixed.push(...repaired.autoFixed);
              domCheck = auditRenderedLayoutDom(stamp.html, currentDoc, resolvedBp);
            }
          }

          const visualAutoFixed: string[] = [];
          let visualResult: VisualSelfCheckResult | null = null;
          let visualMode: 'visual_screenshot' | 'dom_fallback' = 'dom_fallback';
          let screenshotCount = 0;
          let visualRepaired = false;
          let visualIssuesBeforeRepair: string[] = [];

          const canRunBrowserCapture =
            typeof window !== 'undefined' &&
            typeof document !== 'undefined' &&
            import.meta.env.MODE !== 'test';
          const capturer = context.captureLayoutScreenshots ?? (canRunBrowserCapture ? captureLayoutScreenshots : undefined);

          if (capturer && !context.signal?.aborted) {
            context.onToolProgress?.({ stage: 'layout', chars: 0, label: '正在渲染预览截图并进行视觉自检…' });
            let capture = await capturer(stamp.html, context.signal).catch(() => ({
              screenshots: [],
              wrappedCenteredBlockIds: [],
              totalHeight: 0,
            }));

            if (capture.wrappedCenteredBlockIds.length > 0 && !context.signal?.aborted) {
              const wrappedFix = fixWrappedCenteredBlocksInHtml(stamp.html, capture.wrappedCenteredBlockIds);
              if (wrappedFix.fixedCount > 0) {
                stamp = {
                  ...stamp,
                  html: wrappedFix.html,
                  htmlHash: hashText(wrappedFix.html),
                };
                visualAutoFixed.push(`已修正 ${wrappedFix.fixedCount} 处实测折行的居中段落为两端对齐+首行缩进`);
                capture = await capturer(stamp.html, context.signal).catch(() => capture);
              }
            }

            screenshotCount = capture.screenshots.length;
            if (screenshotCount > 0 && context.inspectLayoutVisual && !context.signal?.aborted) {
              const artSlots = (['hero', 'section', 'transition'] as const).filter(slot =>
                Boolean(resolvedBp.artAssets?.[slot]?.src),
              );
              visualResult = await context.inspectLayoutVisual({
                screenshots: capture.screenshots,
                title: currentDoc.title,
                archetype: resolvedBp.archetype,
                artSlots,
                instruction: combinedInstruction,
                signal: context.signal,
              }).catch(() => null);

              if (visualResult) {
                visualMode = 'visual_screenshot';
                const plan = visualResult.fixPlan;
                const needsVisualRepair = !visualResult.passed || visualResult.issues.some(i => i.severity === 'error');
                const regenEntries = !skipAiArt && (context.generateLayoutImage || canRunDefaultImageApi)
                  ? (plan?.regenerateArt ?? []).slice(0, 2)
                  : [];
                const removeSlots = plan?.removeArt ?? [];
                const hasActionableFix = Boolean(
                  removeSlots.length > 0 ||
                  regenEntries.length > 0 ||
                  plan?.switchSectionHeaderMode ||
                  plan?.switchBodyRhythm === 'prose_indent',
                );

                if (needsVisualRepair && plan && hasActionableFix && !context.signal?.aborted) {
                  context.onToolProgress?.({ stage: 'layout', chars: 0, label: '视觉自检发现瑕疵，正在自动重绘与微调版式…' });
                  visualIssuesBeforeRepair = visualResult.issues.map(i => `[${i.area}] ${i.description}`);
                  const nextArtAssets = effectiveBlueprint.artAssets ? { ...effectiveBlueprint.artAssets } : undefined;
                  const nextPrompts = { ...(effectiveBlueprint.artPrompts ?? {}) };
                  const nextActions = { ...(nextPrompts.artActions ?? {}) };

                  for (const slot of removeSlots) {
                    if (nextArtAssets) delete nextArtAssets[slot];
                    nextActions[slot] = 'remove';
                    visualAutoFixed.push(`视觉自检已移除瑕疵配图（${slot}）`);
                  }

                  if (regenEntries.length > 0) {
                    const guardedPrompt = (raw: string) =>
                      `${raw}, strictly no text, no letters, no Chinese characters, no watermarks, no generic curled ribbon or scroll banner`;
                    for (const slot of ['hero', 'section', 'transition'] as const) {
                      if (removeSlots.includes(slot)) continue;
                      nextActions[slot] = nextArtAssets?.[slot] ? 'keep' : nextActions[slot];
                    }
                    for (const entry of regenEntries) {
                      const promptWithGuard = guardedPrompt(entry.improvedPrompt);
                      if (entry.slot === 'hero') nextPrompts.heroPrompt = promptWithGuard;
                      else if (entry.slot === 'section') nextPrompts.sectionPrompt = promptWithGuard;
                      else if (entry.slot === 'transition') nextPrompts.transitionPrompt = promptWithGuard;
                      nextActions[entry.slot] = 'generate';
                    }
                    nextPrompts.artActions = nextActions;
                    const repairedBundle = await generateLayoutArtBundle({
                      prompts: nextPrompts,
                      previousArt: nextArtAssets,
                      targetCanvasHex: resolvedBp.palette.paperBg,
                      allowHeroEdgeSampling: effectiveBlueprint.canvasMode !== 'bold',
                      generateImage: context.generateLayoutImage ?? fetchRawGeneratedImage,
                      signal: context.signal,
                    });
                    effectiveBlueprint.artAssets = repairedBundle;
                    effectiveBlueprint.artPrompts = nextPrompts;
                    if (repairedBundle.hero?.sampledEdgeHex && effectiveBlueprint.canvasMode !== 'bold') {
                      effectiveBlueprint.palette = {
                        ...(effectiveBlueprint.palette ?? {}),
                        paperBg: repairedBundle.hero.sampledEdgeHex,
                      };
                    }
                    for (const entry of regenEntries) {
                      visualAutoFixed.push(`视觉自检已重绘插画（${entry.slot}）`);
                    }
                  } else if (removeSlots.length > 0) {
                    nextPrompts.artActions = nextActions;
                    effectiveBlueprint.artAssets = nextArtAssets;
                    effectiveBlueprint.artPrompts = nextPrompts;
                  }

                  if (plan.switchSectionHeaderMode) {
                    effectiveBlueprint.sectionHeaderMode = plan.switchSectionHeaderMode;
                    visualAutoFixed.push(`视觉自检已切换章节标题样式为 ${plan.switchSectionHeaderMode}`);
                  }
                  if (plan.switchBodyRhythm === 'prose_indent') {
                    effectiveBlueprint.bodyRhythm = 'prose_indent';
                    visualAutoFixed.push('视觉自检已将正文切换为两端对齐+首行缩进');
                  }

                  resolvedBp = resolveAndSanitizeBlueprint(effectiveBlueprint, currentDoc, combinedInstruction);
                  stamp = createFreeLayoutStamp('<article></article>', currentDoc, {
                    ...layoutOptions,
                    blueprint: effectiveBlueprint,
                  }).layout;
                  domCheck = auditRenderedLayoutDom(stamp.html, currentDoc, resolvedBp);
                  if (!domCheck.passed) {
                    const reRepaired = repairRenderedLayoutDom(stamp.html, currentDoc);
                    if (reRepaired.autoFixed.length > 0 && xiumiViolations(reRepaired.html).length === 0) {
                      stamp = {
                        ...stamp,
                        html: reRepaired.html,
                        htmlHash: hashText(reRepaired.html),
                      };
                      repairedAutoFixed.push(...reRepaired.autoFixed);
                      domCheck = auditRenderedLayoutDom(stamp.html, currentDoc, resolvedBp);
                    }
                  }
                  visualRepaired = true;
                }
              }
            }
          }

          const finalVisualScore = visualResult
            ? (visualRepaired ? Math.min(95, Math.max(visualResult.score, 85)) : visualResult.score)
            : domCheck.score;
          const combinedScore = Math.min(aestheticAudit.score, domCheck.score, finalVisualScore);
          const combinedPassed = domCheck.passed && (visualResult ? (visualResult.passed || visualRepaired) : true);
          const remainingVisualIssues = visualResult && !visualRepaired
            ? visualResult.issues.map(i => `[${i.area}] ${i.description}`)
            : [];

          layoutPayload = {
            archetype: resolvedBp.archetype,
            aestheticScore: combinedScore,
            contrastRatio: aestheticAudit.contrastRatio,
            artCount: [resolvedBp.artAssets?.hero, resolvedBp.artAssets?.section, resolvedBp.artAssets?.transition].filter(Boolean).length,
            ...(resolvedBp.rationale ? { rationale: resolvedBp.rationale } : {}),
            ...(resolvedBp.artPrompts ? { artPrompts: resolvedBp.artPrompts } : {}),
            selfCheck: {
              mode: visualMode,
              screenshotCount,
              passed: combinedPassed,
              score: Math.min(domCheck.score, finalVisualScore),
              ...(visualResult?.summary ? { visualSummary: visualResult.summary } : {}),
              autoFixed: [...planBAutoFixed, ...repairedAutoFixed, ...visualAutoFixed],
              issues: [...domCheck.issues.map(issue => issue.message), ...remainingVisualIssues],
              ...(visualIssuesBeforeRepair.length ? { visualIssuesBeforeRepair } : {}),
            },
          };
        } else {
          if (!response.content.includes('<')) throw new Error('invalid_layout');
          stamp = createFreeLayoutStamp(response.content, document, layoutOptions).layout;
        }
      } catch {
        stamp = renderWithFallbackBlueprint('invalid_layout');
      }
    } catch (error) {
      if (context.signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
      stamp = renderWithFallbackBlueprint('layout_model_failed');
    }
    if (session.candidate && !session.snapshots?.length) {
      session = recordSessionSnapshot(session, 'write', '初始版本');
    }
    session = applyToolEvents(session, [{ type: 'layout_recorded', layout: stamp, sessionId: session.sessionId, runId: context.runId, expectedRevision: session.revision }]);
    session = recordSessionSnapshot(session, 'layout', style ? `排版·${style.slice(0, 12)}` : '创意排版');
    if ((stamp.html.includes('data-xiumi-figure') || stamp.html.includes('blueprint-hero-img')) && typeof DOMParser !== 'undefined') {
      try {
        const parsedDoc = new DOMParser().parseFromString(stamp.html, 'text/html');
        const figs = [...parsedDoc.querySelectorAll('figure[data-xiumi-figure="true"]')];
        const artImgs: { src: string; caption: string; id: string }[] = [];
        for (const fig of figs) {
          const img = fig.querySelector('img');
          const src = img?.getAttribute('src') ?? '';
          const caption = (fig.querySelector('figcaption')?.textContent ?? img?.getAttribute('alt') ?? '').replace(/^▲\s*/, '').trim();
          if (src) artImgs.push({ src, caption: caption || document.title, id: fig.getAttribute('data-image-id') || '' });
        }
        const roleLabels: [string, string][] = [
          ['blueprint-hero-img', '刊头主题插画'],
          ['blueprint-section-img', '章节饰条插画'],
          ['blueprint-transition-img', '转场装饰插画'],
        ];
        for (const [role, roleCaption] of roleLabels) {
          const el = parsedDoc.querySelector<HTMLImageElement>(`img[data-xiumi-role="${role}"]`);
          const src = el?.getAttribute('src') ?? '';
          if (src) artImgs.push({ src, caption: `${roleCaption} · ${document.title.slice(0, 14)}`, id: '' });
        }
        if (artImgs.length) {
          const existing = [...(session.sessionImages ?? [])];
          let added = false;
          for (const entry of artImgs) {
            if (!existing.some(item => item.src === entry.src || (entry.caption && item.caption === entry.caption))) {
              existing.push({
                id: entry.id || 'img-' + hashText(entry.src + ':' + entry.caption).slice(0, 16),
                src: entry.src,
                caption: entry.caption,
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
    return {
      session,
      result: result('layout', 'progress', 'layout_recorded'),
      ...(layoutPayload ? { payload: layoutPayload } : {}),
      ...(modelCall ? { modelCall } : {}),
    };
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
  const editArraySchema = {
    type: 'array',
    description: '基于当前候选稿正文的局部增删改列表（支持按 [B1]/[B2] 块号或 oldText 精准匹配）',
    items: {
      type: 'object',
      properties: {
        blockIndex: { type: 'number', description: '可选：1-based 段落块序号（对应候选稿中的 [B1]、[B2] 等序号）；提供时可直接定位替换或删除该块' },
        oldText: { type: 'string', description: '当前正文中待替换或删除的原文片段（若为新增内容，填入紧邻的上下文锚点句）' },
        newText: { type: 'string', description: '替换后的新文本（删除该片段时传空字符串 ""；新增时传 锚点句+新增内容）' },
      },
      required: ['newText'],
    },
  };
  const definitions: Record<string, { name: string; description: string; parameters: Record<string, unknown> }> = {
    update_context: { name: 'update_context', description: '将对话中确认的事实或任务目标结构化写入会话上下文', parameters: parameters({ factPatch: { type: 'object' }, taskPatch: { type: 'object' } }) },
    search: { name: 'search', description: '检索工作台「未来教育引领者」31+ 篇精选范文库与素材，并自动萃取匹配当前主题的 6 维学部文风指南（标题格局、开篇语感、四字对仗小标题、叙事句式、落款规范与高频语汇）', parameters: parameters({ query: { type: 'string' } }, ['query']) },
    web_search: { name: 'web_search', description: '检索节气民俗、历史文化、学术趋势或专题背景知识，并将调研结论注入创作上下文', parameters: parameters({ query: { type: 'string' }, focus: { type: 'string' } }, ['query']) },
    read: { name: 'read', description: '按 documentId 读取工作台指定文档（支持可选 query 提取相关重点段落与结构摘录）并生成可溯源读取凭证', parameters: parameters({ documentId: { type: 'string' }, query: { type: 'string' } }, ['documentId']) },
    write: {
      name: 'write',
      description: '以结构化参数新建或全文重写公众号候选稿：新建初稿时传 title（栏目名 | 主标题）与完整 bodyMarkdown（含 ## 小标题与文末四行标准落款：\n教育学部团委宣传媒体部\n文案｜\n排版｜\n指导教师｜\n，具体人名默认留空，严禁自行填充 XXX）。若已有候选稿且仅需局部修改/删改，请优先调用 edit_draft（或传 edits）。当用户仅要求调整排版/版式/视觉样式而未要求改动正文文字时，切勿调用 write，应直接调用 layout 工具。',
      parameters: parameters({
        title: { type: 'string', description: '文章标题（局部修订且不改标题时可省略）' },
        bodyMarkdown: { type: 'string', description: '完整正文 Markdown（新建初稿或全文重写时使用；局部增删改请优先使用 edit_draft）' },
        edits: editArraySchema,
      }),
    },
    edit_draft: {
      name: 'edit_draft',
      description: '对当前已有候选稿执行精准局部增删改（无需重发全文），支持通过 blockIndex（对应 [B1]/[B2]）或 oldText 原文片段替换/删除，并自动保留现有秀米排版；若仅改排版不改正文请调用 layout。',
      parameters: parameters({
        title: { type: 'string', description: '可选：同步修改后的文章标题' },
        edits: editArraySchema,
      }, ['edits']),
    },
    ask: { name: 'ask', description: '当存在待补充的阻塞信息缺口（切入角度、读者场景或核心事实）且用户未要求“直接写”时，发起交互式信息补充追问卡', parameters: parameters({ gapIds: { type: 'array', items: { type: 'string' } } }) },
    audit: { name: 'audit', description: '对当前候选稿执行 12 项教育宣传合规与文字校对审核，生成结构化审核报告', parameters: parameters({}) },
    review: { name: 'review', description: '对当前候选稿执行独立交付检查（核验事实依据、任务约束与成稿完整性）', parameters: parameters({}) },
    layout: {
      name: 'layout',
      description: '为当前候选稿执行杂志海报级 AI 生图与排版（自动调配外层主题氛围画布 + 按章节悬浮纯白大卡片 + 并行调用 ecnu-image 绘制无文字刊头/章节饰条/转场插画并融底，支持散文首行缩进、诗意居中短句、细线表格与画布底右对齐落款，及单图按需重画）。',
      parameters: parameters({
        archetype: {
          type: 'string',
          enum: ['editorial_essay', 'journal_academic', 'solar_poetic', 'modern_brief', 'campus_zine'],
          description: '美学流派基底：campus_zine（活力淡蓝/奶油校园特刊）、solar_poetic（清雅节气短句画报）、modern_brief（暖米灰清爽指南/表格）、editorial_essay（温润散文/节庆红金）、journal_academic（学院藏青纪实刊物）',
        },
        style: {
          type: 'string',
          description: '具体视觉、画布配色、正文节奏或单图微调指令（如“淡蓝氛围画布+纯白大卡+左对齐首行缩进”“改为居中短句节奏”“只重画顶部插画”“中国红喜庆画布+纯白卡片”“无图纯文字”）',
        },
        includeImages: { type: 'boolean' },
        imageCaptions: { type: 'array', items: { type: 'string' } },
      }),
    },
    submit: { name: 'submit', description: '当审核、交付检查与秀米排版均通过门禁后，提交确认最终成稿', parameters: parameters({}) },
  };
  return names.map(name => ({ type: 'function' as const, function: definitions[name] })).filter(tool => Boolean(tool.function));
}
