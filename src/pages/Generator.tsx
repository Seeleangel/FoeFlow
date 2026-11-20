import { createSessionPersistence } from '@/lib/generatorSessionPersistence';
import { applyEditorVerification } from '@/lib/editorialControls';
import { isWebApp } from '@/lib/platform';
import { safeArticleHtml } from '@/lib/safeArticleHtml';
import { downloadBlob } from '@/lib/browserImage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAgentRun } from '@/hooks/useAgentRun';
import { useEditorialSession } from '@/hooks/useEditorialSession';
import { assertConfirmable, deferGaps } from '@/lib/editorialState';
import { currentInputKey, hashText, type EditorialOutcome, type EditorialSession } from '@/lib/editorialTypes';
import { editorialPreviewFields, requireConfirmedOutput, exportPublicDocumentToDocx } from '@/lib/editorialOutput';
import { formatQuestionBubble } from '@/lib/editorialGaps';
import { planStopAction } from '@/lib/editorialStopActions';
import type { AnswerChoice, StopAction } from '@/lib/editorialTypesV3';
import { resolveEditorDiagnostic } from '@/lib/editorialFacts';
import { applyEditorTaskPatch } from '@/lib/editorialTask';
import { editorialStopExplanation } from '@/lib/editorialStatus';
import { runEditorialAgent, type EditorialHandoff } from '@/lib/editorialAgent';
import { Button } from '@/components/ui/button';
import { isAbortError } from '@/lib/agentRuntime';
import { getAllTemplates } from '@/lib/libraryStorage';
import { seedBuiltinTemplates } from '@/lib/seedTemplates';
import { buildHtmlArticle } from '@/lib/htmlBuilder';
import { exportToDocx } from '@/lib/wordExport';
import { getDefaultTheme } from '@/lib/themeLoader';
import { saveDraft, saveConfirmedEditorialDraft } from '@/lib/draftStorage';
import { AUTO_SAVE_DEBOUNCE_MS } from '@/lib/constants';
import { track, contentHash } from '@/lib/analytics';
import { deleteBusinessSession } from '@/lib/analyticsRetention';
import { getAllAuditRecords, updateAuditFeedback } from '@/lib/auditStorage';
import { classifyAuditOnlyIntent, prepareAuditOnlySession } from '@/lib/editorialAuditOnly';
import { showToast } from '@/components/ui/toaster';
import ChatPanel from '@/components/generator/ChatPanel';
import AgentStreamPanel from '@/components/generator/AgentStreamPanel';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import PreviewPanel from '@/components/generator/PreviewPanel';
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
  const [editorialProgress, setEditorialProgress] = useState('');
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
  const makePersistence=(id:string,base?:PersistedSessionBase)=>createSessionPersistence(id,base,()=>{setPersistenceConflict(true);cancelChatRun();setLoading(false);});
  const persistenceRef=useRef<ReturnType<typeof createSessionPersistence>|null>(null);
  if(!persistenceRef.current)persistenceRef.current=makePersistence(session);
  const loadSessionOnMount=useRef<((id:string)=>Promise<void>)|undefined>(undefined);
  const [showHistory, setShowHistory] = useState(false);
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
  const chatScrollRef = useRef<HTMLDivElement>(null);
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

  useEffect(() => {
    // Scroll to bottom on new messages
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, loading]);

  const agentView=editorialSession ? editorialPreviewFields(editorialSession) : undefined;
  const snapshot = useMemo<GeneratorSessionState>(() => {
    const agentView=editorialSession ? editorialPreviewFields(editorialSession) : undefined;
    return ({
    messages: chatMessages.map((message) => ({ ...message, timestamp: message.timestamp.toISOString() })),
    chatInput, generatedText:agentView?.contentText ?? generatedText, generatedHtml:agentView?.contentHtml ?? generatedHtml, generatedTitle:agentView?.title ?? generatedTitle, layoutHtml:agentView?.contentHtml ?? generatedHtml,
    layoutStrategyJson: '', styleSpecJson: '', selectedDirectionJson: '',
    selectedTemplateId: selectedId,
    editorial, editorialSession,
  }); }, [chatMessages, chatInput, generatedText, generatedHtml, generatedTitle, selectedId, editorial, editorialSession]);

  const flushSave = async () => {
    if (snapshot.messages.length || snapshot.generatedText || snapshot.editorialSession) await persistenceRef.current!.save(snapshot);
  };

  const stopAllTasks = () => {
    cancelChatRun();
    setLoading(false); setEditorialProgress('');
  };

  const handleNewSession = async () => {
    if (confirmationInFlight.current || sessionChanging.current) return;
    sessionChanging.current = true;
    try {
      stopAllTasks();
      lastUserInputRef.current = '';
      setChatError(null);
      await flushSave();
      const newId = `generator_${Date.now()}`;
      persistenceRef.current=makePersistence(newId);setPersistenceConflict(false);
      setSession(newId);
      setChatMessages([]);
      setChatInput('');
      setGeneratedText('');
      setGeneratedHtml('');
      setGeneratedTitle('');
      setEditorial(undefined);
      setAuditOnlyMode(auditOnlyLaunch);
      setAuditRecords([]);
      editorialState.restore(undefined);
      setShowHistory(false);
    } catch { showToast('会话未保存，本地候选仍保留；请处理版本冲突或重试。','error'); } finally {
      sessionChanging.current = false;
    }
  };

  const handleLoadSession = async (sessionId: string, discardLocal=false) => {
    if (confirmationInFlight.current || sessionChanging.current) return;
    if (sessionId === sessionRef.current && !discardLocal) {
      setShowHistory(false);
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
        persistenceRef.current=makePersistence(sessionId,loaded.persistedBase);setPersistenceConflict(false);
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
      }
      setShowHistory(false);
    } catch { showToast('会话未保存，本地候选仍保留；请处理版本冲突或重试。','error'); } finally {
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
    setChatMessages([...baseMessages, { role: 'assistant', content, timestamp: new Date() }]);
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

      let auditOnly = auditOnlyMode || editorialSession?.mode === 'audit_only';
      if (auditOnly && /退出纯审核|继续写作|请(?:帮我)?改写|直接改写|重写|修改成/.test(text) && !/不要改写|别改写/.test(text)) {
        continueWriting();
        auditOnly = false;
      }
      if (!auditOnly && !questionPayload) {
        setLoading(true);
        try {
          const detected = await classifyAuditOnlyIntent(text, chatRun.signal);
          if (!chatRun.isCurrent()) return;
          if (detected && window.confirm('识别为纯审核。确认只审核、不改动原文吗？')) {
            auditOnly = true;
            setAuditOnlyMode(true);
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
          if (auditOnly && owner.session.mode !== 'audit_only') prepareAuditOnlySession(owner.session, text);
          const targetSession = sessionRef.current,writer=persistenceRef.current!;
          const isCurrent = () => chatRun.isCurrent() && owner.isCurrent() && persistenceRef.current===writer && !writer.hasConflict() && sessionRef.current === targetSession;
          const result = await runEditorialAgent({
            session: owner.session, runId: owner.runId,
            template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
            signal: chatRun.signal, isCurrent,
            onCheckpoint: next => { if (isCurrent()) owner.checkpoint(next); },
            onStep: label => { if (isCurrent()) setEditorialProgress(label); },
            onToolResult: result => { if (result.tool === 'audit') void refreshAuditRecords().catch(console.error); },
          });
          if (!isCurrent()) return;
          owner.checkpoint(result.session);
          applyEditorialResult(result, newMessages);
        } catch (err) {
          if (!chatRun.isCurrent() || isAbortError(err)) return;
          setChatError(err instanceof Error ? err.message : 'Agent 暂未完成，请重试。');
        } finally {
          if (chatRun.isCurrent()) setEditorialProgress('');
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
      const targetSession = sessionRef.current, writer = persistenceRef.current!;
      const isCurrent = () => chatRun.isCurrent() && owner.isCurrent() && persistenceRef.current === writer && !writer.hasConflict() && sessionRef.current === targetSession;
      const result = await runEditorialAgent({
        session: owner.session, runId: owner.runId,
        template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
        signal: chatRun.signal, isCurrent,
        onCheckpoint: next => { if (isCurrent()) owner.checkpoint(next); },
        onStep: label => { if (isCurrent()) setEditorialProgress(label); },
        resumeFromStop: true,
      });
      if (!isCurrent()) return;
      owner.checkpoint(result.session);
      applyEditorialResult(result, chatMessagesRef.current);
    } catch (err) {
      if (!chatRun.isCurrent() || isAbortError(err)) return;
      setChatError(err instanceof Error ? err.message : 'Agent 暂未完成，请重试。');
    } finally {
      if (chatRun.isCurrent()) { setEditorialProgress(''); setLoading(false); chatRun.finish(); }
    }
  };

  const generateResultFromText = async (text: string) => {
    if (!selectedTemplate || sessionChanging.current || confirmationInFlight.current || loading) return;
    try {
      setEditorial(undefined);
      setGeneratedText(text);
      // Remove the # Title line from paragraphs to avoid double rendering in buildHtmlArticle
      const paragraphs = text.split('\n').filter((p) => p.trim() && !p.startsWith('# '));
      const titleMatch = text.match(/^#\s+(.*)$/m);
      const title = titleMatch ? titleMatch[1].trim() : (generatedTitle || selectedTemplate.name);
      setGeneratedTitle(title);
      setGeneratedHtml(buildHtmlArticle(title, paragraphs, getDefaultTheme()));
    } catch (err) {
      showToast(String(err), 'error');
    }
  };

  useEffect(() => {
    if (!snapshot.messages.length && !snapshot.generatedText && !snapshot.editorialSession) return;
    const writer=persistenceRef.current!;
    const timer = setTimeout(() => {
      if (confirmationInFlight.current) return;
      writer.save(snapshot)
        .then(() => setSessions(prev => [
          { id: session, title: snapshot.generatedTitle || '未命名生成', updatedAt: Date.now() },
          ...prev.filter(item => item.id !== session),
        ]))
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
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const confirmFinal = async () => {
    if (persistenceConflict || !editorialSession || editorialSession.phase !== 'pending_confirmation' || loading || sessionChanging.current || confirmationInFlight.current) return;
    confirmationInFlight.current = true; setConfirming(true);
    const target = session;
    try {
      // Flush the pending checkpoint first; CAS then binds the exact persisted revision.
      const writer=persistenceRef.current!;if(writer.sessionId!==target)throw Error('stale_persistence');
      await writer.save(snapshot);
      const applied=await editorialState.confirm(async(next,expected)=>{await writer.confirm(snapshot,next,expected);});
      if (applied) {
        const confirmed = editorialState.getCurrent()!;
        void track('editor_confirmed', { contentHash: confirmed.candidate?.contentHash ?? currentInputKey(confirmed).contentHash, sessionId: confirmed.sessionId }).catch(console.error);
        flushRef.current={...snapshot,editorialSession:confirmed}; setEditorial({status:'confirmed',notes:[],sources:[]}); showToast('已确认成稿','success');
      }
    } catch { showToast('成稿确认未保存或版本已变化，请重试。','error'); }
    finally { confirmationInFlight.current=false; setConfirming(false); }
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
  if (editorialSession?.phase==='pending_confirmation' && !loading && !confirming && !persistenceConflict) { try { assertConfirmable(editorialSession); canConfirm=true; } catch { /* specific blockers in sidebar */ } }
  // Legacy fields are only a read-only view of the chosen public version for agent sessions.
  const previewHtml=agentView?.contentHtml ?? generatedHtml;
  const showPreview = !!previewHtml && previewOpen;
  useEffect(() => { if (previewHtml) setPreviewOpen(true); }, [previewHtml]);
  useEffect(() => {
    if (!showPreview) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreviewOpen(false); };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [showPreview]);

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

  return (
    <div className={`${isWebApp ? 'min-h-full lg:h-full lg:flex lg:flex-col' : 'flex h-screen flex-col overflow-hidden'} bg-gradient-to-b from-stone-50 to-white transition-opacity duration-500 ${mounted ? 'opacity-100' : 'opacity-0'}`}>
      {/* 页面标题区域 */}
      <div className={`max-w-5xl w-full mx-auto shrink-0 px-5 sm:px-8 pt-8 sm:pt-12 pb-6 sm:pb-8 transition-all duration-500 ease-out ${mounted ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-3xl font-bold text-stone-900 tracking-tight mb-2">创作 Agent</h1>
            {auditOnlyMode && <Button className="mt-3" variant="outline" disabled={loading} onClick={continueWriting}>继续写作</Button>}
            {previewHtml && !previewOpen && <Button className="mt-3" variant="outline" onClick={() => setPreviewOpen(true)}>打开排版预览</Button>}
            <p className="mt-2 text-sm text-stone-600">按需查工作台素材，写作、审稿和排版后由你确认。检索到的相关片段会发给当前模型。</p>
            {loading && (
              <div className="mt-3 flex items-center gap-3 text-sm" role="status">
                <span className="text-stone-500">{editorialProgress || '正在整理需求'}</span>
                <button type="button" onClick={stopAllTasks} className="text-red-600 hover:underline">停止生成</button>
              </div>
            )}
          </div>
        </div>
      </div>

      {persistenceConflict && <div role="alert" className="px-8 text-red-700">保存版本冲突：本地候选仍保留，未覆盖其它编辑的权限或任务决定。<button onClick={()=>void handleLoadSession(session,true)}>放弃本地候选并重新加载最新会话</button></div>}
      {/* 主内容区域 */}
      <div className={`max-w-5xl w-full mx-auto pb-6 ${isWebApp ? 'px-5 sm:px-8 lg:flex-1 lg:min-h-0 lg:overflow-hidden' : 'min-h-0 flex-1 overflow-hidden px-8'}`}>
        {selectedTemplate && (
          <div className="relative h-[32rem] min-h-0 lg:h-full">
            <div data-testid="conversation" className={`mx-auto h-full w-full max-w-[74ch] transition-[width,max-width] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${showPreview ? 'lg:w-[calc(100%-28rem)] lg:max-w-none lg:mx-0' : ''}`}>
              <ChatPanel
                messages={chatMessages}
                inputValue={chatInput}
                loading={loading}
                pipelineLoading={confirming}
                showHistory={showHistory}
                sessions={sessions}
                currentSessionId={session}
                chatScrollRef={chatScrollRef}
                chatError={chatError}
                onInputChange={setChatInput}
                onSend={handleChatSend}
                onNewSession={handleNewSession}
                onLoadSession={handleLoadSession}
                onDeleteSession={handleDeleteSession}
                onToggleHistory={() => setShowHistory((v) => !v)}
                onRetry={handleChatSend}
                onPreviewInput={isWebApp ? () => {
                  const text = chatInput.trim();
                  if (!text) return;
                  const draft = text.startsWith('# ') ? text : text.includes('\n') ? '# ' + text : '# 未命名稿件\n' + text;
                  void generateResultFromText(draft);
                } : undefined}
                agentContent={editorialSession ? <AgentStreamPanel session={editorialSession} busy={loading || confirming} canConfirm={canConfirm} retryBlockedReason={retryBlockedReason} records={auditRecords} onFeedback={handleAuditFeedback} onWaiveSource={waiveSource} onVerify={verifyCriterion} onResolveDiagnostic={resolveDiagnostic} onSelectOutput={selectedOutput=>editorChange(s=>({...s,selectedOutput,revision:s.revision+1}))} onStopAction={handleStopAction} /> : undefined}
                activeBatch={activeQuestionBatch}
                notice={questionNotice}
                onQuestionSubmit={payload => { void handleChatSend(payload); }}
              />
            </div>
            <Sheet open={showPreview} onOpenChange={setPreviewOpen} modal={false}>
              <SheetContent side="right" showCloseButton={false} overlayClassName="lg:hidden" className="w-[min(24rem,calc(100vw-2rem))] p-0 duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none sm:max-w-none">
                <SheetTitle className="sr-only">排版预览</SheetTitle>
                <PreviewPanel
                  editorial={editorial}
                  editorialSession={editorialSession}
                  canConfirm={canConfirm}
                  outputLocked={outputLocked}
                  onConfirmFinal={confirmFinal}
                  onClose={() => setPreviewOpen(false)}
                  generatedHtml={previewHtml}
                  onCopyHtml={handleCopyHtml}
                  onSaveDraft={handleSaveDraft}
                  onExportWord={handleExportWord}
                />
              </SheetContent>
            </Sheet>
          </div>
        )}
      </div>
    </div>
  );
}
