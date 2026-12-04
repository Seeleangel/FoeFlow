import { createSessionPersistence } from '@/lib/generatorSessionPersistence';
import { safeArticleHtml } from '@/lib/safeArticleHtml';
import { downloadBlob } from '@/lib/browserImage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAgentRun } from '@/hooks/useAgentRun';
import { useEditorialSession } from '@/hooks/useEditorialSession';
import { AgentMessageQueue, type QueuedAgentMessage } from '@/lib/agentQueue';
import { restoreSessionSnapshot, undoLastSnapshot } from '@/lib/editorialSnapshots';
import { deferGaps } from '@/lib/editorialState';
import { currentInputKey, type EditorialHandoff, type EditorialOutcome, type EditorialSession, type SessionImageItem, type ToolResult } from '@/lib/editorialTypes';
import { editorialPreviewFields, requireConfirmedOutput, exportPublicDocumentToDocx } from '@/lib/editorialOutput';
import { planStopAction } from '@/lib/editorialStopActions';
import type { AgentRunEvent, AnswerChoice, StopAction } from '@/lib/editorialTypesV3';
import { editorialStopExplanation } from '@/lib/editorialStatus';
import {
  insertSessionImageAtBlock,
  removeSessionFigure,
  resolveDiagnosticInSession,
  toggleSessionImages,
  updateCandidateTextInSession,
  uploadSessionImage,
  verifyCriterionInSession,
  waiveSourceInSession,
  type CandidateTextPatch,
} from '@/lib/generatorDomPatch';
import { runAgentLoop } from '@/lib/agentLoop';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { AgentAnimatedIcon } from '@/components/ui/agent-animated-icon';
import { isAbortError } from '@/lib/agentRuntime';
import { getAllTemplates } from '@/lib/libraryStorage';
import { seedBuiltinArticles } from '@/lib/seedBuiltinArticles';
import { seedBuiltinTemplates } from '@/lib/seedTemplates';
import { exportToDocx } from '@/lib/wordExport';
import { saveDraft, saveConfirmedEditorialDraft } from '@/lib/draftStorage';
import { AUTO_SAVE_DEBOUNCE_MS } from '@/lib/constants';
import { track, contentHash } from '@/lib/analytics';
import { deleteBusinessSession } from '@/lib/analyticsRetention';
import { getAllAuditRecords, updateAuditFeedback } from '@/lib/auditStorage';
import { classifyAuditOnlyIntent, hasPastedArticleContent, prepareAuditOnlySession } from '@/lib/editorialAuditOnly';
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
import type { ChatMessageAttachment, ParsedAttachment } from '@/lib/fileAttachmentParser';
import type { StyleTemplate } from '@/types';
import type { AuditRecord } from '@/types';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  isHistorical?: boolean;
  attachments?: ChatMessageAttachment[];
}

function upsertRunTimelineEvent(runs: RunHistoryEntry[], runId: string, event: AgentRunEvent): RunHistoryEntry[] {
  return runs.map(run => {
    if (run.runId !== runId) return run;
    const prev = run.timeline ?? [];
    const existingIdx = prev.findIndex(e => e.seq === event.seq);
    const nextTimeline = existingIdx >= 0 ? prev.map((e, i) => (i === existingIdx ? event : e)) : [...prev, event];
    return { ...run, timeline: nextTimeline };
  });
}

function updateRunCheckpointReport(runs: RunHistoryEntry[], runId: string, next: EditorialSession): RunHistoryEntry[] {
  return runs.map(run => (run.runId === runId ? { ...run, report: next.lastRun, candidateRevision: next.candidate?.revision } : run));
}

function appendRunToolResult(runs: RunHistoryEntry[], runId: string, toolRes: ToolResult): RunHistoryEntry[] {
  return runs.map(run => (run.runId === runId ? { ...run, events: [...run.events, toolRes] } : run));
}

export default function Generator({ auditOnlyLaunch = false, activePage = true }: { auditOnlyLaunch?: boolean; activePage?: boolean }) {
  const [auditOnlyMode, setAuditOnlyMode] = useState(auditOnlyLaunch);
  const [auditRecords, setAuditRecords] = useState<AuditRecord[]>([]);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('preview');
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<'history' | 'workspace' | null>(null);
  const [runHistory, setRunHistory] = useState<RunHistoryEntry[]>([]);
  const [pendingAuditText, setPendingAuditText] = useState<string | null>(null);
  const pendingAuditAttachmentsRef = useRef<ParsedAttachment[] | undefined>(undefined);
  const [conflictOpen, setConflictOpen] = useState(false);
  const intentDecisionRef = useRef<'audit' | 'write' | null>(null);
  const panelStates = useRef(new Map<string, { open: boolean; tab: WorkspaceTab; dismissed: boolean }>());
  const [templates, setTemplates] = useState<StyleTemplate[]>([]);
  const [selectedId, setSelectedId] = useState('');
  // 仅保留创作 Agent 模式
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [generatedText, setGeneratedText] = useState('');
  const [generatedHtml, setGeneratedHtml] = useState('');
  const [generatedTitle, setGeneratedTitle] = useState('');
  const [runningSessions, setRunningSessions] = useState<Record<string, boolean>>({});
  const [completedSessions, setCompletedSessions] = useState<Record<string, boolean>>({});
  const [localLoading, setLocalLoading] = useState(false);
  const [editorial, setEditorial] = useState<EditorialHandoff>();
  const [confirming, setConfirming] = useState(false);
  const [questionNotice, setQuestionNotice] = useState('');
  const confirmationInFlight = useRef(false);
  const sessionChanging = useRef(false);
  const { begin: beginChatRun, cancel: cancelChatRun } = useAgentRun();
  const [sessions, setSessions] = useState<Array<{ id: string; title: string; updatedAt: number }>>([]);
  const [session, setSession] = useState(`generator_${Date.now()}`);
  const loading = Boolean(runningSessions[session]) || localLoading;
  const deletedSessionsRef = useRef(new Set<string>());
  const sessionControllersRef = useRef(new Map<string, AbortController>());
  const sessionWritersRef = useRef(new Map<string, ReturnType<typeof createSessionPersistence>>());
  const sessionSnapshotsRef = useRef(new Map<string, GeneratorSessionState>());
  const sessionQueuesRef = useRef(new Map<string, AgentMessageQueue>());
  const [queuedMessages, setQueuedMessages] = useState<QueuedAgentMessage[]>([]);
  const getOrCreateQueue = (id: string) => {
    const existing = sessionQueuesRef.current.get(id);
    if (existing) return existing;
    const queue = new AgentMessageQueue();
    sessionQueuesRef.current.set(id, queue);
    return queue;
  };
  useEffect(() => {
    const queue = getOrCreateQueue(session);
    setQueuedMessages(queue.snapshot());
    return queue.subscribe(setQueuedMessages);
  }, [session]);
  const runningSessionsRef = useRef(runningSessions);
  runningSessionsRef.current = runningSessions;
  const editorialState = useEditorialSession(session);
  const editorialSession = editorialState.session;
  const activeQuestionBatch = editorialSession?.activeBatchId ? editorialSession.questionBatches?.find(batch => batch.id === editorialSession.activeBatchId && batch.status === 'active') : undefined;
  const [persistenceConflict,setPersistenceConflict]=useState(false);
  const [savePending,setSavePending]=useState(false);
  const getOrCreateWriter = (id: string, base?: PersistedSessionBase) => {
    const existing = sessionWritersRef.current.get(id);
    if (existing && !base) return existing;
    const writer = createSessionPersistence(id, base, () => {
      if (sessionRef.current === id && !deletedSessionsRef.current.has(id)) {
        setPersistenceConflict(true);
        sessionControllersRef.current.get(id)?.abort();
        setRunningSessions(prev => ({ ...prev, [id]: false }));
      }
    });
    sessionWritersRef.current.set(id, writer);
    return writer;
  };
  const persistenceRef=useRef<ReturnType<typeof createSessionPersistence>|null>(null);
  persistenceRef.current = getOrCreateWriter(session);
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
        await seedBuiltinArticles().catch(() => {});

        // Preload session history snapshots
        const allSessions = await getAllGeneratorSessions();
        setSessions(allSessions.map((s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt })));
        for (const s of allSessions) {
          sessionSnapshotsRef.current.set(s.id, s.state);
          getOrCreateWriter(s.id, s.persistedBase);
        }

        // Default to a fresh new session — only select first template
        if (t.length > 0) {
          setSelectedId(t[0].id);
        }

      } catch (err) {
        console.error('[Generator] Failed to initialize:', err);
      }
    };

    init();
  }, [auditOnlyLaunch]);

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
    const currentId = sessionRef.current;
    if (deletedSessionsRef.current.has(currentId)) return;
    const writer = getOrCreateWriter(currentId);
    if (writer.hasConflict()) return;
    if (snapshot.messages.length || snapshot.generatedText || snapshot.editorialSession) {
      await writer.save(snapshot);
    }
  };

  useEffect(() => {
    if (!deletedSessionsRef.current.has(session)) {
      sessionSnapshotsRef.current.set(session, snapshot);
    }
  }, [session, snapshot]);

  useEffect(() => {
    if (!completedSessions[session]) return;
    setCompletedSessions(prev => {
      if (!prev[session]) return prev;
      const next = { ...prev };
      delete next[session];
      return next;
    });
  }, [session, completedSessions]);

  const stopAllTasks = () => {
    cancelChatRun();
    sessionControllersRef.current.get(sessionRef.current)?.abort();
    getOrCreateQueue(sessionRef.current).drainSteer();
    setRunningSessions(prev => ({ ...prev, [sessionRef.current]: false }));
    setLocalLoading(false);
  };

  const handleNewSession = async (discardLocal?: boolean | unknown) => {
    if (confirmationInFlight.current || sessionChanging.current) return;
    sessionChanging.current = true;
    try {
      cancelChatRun();
      const shouldDiscard = discardLocal === true || deletedSessionsRef.current.has(sessionRef.current);
      lastUserInputRef.current = '';
      pendingAuditAttachmentsRef.current = undefined;
      setPendingAuditText(null);
      setChatError(null);
      setLocalLoading(false);
      if (!shouldDiscard) await flushSave().catch(console.error);
      const newId = `generator_${Date.now()}`;
      persistenceRef.current = getOrCreateWriter(newId);
      setPersistenceConflict(false);
      setSavePending(false);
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

  const handleLoadSession = async (sessionId: string, discardLocal?: boolean | unknown) => {
    if (confirmationInFlight.current || sessionChanging.current) return;
    setCompletedSessions(prev => {
      if (!prev[sessionId]) return prev;
      const next = { ...prev };
      delete next[sessionId];
      return next;
    });
    const explicitDiscard = discardLocal === true && sessionId === sessionRef.current;
    const shouldDiscard = discardLocal === true || deletedSessionsRef.current.has(sessionRef.current);
    if (sessionId === sessionRef.current && !shouldDiscard) {
      return;
    }
    sessionChanging.current = true;
    try {
      cancelChatRun();
      setLocalLoading(false);
      if (!shouldDiscard) await flushSave().catch(console.error);
      if (explicitDiscard) sessionSnapshotsRef.current.delete(sessionId);
      const loaded = await loadGeneratorSession(sessionId);
      const memState = explicitDiscard ? undefined : sessionSnapshotsRef.current.get(sessionId);
      const loadedRev = loaded?.state.editorialSession?.revision ?? -1;
      const memRev = memState?.editorialSession?.revision ?? -1;
      const useMem = Boolean(
        memState && (
          !loaded ||
          runningSessionsRef.current[sessionId] ||
          memRev > loadedRev ||
          memState.messages.length > loaded.state.messages.length
        )
      );
      const resolvedState = useMem ? memState! : loaded?.state;
      if (resolvedState) {
        lastUserInputRef.current = '';
        pendingAuditAttachmentsRef.current = undefined;
        setPendingAuditText(null);
        setChatError(null);
        const writer = getOrCreateWriter(sessionId, useMem ? undefined : loaded?.persistedBase);
        persistenceRef.current = writer;
        setPersistenceConflict(writer.hasConflict());
        setSavePending(false);
        setSession(sessionId);
        setChatMessages(
          resolvedState.messages.map((m) => ({ ...m, timestamp: new Date(m.timestamp), isHistorical: true }))
        );
        setChatInput(resolvedState.chatInput);
        setGeneratedText(resolvedState.generatedText);
        setGeneratedHtml(resolvedState.generatedHtml);
        setGeneratedTitle(resolvedState.generatedTitle);
        setEditorial(resolvedState.editorial);
        setAuditOnlyMode(auditOnlyLaunch || resolvedState.editorialSession?.mode === 'audit_only');
        editorialState.restore(resolvedState.editorialSession);
        setRunHistory(resolvedState.runHistory ?? []);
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

  const handleDeleteSession = async (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (confirmationInFlight.current || runningSessionsRef.current[id]) return;
    deletedSessionsRef.current.add(id);
    sessionControllersRef.current.get(id)?.abort();
    sessionControllersRef.current.delete(id);
    sessionSnapshotsRef.current.delete(id);
    sessionWritersRef.current.delete(id);
    setRunningSessions(prev => { const next = { ...prev }; delete next[id]; return next; });
    setCompletedSessions(prev => { const next = { ...prev }; delete next[id]; return next; });
    await deleteGeneratorSession(id);
    await deleteBusinessSession(id);
    const updatedSessions = (await getAllGeneratorSessions()).filter(s => !deletedSessionsRef.current.has(s.id));
    setSessions(updatedSessions.map((s) => ({ id: s.id, title: s.title, updatedAt: s.updatedAt })));
    if (sessionRef.current === id) {
      if (updatedSessions.length > 0) {
        await handleLoadSession(updatedSessions[0].id, true);
      } else {
        await handleNewSession(true);
      }
    }
  };

  const handleNewSessionRef = useRef(handleNewSession);
  handleNewSessionRef.current = handleNewSession;
  const prevActivePageRef = useRef(activePage);
  useEffect(() => {
    const becameActive = !prevActivePageRef.current && activePage;
    prevActivePageRef.current = activePage;
    if (!becameActive) return;
    const hasRunning = Object.values(runningSessionsRef.current).some(Boolean);
    if (!hasRunning) {
      void handleNewSessionRef.current().then(() => {
        if (auditOnlyLaunch) {
          setChatMessages([{ role: 'assistant', content: '请粘贴稿件。确认后将只审核、不改动原文。', timestamp: new Date() }]);
        }
      });
    }
  }, [activePage, auditOnlyLaunch]);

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

  const createLoopHandlers = (
    targetSession: string,
    runId: string,
    getBgState: () => GeneratorSessionState,
    setBgState: (next: GeneratorSessionState) => void,
    checkpointOwner: (next: EditorialSession) => boolean,
    isCurrent: () => boolean,
    isAlive: () => boolean,
    onAuditTool?: (toolRes: ToolResult) => void,
  ) => ({
    onRunEvent: (event: AgentRunEvent) => {
      if (!isAlive()) return;
      const prevBg = getBgState();
      const nextBg = { ...prevBg, runHistory: upsertRunTimelineEvent(prevBg.runHistory ?? [], runId, event) };
      setBgState(nextBg);
      sessionSnapshotsRef.current.set(targetSession, nextBg);
      if (isCurrent()) setRunHistory(runs => upsertRunTimelineEvent(runs, runId, event));
    },
    onCheckpoint: (next: EditorialSession) => {
      if (!isAlive()) return;
      const view = editorialPreviewFields(next);
      const prevBg = getBgState();
      const nextBg: GeneratorSessionState = {
        ...prevBg,
        editorialSession: structuredClone(next),
        generatedText: view.contentText ?? prevBg.generatedText,
        generatedHtml: view.contentHtml ?? prevBg.generatedHtml,
        generatedTitle: view.title ?? prevBg.generatedTitle,
        layoutHtml: view.contentHtml ?? prevBg.layoutHtml,
        runHistory: updateRunCheckpointReport(prevBg.runHistory ?? [], runId, next),
      };
      setBgState(nextBg);
      sessionSnapshotsRef.current.set(targetSession, nextBg);
      if (isCurrent()) {
        checkpointOwner(next);
        setRunHistory(runs => updateRunCheckpointReport(runs, runId, next));
      }
    },
    onToolResult: (toolRes: ToolResult) => {
      if (!isAlive()) return;
      const prevBg = getBgState();
      const nextBg: GeneratorSessionState = {
        ...prevBg,
        runHistory: appendRunToolResult(prevBg.runHistory ?? [], runId, toolRes),
      };
      setBgState(nextBg);
      sessionSnapshotsRef.current.set(targetSession, nextBg);
      if (isCurrent()) {
        setRunHistory(runs => appendRunToolResult(runs, runId, toolRes));
      }
      if (toolRes.tool === 'audit') {
        onAuditTool?.(toolRes);
        void refreshAuditRecords(targetSession).catch(console.error);
      }
    },
  });
  const applyEditorialResult = (result: EditorialOutcome, baseMessages: ChatMessage[]) => {
    setQuestionNotice(result.type === 'question' ? result.notice ?? '' : '');
    if (result.type === 'draft') {
      setEditorial({ status: 'pending', notes: [], sources: [] });
    }
    if (result.session.lastRun?.stop) { setChatMessages(baseMessages); return; }
    const content = result.type === 'question'
      ? (result.assistantMessage?.trim() || undefined)
      : result.session.mode === 'audit_only' && result.type === 'draft'
        ? '审核完成，原文未修改。请查看审核报告。'
        : result.assistantMessage ?? (result.type === 'draft' ? undefined : editorialStopExplanation(result.session));
    if (content) setChatMessages([...baseMessages, { role: 'assistant', content, timestamp: new Date() }]);
    else setChatMessages(baseMessages);
  };

  const handleChatSend = async (overrideText?: unknown) => {
    if (sessionChanging.current || confirmationInFlight.current || loading) return;
    const directAttachments = Array.isArray(overrideText) ? overrideText as ParsedAttachment[] : undefined;
    const attachments = directAttachments ?? pendingAuditAttachmentsRef.current;
    pendingAuditAttachmentsRef.current = undefined;
    const questionPayload = overrideText && typeof overrideText === 'object' && !Array.isArray(overrideText) && 'batchId' in overrideText ? overrideText as { batchId: string; slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[]; text: string; bubbleText?: string } : undefined;
    const defaultAttachmentPrompt = (auditOnlyMode || editorialSession?.mode === 'audit_only')
      ? '请审核上传的文档/图片内容'
      : '请根据上传的文件/图片内容整理并撰写公众号推文';
    const rawText = (questionPayload?.text ?? (typeof overrideText === 'string' ? overrideText : chatInput)).trim() || (attachments?.length ? defaultAttachmentPrompt : lastUserInputRef.current);
    if (!rawText) return;
    const chatRun = beginChatRun();
    try {
      const text = rawText;
      lastUserInputRef.current = text;
      setChatError(null);

      if (!selectedTemplate) return;

      const targetSession = sessionRef.current;
      const initialMessages = chatMessages;
      const initialSnapshot = snapshot;
      const initialRunHistory = runHistory;
      const intentDecision = intentDecisionRef.current;
      intentDecisionRef.current = null;
      let auditOnly = intentDecision ? intentDecision === 'audit' : auditOnlyMode || editorialSession?.mode === 'audit_only';
      if (auditOnly && /退出纯审核|继续写作|请(?:帮我)?改写|直接改写|重写|修改成/.test(text) && !/不要改写|别改写/.test(text)) {
        continueWriting();
        auditOnly = false;
      }
      if (!auditOnly && !questionPayload && !intentDecision && (!editorialState.getCurrent()?.candidate || hasPastedArticleContent(text))) {
        setLocalLoading(true);
        try {
          const detected = await classifyAuditOnlyIntent(text, chatRun.signal);
          if (!chatRun.isCurrent() || sessionRef.current !== targetSession) return;
          if (detected) {
            pendingAuditAttachmentsRef.current = attachments;
            setPendingAuditText(text);
            return;
          }
        } catch (error) {
          if (isAbortError(error)) throw error;
          showToast('无法确认审核意图，请明确说明“只审核、不改动原文”后重试。', 'error');
          return;
        } finally {
          if (chatRun.isCurrent()) setLocalLoading(false);
        }
      }
      if (sessionRef.current !== targetSession) return;
      void track('content_submitted', { flow: auditOnly ? 'audit' : 'write', inputType: 'text', inputHash: contentHash(text), charCount: text.length, sessionId: targetSession }).catch(console.error);
      const latestMessage = initialMessages[initialMessages.length - 1];
      const retrying = !chatInput.trim() && !attachments?.length && latestMessage?.role === 'user' && latestMessage.content === text;
      const chatAttachments: ChatMessageAttachment[] | undefined = attachments?.length
        ? attachments.map(a => ({ id: a.id, name: a.name, kind: a.kind, mimeType: a.mimeType, charCount: a.charCount }))
        : undefined;
      const newUserMessage: ChatMessage = {
        role: 'user',
        content: questionPayload?.bubbleText?.trim() || text,
        timestamp: new Date(),
        ...(chatAttachments ? { attachments: chatAttachments } : {}),
      };
      const newMessages = retrying ? initialMessages : [...initialMessages, newUserMessage];
      setChatMessages(newMessages);
      setChatInput('');
      const writer = getOrCreateWriter(targetSession);
      sessionControllersRef.current.get(targetSession)?.abort();
      const controller = new AbortController();
      sessionControllersRef.current.set(targetSession, controller);
      setRunningSessions(prev => ({ ...prev, [targetSession]: true }));
      setCompletedSessions(prev => {
        if (!prev[targetSession]) return prev;
        const next = { ...prev };
        delete next[targetSession];
        return next;
      });
      setSessions(prev => prev.some(s => s.id === targetSession) ? prev : [{ id: targetSession, title: snapshot.generatedTitle || text.slice(0, 18) || '未命名生成', updatedAt: Date.now() }, ...prev]);
      const isCurrent = () => !controller.signal.aborted && !writer.hasConflict() && sessionRef.current === targetSession;
      const isAlive = () => !controller.signal.aborted && !writer.hasConflict() && !deletedSessionsRef.current.has(targetSession);

      try {
        const messageId = 'message-' + (retrying ? latestMessage.timestamp : newUserMessage.timestamp).getTime() + '-' + newMessages.length;
        const appended = editorialState.appendMessage(
          text,
          messageId,
          questionPayload
            ? { replyToBatchId: questionPayload.batchId, slots: questionPayload.slots }
            : attachments?.length
              ? { attachments }
              : undefined,
        );
        const uploadedDocBody = attachments
          ?.filter(a => a.kind === 'document' && a.textContent?.trim())
          .map(a => a.textContent!.trim())
          .join('\n\n');
        if (auditOnly && (appended.mode !== 'audit_only' || Boolean(uploadedDocBody))) {
          const auditPrepared = structuredClone(appended);
          prepareAuditOnlySession(auditPrepared, uploadedDocBody || text);
          auditPrepared.revision++;
          editorialState.restore(auditPrepared);
        }
        const owner = editorialState.begin();
        const runStartIso = new Date(Math.max(Date.now(), newUserMessage.timestamp.getTime() + 1)).toISOString();
        const initialRunEntry: RunHistoryEntry = {
          runId: owner.runId,
          events: [],
          timeline: [],
          candidateRevision: owner.session.candidate?.revision,
          report: { runId: owner.runId, startedAt: runStartIso, endedAt: runStartIso, outcome: 'needs_editor', modelCalls: [], agentDiagnostics: [] },
        };
        setRunHistory(current => [...current, initialRunEntry]);
        let bgState: GeneratorSessionState = {
          ...initialSnapshot,
          messages: newMessages.map(m => ({ ...m, timestamp: m.timestamp.toISOString() })),
          chatInput: '',
          editorialSession: structuredClone(owner.session),
          runHistory: [...initialRunHistory, initialRunEntry],
        };
        sessionSnapshotsRef.current.set(targetSession, bgState);
        const loopHandlers = createLoopHandlers(
          targetSession,
          owner.runId,
          () => bgState,
          nextBg => { bgState = nextBg; },
          next => {
            if (owner.checkpoint(next)) return true;
            if (sessionRef.current === targetSession && next.sessionId === targetSession && next.revision > (editorialState.getCurrent()?.revision ?? -1)) {
              editorialState.restore(next);
              return true;
            }
            return false;
          },
          isCurrent,
          isAlive,
        );
        const queue = getOrCreateQueue(targetSession);
        const result = await runAgentLoop({
          session: owner.session, runId: owner.runId, workflow: 'authoring',
          template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
          chatHistory: initialMessages.slice(0, retrying ? -1 : undefined).slice(-8).map(m => ({ role: m.role, content: m.content })),
          signal: controller.signal, isCurrent,
          drainSteering: () => queue.drainSteer(),
          ...loopHandlers,
        });
        if (!isAlive()) return;
        const view = editorialPreviewFields(result.session);
        const bgContent = result.session.lastRun?.stop
          ? undefined
          : result.type === 'question'
            ? (result.assistantMessage?.trim() || undefined)
            : result.session.mode === 'audit_only' && result.type === 'draft'
              ? '审核完成，原文未修改。请查看审核报告。'
              : result.assistantMessage ?? (result.type === 'draft' ? undefined : editorialStopExplanation(result.session));
        const finalMessages = bgContent
          ? [...newMessages, { role: 'assistant' as const, content: bgContent, timestamp: new Date() }]
          : newMessages;
        bgState = {
          ...bgState,
          messages: finalMessages.map(m => ({ ...m, timestamp: m.timestamp.toISOString() })),
          editorialSession: structuredClone(result.session),
          generatedText: view.contentText ?? bgState.generatedText,
          generatedHtml: view.contentHtml ?? bgState.generatedHtml,
          generatedTitle: view.title ?? bgState.generatedTitle,
          layoutHtml: view.contentHtml ?? bgState.layoutHtml,
          editorial: result.type === 'draft' ? { status: 'pending', notes: [], sources: [] } : bgState.editorial,
          runHistory: (bgState.runHistory ?? []).map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run),
        };
        sessionSnapshotsRef.current.set(targetSession, bgState);
        setSessions(prev => [
          { id: targetSession, title: bgState.generatedTitle || text.slice(0, 18) || '未命名生成', updatedAt: Date.now() },
          ...prev.filter(item => item.id !== targetSession),
        ]);
        if (isCurrent()) {
          setCompletedSessions(prev => {
            if (!prev[targetSession]) return prev;
            const next = { ...prev };
            delete next[targetSession];
            return next;
          });
          if (!owner.checkpoint(result.session)) {
            editorialState.restore(result.session);
          }
          setRunHistory(current => current.map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run));
          applyEditorialResult(result, newMessages);
          void writer.save(bgState).catch(console.error);
        } else {
          setCompletedSessions(prev => ({ ...prev, [targetSession]: true }));
          await writer.save(bgState).catch(console.error);
        }
      } catch (err) {
        if (!isAlive() || isAbortError(err)) return;
        if (isCurrent()) setChatError(err instanceof Error ? err.message : 'Agent 暂未完成，请重试。');
      } finally {
        if (sessionControllersRef.current.get(targetSession) === controller) {
          sessionControllersRef.current.delete(targetSession);
          setRunningSessions(prev => ({ ...prev, [targetSession]: false }));
          if (!controller.signal.aborted && isCurrent()) {
            const nextFollowUp = getOrCreateQueue(targetSession).shiftFollowUp();
            if (nextFollowUp) {
              window.setTimeout(() => { void handleChatSendRef.current(nextFollowUp); }, 0);
            }
          }
        }
      }
      return;

    } finally {
      if (chatRun.isCurrent()) { setLocalLoading(false); chatRun.finish(); }
    }
  };

  /** Retry from persisted session state. Never reuses the chat path or adds evidence/user bubbles. */
  const handleRetryRun = async () => {
    if (sessionChanging.current || confirmationInFlight.current || loading) return;
    const current = editorialState.getCurrent();
    if (!current || !selectedTemplate || persistenceConflict || current.phase === 'confirmed') return;
    const chatRun = beginChatRun();
    setChatError(null);
    const targetSession = sessionRef.current;
    const writer = getOrCreateWriter(targetSession);
    sessionControllersRef.current.get(targetSession)?.abort();
    const controller = new AbortController();
    sessionControllersRef.current.set(targetSession, controller);
    setRunningSessions(prev => ({ ...prev, [targetSession]: true }));
    setCompletedSessions(prev => {
      if (!prev[targetSession]) return prev;
      const next = { ...prev };
      delete next[targetSession];
      return next;
    });
    const isCurrent = () => !controller.signal.aborted && !writer.hasConflict() && sessionRef.current === targetSession;
    const isAlive = () => !controller.signal.aborted && !writer.hasConflict() && !deletedSessionsRef.current.has(targetSession);
    try {
      const owner = editorialState.begin();
      const retryStartIso = new Date().toISOString();
      const retryEntry: RunHistoryEntry = {
        runId: owner.runId,
        events: [],
        timeline: [],
        candidateRevision: owner.session.candidate?.revision,
        report: { runId: owner.runId, startedAt: retryStartIso, endedAt: retryStartIso, outcome: 'needs_editor', modelCalls: [], agentDiagnostics: [] },
      };
      setRunHistory(current => current.some(run => run.runId === owner.runId) ? current : [...current, retryEntry]);
      let bgState: GeneratorSessionState = {
        ...(sessionSnapshotsRef.current.get(targetSession) ?? snapshot),
        editorialSession: structuredClone(owner.session),
        runHistory: runHistory.some(run => run.runId === owner.runId) ? runHistory : [...runHistory, retryEntry],
      };
      sessionSnapshotsRef.current.set(targetSession, bgState);
      const retryHandlers = createLoopHandlers(
        targetSession,
        owner.runId,
        () => bgState,
        nextBg => { bgState = nextBg; },
        next => {
          if (owner.checkpoint(next)) return true;
          if (sessionRef.current === targetSession && next.sessionId === targetSession && next.revision > (editorialState.getCurrent()?.revision ?? -1)) {
            editorialState.restore(next);
            return true;
          }
          return false;
        },
        isCurrent,
        isAlive,
      );
      const retryQueue = getOrCreateQueue(targetSession);
      const result = await runAgentLoop({
        session: owner.session, runId: owner.runId, workflow: 'authoring',
        template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
        chatHistory: chatMessagesRef.current.slice(-8).map(m => ({ role: m.role, content: m.content })),
        signal: controller.signal, isCurrent,
        drainSteering: () => retryQueue.drainSteer(),
        ...retryHandlers,
        resumeFromStop: true,
      });
      if (!isAlive()) return;
      const view = editorialPreviewFields(result.session);
      bgState = {
        ...bgState,
        editorialSession: structuredClone(result.session),
        generatedText: view.contentText ?? bgState.generatedText,
        generatedHtml: view.contentHtml ?? bgState.generatedHtml,
        generatedTitle: view.title ?? bgState.generatedTitle,
        layoutHtml: view.contentHtml ?? bgState.layoutHtml,
        runHistory: (bgState.runHistory ?? []).map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run),
      };
      sessionSnapshotsRef.current.set(targetSession, bgState);
      if (isCurrent()) {
        setCompletedSessions(prev => {
          if (!prev[targetSession]) return prev;
          const next = { ...prev };
          delete next[targetSession];
          return next;
        });
        if (!owner.checkpoint(result.session)) {
          editorialState.restore(result.session);
        }
        setRunHistory(current => current.map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run));
        applyEditorialResult(result, chatMessagesRef.current);
        void writer.save(bgState).catch(console.error);
      } else {
        setCompletedSessions(prev => ({ ...prev, [targetSession]: true }));
        await writer.save(bgState).catch(console.error);
      }
    } catch (err) {
      if (!isAlive() || isAbortError(err)) return;
      if (isCurrent()) setChatError(err instanceof Error ? err.message : 'Agent 暂未完成，请重试。');
    } finally {
      if (sessionControllersRef.current.get(targetSession) === controller) {
        sessionControllersRef.current.delete(targetSession);
        setRunningSessions(prev => ({ ...prev, [targetSession]: false }));
        if (!controller.signal.aborted && isCurrent()) {
          const nextFollowUp = getOrCreateQueue(targetSession).shiftFollowUp();
          if (nextFollowUp) {
            window.setTimeout(() => { void handleChatSendRef.current(nextFollowUp); }, 0);
          }
        }
      }
      if (chatRun.isCurrent()) chatRun.finish();
    }
  };
  const handleChatSendRef = useRef(handleChatSend);
  handleChatSendRef.current = handleChatSend;

  useEffect(() => {
    if (!snapshot.messages.length && !snapshot.generatedText && !snapshot.editorialSession) return;
    if (deletedSessionsRef.current.has(session)) return;
    const writer = getOrCreateWriter(session);
    if (writer.hasConflict()) return;
    setSavePending(true);
    const timer = setTimeout(() => {
      if (confirmationInFlight.current || deletedSessionsRef.current.has(session) || writer.hasConflict()) return;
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
    const id = sessionRef.current;
    if (!confirmationInFlight.current && !deletedSessionsRef.current.has(id) && (latest.messages.length || latest.generatedText)) {
      getOrCreateWriter(id).save(latest).catch(console.error);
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
      setRunningSessions(prev => ({ ...prev, [target]: true }));
      const owner = editorialState.begin();
      const deliveryStartIso = new Date().toISOString();
      setRunHistory(runs => [
        ...runs,
        {
          runId: owner.runId,
          events: [],
          timeline: [],
          candidateRevision: owner.session.candidate?.revision,
          report: { runId: owner.runId, startedAt: deliveryStartIso, endedAt: deliveryStartIso, outcome: 'needs_editor', modelCalls: [], agentDiagnostics: [] },
        },
      ]);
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
      let deliveryBgState: GeneratorSessionState = {
        ...(sessionSnapshotsRef.current.get(target) ?? snapshot),
        editorialSession: structuredClone(owner.session),
      };
      const deliveryHandlers = createLoopHandlers(
        target,
        owner.runId,
        () => deliveryBgState,
        nextBg => { deliveryBgState = nextBg; },
        next => owner.checkpoint(next),
        isCurrent,
        isCurrent,
        tool => {
          deliveryHadHigh = deliveryHadHigh || Boolean(tool.audit?.issues.some(issue => issue.severity === 'high'));
        },
      );
      const result = await runAgentLoop({
        session: owner.session, runId: owner.runId, workflow: 'delivery', auditSeed,
        ...(choice.waive ? { auditWaiver: { reason: '编辑明确选择人工豁免高危审核问题，并继续确认交付。', contentHash: owner.session.candidate?.contentHash } } : {}),
        template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
        signal: chatRun.signal, isCurrent,
        ...deliveryHandlers,
      });
      if (!isCurrent()) return;
      owner.checkpoint(result.session);
      setRunHistory(runs => runs.map(run => run.runId === owner.runId ? { ...run, report: result.session.lastRun, candidateRevision: result.session.candidate?.revision } : run));
      if (result.type === 'draft' && result.session.layout && result.session.phase === 'pending_confirmation') {
        const view = editorialPreviewFields(result.session);
        const conclusionText = result.assistantMessage?.trim() || (
          choice.repair
            ? `已完成问题修复，并通过审核复检、交付检查与秀米排版。当前成稿（第 ${result.session.candidate?.revision ?? 1} 版）已确认，可在右侧预览、复制 HTML 或导出 Word。`
            : `已完成交付检查与秀米排版，当前成稿（第 ${result.session.candidate?.revision ?? 1} 版）已确认，可在右侧预览、复制 HTML 或导出 Word。`
        );
        const replyTime = new Date(Math.max(Date.now(), Date.parse(result.session.lastRun?.startedAt ?? deliveryStartIso) + 1));
        const nextChatMessages = [...chatMessagesRef.current, { role: 'assistant' as const, content: conclusionText, timestamp: replyTime }];
        setChatMessages(nextChatMessages);
        const persisted = {
          ...flushRef.current,
          messages: nextChatMessages.map(m => ({ ...m, timestamp: m.timestamp.toISOString() })),
          editorialSession: result.session,
          generatedText: view.contentText,
          generatedHtml: view.contentHtml,
          layoutHtml: view.contentHtml,
        };
        await writer.save(persisted);
        const applied = await editorialState.confirm(async (next, expected) => { await writer.confirm(persisted, next, expected); });
        if (applied) {
          const confirmed = editorialState.getCurrent()!;
          void track('editor_confirmed', { contentHash: confirmed.candidate?.contentHash ?? currentInputKey(confirmed).contentHash, sessionId: confirmed.sessionId }).catch(console.error);
          flushRef.current = { ...persisted, editorialSession: confirmed }; setEditorial({ status: 'confirmed', notes: [], sources: [] }); showToast('已确认成稿', 'success');
        }
      } else {
        const fields = editorialPreviewFields(result.session);
        const persisted = {
          ...flushRef.current,
          editorialSession: result.session,
          ...(fields.contentHtml ? { generatedHtml: fields.contentHtml } : {}),
          ...(fields.contentText ? { generatedText: fields.contentText } : {}),
          ...(fields.title ? { generatedTitle: fields.title } : {}),
        };
        await writer.save(persisted);
        flushRef.current = persisted;
        const high = deliveryHadHigh;
        setChatMessages(messages => [...messages, { role: 'assistant', content: result.assistantMessage || (high ? '审核发现高危问题。请选择「让 Agent 修复」或「我仍要确认（人工豁免）」。' : editorialStopExplanation(result.session)), timestamp: new Date() }]);
      }
    } catch { showToast('成稿确认未保存或版本已变化，请重试。', 'error'); }
    finally { confirmationInFlight.current = false; setConfirming(false); setRunningSessions(prev => ({ ...prev, [target]: false })); chatRun.finish(); }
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

  const editorChange = (change: (s: EditorialSession) => EditorialSession) => {
    const current = editorialState.getCurrent();
    if (!current || loading || confirming) return;
    editorialState.restore(change(structuredClone(current)));
  };
  const waiveSource = (id: string) => editorChange(s => waiveSourceInSession(s, id));
  const resolveDiagnostic = (owner: string) => editorChange(s => resolveDiagnosticInSession(s, owner));
  const verifyCriterion = (id: string) => editorChange(s => verifyCriterionInSession(s, id));
  const handleToggleImages = (include: boolean) => editorChange(s => toggleSessionImages(s, include));
  const handleUploadImage = (dataUrl: string, caption: string) => editorChange(s => uploadSessionImage(s, dataUrl, caption));
  const handleAddSessionImage = (image: SessionImageItem) => editorChange(s => ({
    ...s,
    sessionImages: [...(s.sessionImages ?? []), image],
    revision: s.revision + 1,
  }));
  const handleDeleteSessionImage = (imageId: string) => editorChange(s => ({
    ...s,
    sessionImages: (s.sessionImages ?? []).filter(img => img.id !== imageId),
    revision: s.revision + 1,
  }));
  const handleUpdateSessionImageCaption = (imageId: string, caption: string) => editorChange(s => ({
    ...s,
    sessionImages: (s.sessionImages ?? []).map(img => img.id === imageId ? { ...img, caption } : img),
    revision: s.revision + 1,
  }));
  const handleInsertImageAtBlock = (image: SessionImageItem, afterBlockId: string, replaceFigureIndex?: number) =>
    editorChange(s => insertSessionImageAtBlock(s, image, afterBlockId, replaceFigureIndex));
  const handleRemoveFigure = (figureIndex: number) => editorChange(s => removeSessionFigure(s, figureIndex));
  const handleUpdateCandidateText = (patch: CandidateTextPatch) => editorChange(s => updateCandidateTextInSession(s, patch));
  const handleUndoSnapshot = () => editorChange(s => undoLastSnapshot(s));
  const handleRestoreSnapshot = (snapshotId: string) => editorChange(s => restoreSessionSnapshot(s, snapshotId));
  const handleSteer = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    getOrCreateQueue(sessionRef.current).enqueue('steer', clean);
    setChatInput('');
    showToast('已加入纠偏指令，将在当前步骤完成后注入', 'success');
  };
  const handleFollowUp = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    getOrCreateQueue(sessionRef.current).enqueue('followUp', clean);
    setChatInput('');
    showToast('已加入排队，将在本轮完成后自动执行', 'success');
  };
  const handleRemoveQueued = (id: string) => {
    getOrCreateQueue(sessionRef.current).remove(id);
  };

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

  const handleCopyHtml = async () => {
    if (outputLocked) return;
    const html = editorialState.getCurrent() ? requireConfirmedOutput(editorialState.getCurrent()!).layout.html : safeArticleHtml(generatedHtml);
    const plainText = editorialState.getCurrent()?.candidate?.bodyMarkdown || generatedText || html;
    const trackAndToast = () => {
      void track('html_copied', { contentHash: contentHash(html), sessionId: editorialState.getCurrent()?.sessionId ?? session }).catch(console.error);
      showToast('已复制富文本与 HTML（可直接粘贴至公众号/秀米）', 'success');
    };
    try {
      if (typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function') {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([plainText], { type: 'text/plain' }),
          }),
        ]);
        trackAndToast();
        return;
      }
      await navigator.clipboard.writeText(html);
      trackAndToast();
    } catch {
      try {
        await navigator.clipboard.writeText(html);
        trackAndToast();
      } catch {
        showToast('无法访问剪贴板，请检查浏览器权限', 'error');
      }
    }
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

  const navSessions = useMemo(
    () => sessions.map(s => {
      let status: 'running' | 'completed' | 'idle' = 'idle';
      if (runningSessions[s.id]) {
        status = 'running';
      } else if (s.id !== session && completedSessions[s.id]) {
        status = 'completed';
      }
      return { ...s, status };
    }),
    [sessions, session, runningSessions, completedSessions]
  );

  let saveStatusLabel = '已保存';
  let saveStatusDotClass = 'bg-green-500';
  let saveStatusPillClass = 'bg-stone-100 text-stone-500';
  if (persistenceConflict) {
    saveStatusLabel = '保存失败';
    saveStatusDotClass = 'bg-red-500';
    saveStatusPillClass = 'bg-red-50 text-red-700';
  } else if (savePending) {
    saveStatusLabel = '保存中';
    saveStatusDotClass = 'bg-amber-500 animate-pulse motion-reduce:animate-none';
    saveStatusPillClass = 'bg-stone-100 text-stone-600';
  }

  return (
    <div className="flex h-full min-h-0 bg-stone-50 text-stone-900">
      <aside className="hidden w-[232px] shrink-0 border-r border-stone-200 min-[1200px]:flex min-[1440px]:w-[264px]"><SessionNav sessions={navSessions} currentId={session} onNew={handleNewSession} onLoad={handleLoadSession} onDelete={id => { void handleDeleteSession(id, { stopPropagation: () => {} } as React.MouseEvent); }} /></aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-stone-200/80 bg-white px-4">
          <Button variant="ghost" size="sm" className="min-[1200px]:hidden" aria-label="打开会话导航" onClick={() => setMobileSheet('history')}>菜单</Button>
          <AgentAnimatedIcon variant="header" active={loading || confirming} className="hidden sm:flex" />
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <p className="truncate text-sm font-semibold text-stone-900" title={editorialSession?.candidate?.title || generatedTitle || '新创作'}>{editorialSession?.candidate?.title || generatedTitle || '新创作'}</p>
            <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium transition-colors duration-200 ${saveStatusPillClass}`}>
              <span className={`size-1.5 rounded-full transition-colors duration-200 ${saveStatusDotClass}`} aria-hidden="true" />
              {saveStatusLabel}
            </span>
          </div>
          {(auditOnlyMode || editorialSession?.mode === 'audit_only') && (
            <div className="flex shrink-0 items-center gap-2">
              <Badge variant="outline" className="hidden sm:inline-flex">纯审核 · 不修改原文</Badge>
              <Button variant="outline" size="sm" disabled={loading} onClick={continueWriting}>继续写作</Button>
            </div>
          )}
          <Button variant="outline" size="sm" onClick={() => { setPreviewOpen(true); if (previewAvailable || editorialSession?.candidate) setWorkspaceTab('preview'); else setWorkspaceTab(auditRecords.length ? 'audit' : 'check'); if (window.innerWidth < 1024) setMobileSheet('workspace'); }}>工作台</Button>
        </header>
        <div className="flex min-h-0 flex-1">
          <main data-testid="conversation" className="min-w-0 flex-1 lg:min-w-[480px]"><ConversationPanel
            sessionId={session}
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
            queuedMessages={queuedMessages}
            onSteer={handleSteer}
            onFollowUp={handleFollowUp}
            onRemoveQueued={handleRemoveQueued}
          /></main>
          {showWorkspace && <aside className="motion-panel-enter [--panel-enter-x:12px] [--panel-enter-y:0px] hidden w-[clamp(400px,36vw,440px)] shrink-0 lg:block min-[1200px]:w-[clamp(440px,36vw,480px)] min-[1440px]:w-[clamp(480px,36vw,560px)]"><WorkspacePanel
            tab={workspaceTab}
            onTab={setWorkspaceTab}
            onClose={() => { setPreviewOpen(false); setPreviewDismissed(true); }}
            session={editorialSession}
            records={auditRecords}
            busy={loading || confirming}
            generatedHtml={previewHtml}
            generatedText={previewText}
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
            onSelectOutput={selectedOutput => { editorChange(s => ({ ...s, selectedOutput, revision: s.revision + 1 })); setWorkspaceTab('preview'); }}
            onToggleImages={handleToggleImages}
            onUploadImage={handleUploadImage}
            onUpdateCandidateText={handleUpdateCandidateText}
            onInsertImageAtBlock={handleInsertImageAtBlock}
            onRemoveFigure={handleRemoveFigure}
            onAddSessionImage={handleAddSessionImage}
            onDeleteSessionImage={handleDeleteSessionImage}
            onUpdateSessionImageCaption={handleUpdateSessionImageCaption}
            onUndoSnapshot={handleUndoSnapshot}
            onRestoreSnapshot={handleRestoreSnapshot}
            onStopAction={handleStopAction}
            retryBlockedReason={retryBlockedReason}
          /></aside>}
        </div>
      </div>

      <Sheet open={mobileSheet === 'history'} onOpenChange={open => setMobileSheet(open ? 'history' : null)}>
        <SheetContent side="left" showCloseButton={false} className="w-[min(88vw,320px)] p-0 duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none">
          <SheetTitle className="sr-only">会话导航</SheetTitle>
          <div className="flex h-12 items-center border-b px-3"><Button variant="ghost" size="sm" className="h-11" onClick={() => setMobileSheet(null)}>返回对话</Button></div>
          <SessionNav sessions={navSessions} currentId={session} onNew={handleNewSession} onLoad={id => { setMobileSheet(null); void handleLoadSession(id); }} onDelete={id => { void handleDeleteSession(id, { stopPropagation: () => {} } as React.MouseEvent); }} />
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
            onSelectOutput={selectedOutput => { editorChange(s => ({ ...s, selectedOutput, revision: s.revision + 1 })); setWorkspaceTab('preview'); }} onToggleImages={handleToggleImages} onUploadImage={handleUploadImage} onUpdateCandidateText={handleUpdateCandidateText} onInsertImageAtBlock={handleInsertImageAtBlock} onRemoveFigure={handleRemoveFigure} onAddSessionImage={handleAddSessionImage} onDeleteSessionImage={handleDeleteSessionImage} onUpdateSessionImageCaption={handleUpdateSessionImageCaption} onUndoSnapshot={handleUndoSnapshot} onRestoreSnapshot={handleRestoreSnapshot} onStopAction={handleStopAction} retryBlockedReason={retryBlockedReason}
          /></div>
        </SheetContent>
      </Sheet>

      <AlertDialog open={conflictOpen} onOpenChange={setConflictOpen}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>保存版本冲突</AlertDialogTitle><AlertDialogDescription>本地候选仍保留，未覆盖其它编辑的权限或任务决定。只有确认后才能放弃本地候选并重新加载。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>保留本地候选</AlertDialogCancel><AlertDialogAction className="bg-red-700 text-white" onClick={() => { setConflictOpen(false); void handleLoadSession(session, true); }}>放弃本地并重新加载</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!pendingAuditText} onOpenChange={open => { if (!open) { setPendingAuditText(null); if (!intentDecisionRef.current) pendingAuditAttachmentsRef.current = undefined; } }}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>只审核这篇稿件？</AlertDialogTitle><AlertDialogDescription>Agent 将保留原文，只输出审核报告。选择后继续本流程。</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel onClick={() => confirmIntent('write')}>继续写作</AlertDialogCancel><AlertDialogAction className="bg-red-700 text-white" onClick={() => confirmIntent('audit')}>只审核，不改原文</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
