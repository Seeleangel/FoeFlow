import { createSessionPersistence } from '@/lib/generatorSessionPersistence';
import { applyEditorVerification } from '@/lib/editorialControls';
import { safeArticleHtml } from '@/lib/safeArticleHtml';
import { downloadBlob } from '@/lib/browserImage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAgentRun } from '@/hooks/useAgentRun';
import { useEditorialSession } from '@/hooks/useEditorialSession';
import { deferGaps } from '@/lib/editorialState';
import { currentInputKey, hashText, type EditorialOutcome, type EditorialSession } from '@/lib/editorialTypes';
import { editorialPreviewFields, requireConfirmedOutput, exportPublicDocumentToDocx } from '@/lib/editorialOutput';
import { formatQuestionBubble } from '@/lib/editorialGaps';
import { planStopAction } from '@/lib/editorialStopActions';
import type { AnswerChoice, StopAction } from '@/lib/editorialTypesV3';
import { resolveEditorDiagnostic } from '@/lib/editorialFacts';
import { applyEditorTaskPatch } from '@/lib/editorialTask';
import { editorialStopExplanation } from '@/lib/editorialStatus';
import { runEditorialAgent, type EditorialHandoff } from '@/lib/editorialAgent';
import { runAgentLoop } from '@/lib/agentLoop';
import { getAgentRuntimeMode } from '@/lib/agentRuntimeMode';
import { Button } from '@/components/ui/button';
import { isAbortError } from '@/lib/agentRuntime';
import { getAllTemplates } from '@/lib/libraryStorage';
import { seedBuiltinTemplates } from '@/lib/seedTemplates';
import { exportToDocx } from '@/lib/wordExport';
import { saveDraft, saveConfirmedEditorialDraft } from '@/lib/draftStorage';
import { AUTO_SAVE_DEBOUNCE_MS } from '@/lib/constants';
import { track, contentHash } from '@/lib/analytics';
import { deleteBusinessSession } from '@/lib/analyticsRetention';
import { getAllAuditRecords, updateAuditFeedback } from '@/lib/auditStorage';
import { classifyAuditOnlyIntent, prepareAuditOnlySession } from '@/lib/editorialAuditOnly';
import { showToast } from '@/components/ui/toaster';
import SessionNav from '@/components/generator/SessionNav';
import ConversationPanel, { type RunHistoryEntry } from '@/components/generator/ConversationPanel';
import WorkspacePanel, { type WorkspaceTab } from '@/components/generator/WorkspacePanel';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import {
  loadGeneratorSession,
  deleteGeneratorSession,
  getAllGeneratorSessions,
} from '@/lib/generatorSessionStorage';
import type { GeneratorSessionState, PersistedSessionBase } from '@/lib/generatorSessionStorage';
import type { StyleTemplate } from '@/types';
import type { AuditRecord } from '@/types';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  isHistorical?: boolean;
}

export default function Generator({ auditOnlyLaunch = false }: { auditOnlyLaunch?: boolean }) {
  const [auditOnlyMode, setAuditOnlyMode] = useState(auditOnlyLaunch);
  const [auditRecords, setAuditRecords] = useState<AuditRecord[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview');
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<'history' | 'workspace' | null>(null);
  const [runHistory, setRunHistory] = useState<RunHistoryEntry[]>([]);
  const [pendingAuditText, setPendingAuditText] = useState<string | null>(null);
  const [conflictOpen, setConflictOpen] = useState(false);
  const intentDecisionRef = useRef<'audit' | 'write' | null>(null);
  const panelStates = useRef(new Map<string, { open: boolean; tab: WorkspaceTab; dismissed: boolean }>());
  const [templates, setTemplates] = useState<StyleTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  // 仅保留创作 Agent 模式
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [generatedText, setGeneratedText] = useState('');
  const [generatedHtml, setGeneratedHtml] = useState('');
  const [generatedTitle, setGeneratedTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [editorial, setEditorial] = useState<EditorialHandoff>();
  const [confirming, setConfirming] = useState(false);
  const [questionNotice, setQuestionNotice] = useState('');
  const confirmationInFlight = useRef(false);
  const sessionChanging = useRef(false);
  const { begin: beginChatRun, cancel: cancelChatRun } = useAgentRun();
  const [sessions, setSessions] = useState<Array<{ id: string; title: string; updatedAt: number }>>([]);
  const [session, setSession] = useState<string>(`generator_${Date.now()}`);
  const editorialState = useEditorialSession(session);
  const editorialSession = editorialState.session;
  const activeQuestionBatch = editorialSession?.activeBatchId ? editorialSession.questionBatches?.find(batch => batch.id === editorialSession.activeBatchId && batch.status === 'active') : undefined;
  const [persistenceConflict,setPersistenceConflict]=useState(false);
  const [savePending,setSavePending]=useState(false);
  const makePersistence=(id:string,base?:PersistedSessionBase)=>createSessionPersistence(id,base,()=>{setPersistenceConflict(true);cancelChatRun();setLoading(false);});
  const persistenceRef=useRef<ReturnType<typeof createSessionPersistence>|null>(null);
  if(!persistenceRef.current)persistenceRef.current=makePersistence(session);
  const loadSessionOnMount=useRef<((id:string)=>Promise<void>)|undefined>(undefined);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const refreshAuditRecords = async (id = sessionRef.current) => {
    const all = await getAllAuditRecords();
    if (id === sessionRef.current) setAuditRecords(all.filter(record => record.sessionId === id));
  };
  useEffect(() => { setAuditRecords([]); void refreshAuditRecords(session).catch(console.error); }, [session]);
  useEffect(() => {
    if (auditOnlyLaunch) setChatMessages([{ role: 'assistant', content: '请粘贴稿件。确认后将只审核、不改动原文。', timestamp: new Date() }]);
  }, [auditOnlyLaunch]);
  const chatMessagesRef = useRef(chatMessages);
  chatMessagesRef.current = chatMessages;

  // 加载模板、范文风格分析和历史会话
  useEffect(() => {
    const init = async () => {
      try {
        let t = await getAllTemplates();
        if (t.length === 0) {
          await seedBuiltinTemplates();
          t = await getAllTemplates();
        }
        setTemplates(t);

        // Load session history
        const allSessions = await getAllGeneratorSessions();
        setSessions(allSessions.map((s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt })));

        // Default to a fresh new session — only select first template
        if (t.length > 0) {
          setSelectedId(t[0].id);
        }
        if (allSessions.length && !auditOnlyLaunch) await loadSessionOnMount.current?.(allSessions[0].id);

      } catch (err) {
        console.error('[Generator] Failed to initialize:', err);
      }
    };

    init();
  }, []);

  const agentView=editorialSession ? editorialPreviewFields(editorialSession) : undefined;
  const snapshot = useMemo<GeneratorSessionState>(() => {
    const agentView=editorialSession ? editorialPreviewFields(editorialSession) : undefined;
    return ({
    messages: chatMessages.map((message) => ({ ...message, timestamp: message.timestamp.toISOString() })),
    chatInput, generatedText:agentView?.contentText ?? generatedText, generatedHtml:agentView?.contentHtml ?? generatedHtml, generatedTitle:agentView?.title ?? generatedTitle, layoutHtml:agentView?.contentHtml ?? generatedHtml,
    layoutStrategyJson: '', styleSpecJson: '', selectedDirectionJson: '',
    selectedTemplateId: selectedId,
    editorial, editorialSession, runHistory,
  }); }, [chatMessages, chatInput, generatedText, generatedHtml, generatedTitle, selectedId, editorial, editorialSession, runHistory]);

  const flushSave = async () => {
    if (snapshot.messages.length || snapshot.generatedText || snapshot.editorialSession) await persistenceRef.current!.save(snapshot);
  };

  const stopAllTasks = () => {
    cancelChatRun();
    setLoading(false);
  };

  const handleNewSession = async (discardLocal = false) => {
    if (confirmationInFlight.current || sessionChanging.current) return;
    sessionChanging.current = true;
    try {
      stopAllTasks();
      lastUserInputRef.current = '';
      setChatError(null);
      if (!discardLocal) await flushSave();
      const newId = `generator_${Date.now()}`;
      persistenceRef.current=makePersistence(newId);setPersistenceConflict(false);setSavePending(false);
      setSession(newId);
      setChatMessages([]);
      setChatInput('');
      setGeneratedText('');
      setGeneratedHtml('');
      setGeneratedTitle('');
      setEditorial(undefined);
      setAuditOnlyMode(auditOnlyLaunch);
      setAuditRecords([]);
      setRunHistory([]);
      setPreviewOpen(false);
      setPreviewDismissed(false);
      setWorkspaceTab('preview');
      setMobileSheet(null);
      editorialState.restore(undefined);
    } catch (error) { console.error('[Generator] new session transition failed', error); showToast('会话未保存，本地候选仍保留；请处理版本冲突或重试。','error'); } finally {
      sessionChanging.current = false;
    }
  };

  const handleLoadSession = async (sessionId: string, discardLocal=false) => {
    if (confirmationInFlight.current || sessionChanging.current) return;
    if (sessionId === sessionRef.current && !discardLocal) {
      return;
    }
    sessionChanging.current = true;
    try {
      stopAllTasks();
      if(!discardLocal)await flushSave();
      const loaded = await loadGeneratorSession(sessionId);
      if (loaded) {
        lastUserInputRef.current = '';
        setChatError(null);
        persistenceRef.current=makePersistence(sessionId,loaded.persistedBase);setPersistenceConflict(false);setSavePending(false);
        setSession(sessionId);
        setChatMessages(
          loaded.state.messages.map((m) => ({ ...m, timestamp: new Date(m.timestamp), isHistorical: true }))
        );
        setChatInput(loaded.state.chatInput);
        setGeneratedText(loaded.state.generatedText);
        setGeneratedHtml(loaded.state.generatedHtml);
        setGeneratedTitle(loaded.state.generatedTitle);
        setEditorial(loaded.state.editorial);
        setAuditOnlyMode(auditOnlyLaunch || loaded.state.editorialSession?.mode === 'audit_only');
        editorialState.restore(loaded.state.editorialSession);
        setRunHistory(loaded.state.runHistory ?? []);
        const panel = panelStates.current.get(sessionId);
        setPreviewOpen(panel?.open ?? false);
        setWorkspaceTab(panel?.tab ?? 'preview');
        setPreviewDismissed(panel?.dismissed ?? false);
        setMobileSheet(null);
      }
    } catch (error) { console.error('[Generator] session load failed', error); showToast('会话未保存，本地候选仍保留；请处理版本冲突或重试。','error'); } finally {
      sessionChanging.current = false;
    }
  };

  loadSessionOnMount.current=handleLoadSession;

  const handleDeleteSession = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (confirmationInFlight.current) return;
    await deleteGeneratorSession(id);
    await deleteBusinessSession(id);
    const updatedSessions = await getAllGeneratorSessions();
    setSessions(updatedSessions.map((s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt })));
    if (sessionRef.current === id) {
      if (updatedSessions.length > 0) {
        await handleLoadSession(updatedSessions[0].id);
      } else {
        await handleNewSession();
      }
    }
  };

  const selectedTemplate = templates.find((t) => t.id === selectedId);

  const continueWriting = () => {
    const current = editorialState.getCurrent();
    if (current) {
      const next = structuredClone(current);
      delete next.mode;
      next.phase = 'writing';
      next.revision++;
      delete next.review;
      delete next.layout;
      delete next.gate;
      editorialState.restore(next);
    }
    setAuditOnlyMode(false);
  };

  /** Shared result mapping for chat sends and retries: no evidence or user bubble is added here. */
  const applyEditorialResult = (result: EditorialOutcome, baseMessages: ChatMessage[]) => {
    setQuestionNotice(result.type === 'question' ? result.notice ?? '' : '');
    if (result.type === 'draft') {
      setEditorial({ status: 'pending', notes: [], sources: [] });
    }
    const content = result.type === 'question' ? formatQuestionBubble(result.question) : result.session.mode === 'audit_only' && result.type === 'draft' ? '审核完成，原文未修改。请查看审核报告。' : editorialStopExplanation(result.session);
    if (getAgentRuntimeMode() === 'loop' && result.type !== 'question') { setChatMessages(baseMessages); return; }
    if (result.session.lastRun?.stop) setChatMessages(baseMessages);
    else setChatMessages([...baseMessages, { role: 'assistant', content, timestamp: new Date() }]);
  };

  const handleChatSend = async (overrideText?: unknown) => {
    if (sessionChanging.current || confirmationInFlight.current || loading) return;
    const questionPayload = overrideText && typeof overrideText === 'object' && 'batchId' in overrideText ? overrideText as { batchId: string; slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[]; text: string; bubbleText?: string } : undefined;
    const rawText = (questionPayload?.text ?? (typeof overrideText === 'string' ? overrideText : chatInput)).trim() || lastUserInputRef.current;
    if (!rawText) return;
    const chatRun = beginChatRun();
    try {
      const text = rawText;
      lastUserInputRef.current = text;
      setChatError(null);

      if (!selectedTemplate) return;

      const intentDecision = intentDecisionRef.current;
      intentDecisionRef.current = null;
      let auditOnly = intentDecision ? intentDecision === 'audit' : auditOnlyMode || editorialSession?.mode === 'audit_only';
      if (auditOnly && /退出纯审核|继续写作|请(?:帮我)?改写|直接改写|重写|修改成/.test(text) && !/不要改写|别改写/.test(text)) {
        continueWriting();
        auditOnly = false;
      }
      if (!auditOnly && !questionPayload && !intentDecision) {
        setLoading(true);
        try {
          const detected = await classifyAuditOnlyIntent(text, chatRun.signal);
          if (!chatRun.isCurrent()) return;
          if (detected) {
            setPendingAuditText(text);
            return;
          }
        } catch (error) {
          if (isAbortError(error)) throw error;
          showToast('无法确认审核意图，请明确说明“只审核、不改动原文”后重试。', 'error');
          return;
        } finally {
          if (chatRun.isCurrent()) setLoading(false);
        }
      }
      void track('content_submitted', { flow: auditOnly ? 'audit' : 'write', inputType: 'text', inputHash: contentHash(text), charCount: text.length, sessionId: session }).catch(console.error);
      const latestMessage = chatMessages[chatMessages.length - 1];
      const retrying = !chatInput.trim() && latestMessage?.role === 'user' && latestMessage.content === text;
      const newUserMessage: ChatMessage = { role: 'user', content: questionPayload?.bubbleText?.trim() || text, timestamp: new Date() };
      const newMessages = retrying ? chatMessages : [...chatMessages, newUserMessage];
      setChatMessages(newMessages);
      setChatInput('');
      setLoading(true);

      {
        try {
          const messageId = 'message-' + (retrying ? latestMessage.timestamp : newUserMessage.timestamp).getTime() + '-' + newMessages.length;
          editorialState.appendMessage(text, messageId, questionPayload ? { replyToBatchId: questionPayload.batchId, slots: questionPayload.slots } : undefined);
          const owner = editorialState.begin();
          setRunHistory(current => [...current, { runId: owner.runId, events: [], candidateRevision: owner.session.candidate?.revision }]);
          if (auditOnly && owner.session.mode !== 'audit_only') prepareAuditOnlySession(owner.session, text);
          const targetSession = sessionRef.current,writer=persistenceRef.current!;
          const isCurrent = () => chatRun.isCurrent() && owner.isCurrent() && persistenceRef.current===writer && !writer.hasConflict() && sessionRef.current === targetSession;
          const result = await (getAgentRuntimeMode() === 'loop' ? runAgentLoop : runEditorialAgent)({
            session: owner.session, runId: owner.runId, workflow: 'authoring',
            template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
            signal: chatRun.signal, isCurrent,
            onCheckpoint: next => { if (isCurrent()) { owner.checkpoint(next); setRunHistory(current => current.map(run => run.runId === owner.runId ? { ...run, report: next.lastRun, candidateRevision: next.candidate?.revision } : run)); } },
            onToolResult: result => {
              setRunHistory(current => current.map(run => run.runId === owner.runId ? { ...run, events: [...run.events, result] } : run));
              if (result.tool === 'audit') void refreshAuditRecords().catch(console.error);
            },
          });
          if (!isCurrent()) return;
          owner.checkpoint(result.session);
          setRunHistory(current => current.map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run));
          applyEditorialResult(result, newMessages);
        } catch (err) {
          if (!chatRun.isCurrent() || isAbortError(err)) return;
          setChatError(err instanceof Error ? err.message : 'Agent 暂未完成，请重试。');
        } finally {
          if (chatRun.isCurrent()) setLoading(false);
        }
        return;
      }

    } finally {
      if (chatRun.isCurrent()) { setLoading(false); chatRun.finish(); }
    }
  };

  /** Retry from persisted session state. Never reuses the chat path or adds evidence/user bubbles. */
  const handleRetryRun = async () => {
    if (sessionChanging.current || confirmationInFlight.current || loading) return;
    const current = editorialState.getCurrent();
    if (!current || !selectedTemplate || persistenceConflict || current.phase === 'confirmed') return;
    const chatRun = beginChatRun();
    setChatError(null);
    try {
      setLoading(true);
      const owner = editorialState.begin();
      setRunHistory(current => current.some(run => run.runId === owner.runId) ? current : [...current, { runId: owner.runId, events: [] }]);
      const targetSession = sessionRef.current, writer = persistenceRef.current!;
      const isCurrent = () => chatRun.isCurrent() && owner.isCurrent() && persistenceRef.current === writer && !writer.hasConflict() && sessionRef.current === targetSession;
      const result = await (getAgentRuntimeMode() === 'loop' ? runAgentLoop : runEditorialAgent)({
        session: owner.session, runId: owner.runId, workflow: 'authoring',
        template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
        signal: chatRun.signal, isCurrent,
        onCheckpoint: next => { if (isCurrent()) owner.checkpoint(next); },
        resumeFromStop: true,
      });
      if (!isCurrent()) return;
      owner.checkpoint(result.session);
      setRunHistory(current => current.map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run));
      applyEditorialResult(result, chatMessagesRef.current);
    } catch (err) {
      if (!chatRun.isCurrent() || isAbortError(err)) return;
      setChatError(err instanceof Error ? err.message : 'Agent 暂未完成，请重试。');
    } finally {
      if (chatRun.isCurrent()) { setLoading(false); chatRun.finish(); }
    }
  };

  useEffect(() => {
    if (!snapshot.messages.length && !snapshot.generatedText && !snapshot.editorialSession) return;
    const writer=persistenceRef.current!;
    setSavePending(true);
    const timer = setTimeout(() => {
      if (confirmationInFlight.current) return;
      writer.save(snapshot)
        .then(() => {
          if (persistenceRef.current === writer) setSavePending(false);
          setSessions(prev => [
          { id: session, title: snapshot.generatedTitle || '未命名生成', updatedAt: Date.now() },
          ...prev.filter(item => item.id !== session),
        ]);
        })
        .catch(console.error);
    }, AUTO_SAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [snapshot, session]);

  const flushRef = useRef(snapshot);
  flushRef.current = snapshot;

  useEffect(() => () => {
    const latest = flushRef.current;
    if (!confirmationInFlight.current && (latest.messages.length || latest.generatedText)) {
      persistenceRef.current!.save(latest).catch(console.error);
    }
  }, []);

  const [chatError, setChatError] = useState<string | null>(null);
  const lastUserInputRef = useRef('');

  const confirmFinal = async (choice: { repair?: boolean; waive?: boolean } = {}) => {
    const current = editorialState.getCurrent();
    if (persistenceConflict || !current?.candidate || current.mode === 'audit_only' || ['confirmed', 'incomplete', 'failed'].includes(current.phase) || loading || sessionChanging.current || confirmationInFlight.current) return;
    confirmationInFlight.current = true; setConfirming(true);
    const target = session;
    const chatRun = beginChatRun();
    try {
      const writer = persistenceRef.current!; if (writer.sessionId !== target) throw Error('stale_persistence');
      // Flush the pending checkpoint first; CAS then binds the exact persisted revision.
      await writer.save(snapshot);
      if (!choice.repair && !choice.waive && current.phase === 'pending_confirmation' && current.layout) {
        const applied = await editorialState.confirm(async (next, expected) => { await writer.confirm(snapshot, next, expected); });
        if (applied) {
          const confirmed = editorialState.getCurrent()!;
          void track('editor_confirmed', { contentHash: confirmed.candidate?.contentHash ?? currentInputKey(confirmed).contentHash, sessionId: confirmed.sessionId }).catch(console.error);
          flushRef.current = { ...snapshot, editorialSession: confirmed }; setEditorial({ status: 'confirmed', notes: [], sources: [] }); showToast('已确认成稿', 'success');
        }
        return;
      }
      if (!selectedTemplate) return;
      setLoading(true);
      const owner = editorialState.begin();
      setRunHistory(runs => [...runs, { runId: owner.runId, events: [], candidateRevision: owner.session.candidate?.revision }]);
      const isCurrent = () => chatRun.isCurrent() && owner.isCurrent() && persistenceRef.current === writer && !writer.hasConflict() && sessionRef.current === target;
      const record = [...auditRecords].sort((a, b) => b.createdAt - a.createdAt).find(item => item.inputHash === owner.session.candidate?.contentHash);
      const auditSeed = (choice.repair || choice.waive) && record ? {
        contentHash: record.inputHash!, result: {
          parseStatus: record.resultJson.parseStatus ?? 'ok' as const,
          issues: record.resultJson.issues.map(issue => ({ ruleId: issue.ruleId ?? null, severity: issue.severity, excerpt: (issue.location || issue.message).slice(0, 2000), message: issue.message.slice(0, 2000), suggestion: issue.suggestion.slice(0, 2000) })),
          filteredOutCount: record.resultJson.filteredOutCount ?? 0, usage: record.usage, latencyMs: record.latencyMs, modelName: record.modelName, responseModelName: null,
        },
      } : undefined;
      let deliveryHadHigh = false;
      const result = await (getAgentRuntimeMode() === 'loop' ? runAgentLoop : runEditorialAgent)({
        session: owner.session, runId: owner.runId, workflow: 'delivery', auditSeed,
        ...(choice.waive ? { auditWaiver: { reason: '编辑明确选择人工豁免高危审核问题，并继续确认交付。' } } : {}),
        template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
        signal: chatRun.signal, isCurrent,
        onCheckpoint: next => { if (isCurrent()) { owner.checkpoint(next); setRunHistory(runs => runs.map(run => run.runId === owner.runId ? { ...run, report: next.lastRun, candidateRevision: next.candidate?.revision } : run)); } },
        onToolResult: tool => {
          if (!isCurrent()) return;
          setRunHistory(runs => runs.map(run => run.runId === owner.runId ? { ...run, events: [...run.events, tool] } : run));
          if (tool.tool === 'audit') { deliveryHadHigh = deliveryHadHigh || !!tool.audit?.issues.some(issue => issue.severity === 'high'); void refreshAuditRecords().catch(console.error); }
        },
      });
      if (!isCurrent()) return;
      owner.checkpoint(result.session);
      setRunHistory(runs => runs.map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run));
      if (result.type === 'draft' && result.session.layout) {
        const view = editorialPreviewFields(result.session);
        const persisted = { ...flushRef.current, editorialSession: result.session, generatedText: view.contentText, generatedHtml: view.contentHtml, layoutHtml: view.contentHtml };
        await writer.save(persisted);
        const applied = await editorialState.confirm(async (next, expected) => { await writer.confirm(persisted, next, expected); });
        if (applied) {
          const confirmed = editorialState.getCurrent()!;
          void track('editor_confirmed', { contentHash: confirmed.candidate?.contentHash ?? currentInputKey(confirmed).contentHash, sessionId: confirmed.sessionId }).catch(console.error);
          flushRef.current = { ...persisted, editorialSession: confirmed }; setEditorial({ status: 'confirmed', notes: [], sources: [] }); showToast('已确认成稿', 'success');
        }
      } else {
        const high = deliveryHadHigh;
        if (getAgentRuntimeMode() !== 'loop') setChatMessages(messages => [...messages, { role: 'assistant', content: high ? '审核发现高危问题。请选择「让 Agent 修复」或「我仍要确认（人工豁免）」。' : editorialStopExplanation(result.session), timestamp: new Date() }]);
      }
    } catch { showToast('成稿确认未保存或版本已变化，请重试。', 'error'); }
    finally { confirmationInFlight.current = false; setConfirming(false); setLoading(false); chatRun.finish(); }
  };
  let outputLocked=!generatedHtml || !!editorial || !!editorialSession;
  if (editorialSession) { try { requireConfirmedOutput(editorialSession); outputLocked=false; } catch { /* locked */ } }
  outputLocked=outputLocked || loading || confirming || persistenceConflict;
  const retryBlockedReason = loading || confirming
    ? '正在处理本轮任务，完成后可操作。'
    : persistenceConflict ? '保存版本冲突尚未解决，暂不能重试。'
      : editorialSession?.phase === 'confirmed' ? '成稿已确认；如需修改，请直接说明新的修改要求。'
        : undefined;
  let canConfirm=false;
  if (editorialSession?.candidate && !['confirmed', 'incomplete', 'failed'].includes(editorialSession.phase) && editorialSession.mode !== 'audit_only' && !loading && !confirming && !persistenceConflict) canConfirm=true;
  // Legacy fields are only a read-only view of the chosen public version for agent sessions.
  const previewHtml=agentView?.contentHtml ?? generatedHtml;
  const previewText=agentView?.contentText ?? generatedText;
  const previewAvailable=previewHtml || previewText;
  useEffect(() => { if (persistenceConflict) setConflictOpen(true); }, [persistenceConflict]);
  const showWorkspace = previewOpen;
  useEffect(() => {
    if (previewAvailable && !previewDismissed && window.matchMedia('(min-width: 1024px)').matches) setPreviewOpen(true);
  }, [previewAvailable, previewDismissed]);
  useEffect(() => {
    if (auditRecords.length && !previewAvailable && !previewOpen && !previewDismissed && window.matchMedia('(min-width: 1024px)').matches) {
      setPreviewOpen(true);
      setWorkspaceTab('audit');
    }
  }, [auditRecords.length, previewAvailable, previewOpen, previewDismissed]);
  useEffect(() => () => {
    panelStates.current.set(session, { open: previewOpen, tab: workspaceTab, dismissed: previewDismissed });
  }, [session, previewOpen, workspaceTab, previewDismissed]);
  useEffect(() => {
    if (!showWorkspace) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setPreviewOpen(false); setPreviewDismissed(true); } };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [showWorkspace]);

  const editorChange = (change:(s:EditorialSession)=>EditorialSession) => {
    const current=editorialState.getCurrent(); if (!current || loading || confirming) return;
    editorialState.restore(change(structuredClone(current)));
  };
  const waiveSource = (id:string) => editorChange(s=>{
    const text='编辑明确豁免指定来源：'+(s.task.requiredSources.find(x=>x.id===id)?.selector.title??id);
    const eid='editor-choice-'+crypto.randomUUID();s.evidence.push({id:eid,revision:1,text,contentHash:hashText(text),kind:'editor_message',provenance:{messageId:eid},context:{scenario:'unknown'}});
    s.evidenceRevision++;s.revision++;
    const refs=[{evidenceId:eid,revision:1,start:0,end:text.length,quote:text}];
    return applyEditorTaskPatch(s,{baseRevision:s.task.revision,refs,sourceWaivers:[{sourceRequirementId:id,actor:'editor',refs,reason:text}]});
  });
  const resolveDiagnostic = (owner:string)=>editorChange(s=>{
    const text='编辑明确拒绝或处理诊断候选：'+owner,id='diagnostic-choice-'+crypto.randomUUID();
    s.evidence.push({id,revision:1,text,contentHash:hashText(text),kind:'editor_message',provenance:{messageId:id},context:{scenario:'unknown'}});s.evidenceRevision++;s.revision++;
    return resolveEditorDiagnostic(s,owner,[{evidenceId:id,revision:1,start:0,end:text.length,quote:text}]);
  });
  const verifyCriterion = (id:string) => editorChange(s=>{
    if (!s.activeRunId) s.activeRunId='editor-'+crypto.randomUUID();
    const next=applyEditorVerification(s,{type:'human_verified',sessionId:s.sessionId,runId:s.activeRunId,expectedRevision:s.revision,verification:{criterionId:id,inputKey:currentInputKey(s),status:'pass',actor:'editor',verifiedAt:new Date().toISOString()}});
    return next;
  });

  const focusChatInput = () => {
    const input = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="写作需求或现有稿件"]');
    input?.focus();
  };
  const focusElement = (element: HTMLElement | null) => {
    if (!element) return;
    element.scrollIntoView?.({ block: 'nearest' });
    element.focus();
  };
  const focusBatchItem = (gapId: string) => { window.setTimeout(() => focusElement(document.getElementById('batch-item-' + gapId)), 0); };
  const handleStopAction = (action: StopAction) => {
    if (loading || confirming) return;
    const current = editorialState.getCurrent();
    if (!current) return;
    const plan = planStopAction(current, action);
    switch (plan.kind) {
      case 'retry': void handleRetryRun(); return;
      case 'confirm': void confirmFinal(); return;
      case 'prefill_input': setChatInput(plan.text); setQuestionNotice(plan.notice ?? ''); focusChatInput(); return;
      case 'waive_sources': plan.requirementIds.forEach(id => waiveSource(id)); return;
      case 'defer_gaps': editorialState.restore(deferGaps(current, plan.gapIds, '编辑明确豁免未解决的信息缺口')); return;
      case 'open_question_batch': {
        editorialState.restore(plan.session);
        const batch = plan.session.questionBatches?.find(candidate => candidate.id === plan.session.activeBatchId);
        if (batch?.items[0]) focusBatchItem(batch.items[0].gapId);
        return;
      }
      case 'focus_batch_item': focusBatchItem(plan.gapId); return;
      case 'focus_gaps': {
        const target = plan.gapIds.length ? document.getElementById('gap-row-' + plan.gapIds[0]) : document.querySelector<HTMLElement>('aside[aria-label="编辑状态与备注"]');
        window.setTimeout(() => focusElement(target), 0);
        return;
      }
      case 'notice': setQuestionNotice(plan.text); return;
      default: return;
    }
  };

  const handleCopyHtml = () => {
    if (outputLocked) return;
    const html=editorialState.getCurrent() ? requireConfirmedOutput(editorialState.getCurrent()!).layout.html : safeArticleHtml(generatedHtml);
    navigator.clipboard
      .writeText(html)
      .then(() => {
        void track('html_copied', { contentHash: contentHash(html), sessionId: editorialState.getCurrent()?.sessionId ?? session }).catch(console.error);
        showToast('HTML 已复制到剪贴板', 'success');
      })
      .catch(() => showToast('无法访问剪贴板，请检查浏览器权限', 'error'));
  };

  const handleSaveDraft = async () => {
    if (outputLocked) return;
    const title = generatedTitle || selectedTemplate?.name || '未命名文章';
    try {
      const draftId = crypto.randomUUID();
      const savedId = editorialState.getCurrent()
        ? await saveConfirmedEditorialDraft(editorialState.getCurrent()!,selectedTemplate?.id || '')
        : await saveDraft({
          id: draftId,
          templateId: selectedTemplate?.id || '',
          mode: 'generator-draft',
          paramsJson: { title },
          contentHtml: safeArticleHtml(generatedHtml),
          contentText: generatedText,
          createdAt: Date.now(),
        }).then(() => draftId);
      void track('draft_saved', { mode: 'generator-draft', contentHash: contentHash(safeArticleHtml(generatedHtml)), sessionId: editorialState.getCurrent()?.sessionId ?? session, draftId: savedId }).catch(console.error);
      showToast('草稿已保存到工作台', 'success');
    } catch (err) {
      showToast('保存失败：' + String(err), 'error');
    }
  };

  const handleExportWord = async () => {
    if (outputLocked) return;
    const paragraphs = generatedText.split('\n').filter((p) => p.trim() && !p.startsWith('# '));
    const title = generatedTitle || selectedTemplate?.name || '未命名文章';
    const current=editorialState.getCurrent();
    const bundle=current ? requireConfirmedOutput(current) : undefined;
    const blob = bundle ? await exportPublicDocumentToDocx(bundle.document) : await exportToDocx(title, paragraphs);
    downloadBlob(blob, `${bundle?.document.title ?? title}.docx`);
    void track('word_exported', { contentHash: contentHash(bundle ? bundle.document.bodyMarkdown : generatedText), sessionId: current?.sessionId ?? session }).catch(console.error);
  };

  const handleAuditFeedback = async (recordId: string, feedback: AuditRecord['feedback']) => {
    setAuditRecords(current => current.map(record => record.id === recordId ? { ...record, feedback } : record));
    try { await updateAuditFeedback(recordId, feedback); }
    catch (error) { showToast('反馈保存失败，请重试', 'error'); throw error; }
  };

  const confirmIntent = (choice: 'audit' | 'write') => {
    const text = pendingAuditText;
    intentDecisionRef.current = choice;
    setPendingAuditText(null);
    if (choice === 'audit') setAuditOnlyMode(true);
    if (text) void handleChatSend(text);
  };

  return (
    <div className="flex h-full min-h-0 bg-stone-50 text-stone-900">
      <aside className="hidden w-[232px] shrink-0 border-r border-stone-200 min-[1200px]:flex min-[1440px]:w-[264px]"><SessionNav sessions={sessions} currentId={session} onNew={handleNewSession} onLoad={handleLoadSession} onDelete={id => { void handleDeleteSession(id, { stopPropagation: () => {} } as React.MouseEvent); }} /></aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-stone-100 bg-white px-4 md:h-14">
          <Button variant="ghost" size="sm" className="min-[1200px]:hidden" aria-label="打开会话导航" onClick={() => setMobileSheet('history')}>菜单</Button>
          <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold" title={editorialSession?.candidate?.title || generatedTitle || '新创作'}>{editorialSession?.candidate?.title || generatedTitle || '新创作'}</p><p className="text-xs text-stone-500">{persistenceConflict ? '保存失败' : savePending ? '保存中' : '已保存'}</p></div>
          {auditOnlyMode && <Button variant="outline" size="sm" disabled={loading} onClick={continueWriting}>继续写作</Button>}
          <Button variant="outline" size="sm" onClick={() => { setPreviewOpen(true); if (!previewAvailable) setWorkspaceTab(auditRecords.length ? 'audit' : 'check'); if (window.innerWidth < 1024) setMobileSheet('workspace'); }}>工作台</Button>
        </header>
        <div className="flex min-h-0 flex-1">
          <main data-testid="conversation" className="min-w-0 flex-1 lg:min-w-[480px]"><ConversationPanel
            messages={chatMessages}
            runs={runHistory}
            session={editorialSession}
            records={auditRecords}
            inputValue={chatInput}
            loading={loading}
            pipelineLoading={confirming}
            chatError={chatError}
            activeBatch={activeQuestionBatch}
            notice={questionNotice}
            onInputChange={setChatInput}
            onSend={handleChatSend}
            onStop={stopAllTasks}
            onRetry={handleChatSend}
            onOpenWorkspace={tab => { setPreviewOpen(true); setWorkspaceTab(tab); if (window.innerWidth < 1024) setMobileSheet('workspace'); }}
            onStopAction={handleStopAction}
            onQuestionSubmit={payload => { void handleChatSend(payload); }}
            onContinueWriting={continueWriting}
          /></main>
          {showWorkspace && <aside className="hidden w-[clamp(400px,36vw,440px)] shrink-0 lg:block min-[1200px]:w-[clamp(440px,36vw,480px)] min-[1440px]:w-[clamp(480px,36vw,560px)]"><WorkspacePanel
            tab={workspaceTab}
            onTab={setWorkspaceTab}
            onClose={() => { setPreviewOpen(false); setPreviewDismissed(true); }}
            session={editorialSession}
            records={auditRecords}
            busy={loading || confirming}
            generatedHtml={previewHtml}
            editorial={editorial}
            canConfirm={canConfirm}
            confirming={confirming}
            outputLocked={outputLocked}
            onConfirmFinal={confirmFinal} onRepairAudit={() => { void confirmFinal({ repair: true }); }} onWaiveAudit={() => { void confirmFinal({ waive: true }); }}
            onCopyHtml={handleCopyHtml}
            onSaveDraft={handleSaveDraft}
            onExportWord={handleExportWord}
            onFeedback={handleAuditFeedback}
            onWaiveSource={waiveSource}
            onVerify={verifyCriterion}
            onResolveDiagnostic={resolveDiagnostic}
            onSelectOutput={selectedOutput=>editorChange(s=>({...s,selectedOutput,revision:s.revision+1}))}
            onStopAction={handleStopAction}
            retryBlockedReason={retryBlockedReason}
          /></aside>}
        </div>
      </div>

      <Sheet open={mobileSheet === 'history'} onOpenChange={open => setMobileSheet(open ? 'history' : null)}>
        <SheetContent side="left" showCloseButton={false} className="w-[min(88vw,320px)] p-0 duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none">
          <SheetTitle className="sr-only">会话导航</SheetTitle>
          <div className="flex h-12 items-center border-b px-3"><Button variant="ghost" size="sm" className="h-11" onClick={() => setMobileSheet(null)}>返回对话</Button></div>
          <SessionNav sessions={sessions} currentId={session} onNew={handleNewSession} onLoad={id => { setMobileSheet(null); void handleLoadSession(id); }} onDelete={id => { void handleDeleteSession(id, { stopPropagation: () => {} } as React.MouseEvent); }} />
        </SheetContent>
      </Sheet>
      <Sheet open={mobileSheet === 'workspace' && previewOpen} onOpenChange={open => { if (!open) { setPreviewOpen(false); setPreviewDismissed(true); setMobileSheet(null); } }}>
        <SheetContent side="right" showCloseButton={false} className="h-[100dvh] !w-screen !max-w-none p-0 duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none">
          <SheetTitle className="sr-only">工作台</SheetTitle>
          <div className="flex h-12 items-center border-b px-3"><Button variant="ghost" size="sm" className="h-11" onClick={() => { setPreviewOpen(false); setPreviewDismissed(true); setMobileSheet(null); }}>返回对话</Button></div>
          <div className="h-[calc(100dvh-3rem)]"><WorkspacePanel
            tab={workspaceTab} onTab={setWorkspaceTab} onClose={() => { setPreviewOpen(false); setPreviewDismissed(true); setMobileSheet(null); }}
            session={editorialSession} records={auditRecords} busy={loading || confirming} generatedHtml={previewHtml} generatedText={previewText} editorial={editorial}
            canConfirm={canConfirm} confirming={confirming} outputLocked={outputLocked} onConfirmFinal={confirmFinal} onRepairAudit={() => { void confirmFinal({ repair: true }); }} onWaiveAudit={() => { void confirmFinal({ waive: true }); }}
            onCopyHtml={handleCopyHtml} onSaveDraft={handleSaveDraft} onExportWord={handleExportWord} onFeedback={handleAuditFeedback}
            onWaiveSource={waiveSource} onVerify={verifyCriterion} onResolveDiagnostic={resolveDiagnostic}
            onSelectOutput={selectedOutput=>editorChange(s=>({...s,selectedOutput,revision:s.revision+1}))} onStopAction={handleStopAction} retryBlockedReason={retryBlockedReason}
          /></div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={conflictOpen} onOpenChange={setConflictOpen}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>保存版本冲突</AlertDialogTitle><AlertDialogDescription>本地候选仍保留，未覆盖其它编辑的权限或任务决定。只有确认后才能放弃本地候选并重新加载。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>保留本地候选</AlertDialogCancel><AlertDialogAction className="bg-red-700 text-white" onClick={() => { setConflictOpen(false); void handleLoadSession(session, true); }}>放弃本地并重新加载</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!pendingAuditText} onOpenChange={open => { if (!open) setPendingAuditText(null); }}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>只审核这篇稿件？</AlertDialogTitle><AlertDialogDescription>Agent 将保留原文，只输出审核报告。选择后继续本流程。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel onClick={() => confirmIntent('write')}>继续写作</AlertDialogCancel><AlertDialogAction className="bg-red-700 text-white" onClick={() => confirmIntent('audit')}>只审核，不改原文</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
