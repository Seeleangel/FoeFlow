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
import { isAbortError, throwIfAborted } from '@/lib/agentRuntime';
import { parseJsonObject, parseLayoutDirection } from '@/lib/agentValidation';
import { useArticlePipeline } from '@/hooks/useArticlePipeline';
import { useLayoutPipeline } from '@/hooks/useLayoutPipeline';
import { getAllTemplates } from '@/lib/libraryStorage';
import { seedBuiltinTemplates } from '@/lib/seedTemplates';
import { gatherRequirements } from '@/lib/requirementAgent';
import { buildHtmlArticle } from '@/lib/htmlBuilder';
import { exportToDocx } from '@/lib/wordExport';
import { getDefaultTheme } from '@/lib/themeLoader';
import { analyzeArticleStyles } from '@/lib/articleStyleAnalyzer';
import { saveDraft, saveConfirmedEditorialDraft } from '@/lib/draftStorage';
import { AUTO_SAVE_DEBOUNCE_MS } from '@/lib/constants';
import { track, contentHash } from '@/lib/analytics';
import { deleteBusinessSession } from '@/lib/analyticsRetention';
import { showToast } from '@/components/ui/toaster';
import ChatPanel from '@/components/generator/ChatPanel';
import PreviewPanel from '@/components/generator/PreviewPanel';
import {
  loadGeneratorSession,
  deleteGeneratorSession,
  getAllGeneratorSessions,
} from '@/lib/generatorSessionStorage';
import type { GeneratorSessionState, PersistedSessionBase } from '@/lib/generatorSessionStorage';
import type { StyleTemplate } from '@/types';
import type { LayoutStrategy, LayoutDirection } from '@/types/layout';

import type { WritingDirection } from '@/types/article';

import { runLayoutAgent, classifyFeedbackIntent } from '@/lib/layoutAgent';

type LayoutFeedbackState = 'idle' | 'awaitingFeedback' | 'awaitingDirection' | 'processing';

interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  isHistorical?: boolean;
}

export default function Generator() {
  const [templates, setTemplates] = useState<StyleTemplate[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  // 仅保留对话共创模式
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [generatedText, setGeneratedText] = useState('');
  const [generatedHtml, setGeneratedHtml] = useState('');
  const [generatedTitle, setGeneratedTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [creationMode, setCreationMode] = useState<'agent' | 'manual'>('agent');
  const [editorial, setEditorial] = useState<EditorialHandoff>();
  const [editorialProgress, setEditorialProgress] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [questionNotice, setQuestionNotice] = useState('');
  const confirmationInFlight = useRef(false);
  const sessionChanging = useRef(false);
  const { begin: beginChatRun, cancel: cancelChatRun } = useAgentRun();
  const [layoutStrategy, setLayoutStrategy] = useState<LayoutStrategy | null>(null);
  const [layoutHtml, setLayoutHtml] = useState<string>('');
  const [layoutFeedbackState, setLayoutFeedbackState] = useState<LayoutFeedbackState>('idle');
  // Smart article pipeline hook
  const {
    articleStage,
    articleSpec,
    articleDirections,
    articleReview,
    articleFixRounds,
    articlePipelineLoading,
    articleProgress,
    setArticleStage,
    launchArticlePipeline,
    handleArticleDirectionSelect,
    cancelArticlePipeline,
  } = useArticlePipeline({
    onArticleGenerated: (article, review, fixRounds) => {
      const targetSession = sessionRef.current;
      generateResultFromText(article).then(async () => {
        if (targetSession !== sessionRef.current) return;
        const articleMsg: ChatMessage = {
          role: 'assistant',
          content: article,
          timestamp: new Date(),
        };
        setChatMessages((prev) => [...prev, articleMsg]);
        showToast(
          `文章已生成${review.passed ? '' : '，请检查自审未通过的内容'}${fixRounds > 0 ? `（修改 ${fixRounds} 轮）` : ''}`,
          review.passed ? 'success' : 'warning'
        );
        // Auto-trigger layout pipeline
        autoLayoutRef.current = true;
        await handleLayoutAnalyze(article);
      });
    },
    onError: (message: string) => {
      showToast(message, 'error');
    },
  });
  const {
    layoutStage,
    layoutProgress,
    cancelLayoutPipeline,
    styleSpec,
    layoutDirections,
    selectedDirection,
    specLoading,
    layoutError,
    pipelineSnapshot,
    setStyleSpec,
    reset,
    handleLayoutAnalyze,
    handleDirectionSelect: handleLayoutDirectionSelect,
    handleRefineLayout,
    setSelectedDirection,
  } = useLayoutPipeline({
    onLayoutGenerated: (html, strategy, fixRounds, review) => {
      setLayoutHtml(html);
      setLayoutStrategy(strategy);
      showToast(
        `排版已生成${review?.passed === false ? '，请检查效果' : ''}${fixRounds > 0 ? `（修改 ${fixRounds} 轮）` : ''}`,
        review?.passed === false ? 'warning' : 'success'
      );
    },
    onError: (message) => showToast(message, 'error'),
  });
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
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const chatMessagesRef = useRef(chatMessages);
  chatMessagesRef.current = chatMessages;
  const autoLayoutRef = useRef(false);
  // Hold latest styleSpec/selectedDirection in refs so the feedback guard
  // never fails due to stale React state (e.g. after session load or reset).
  const styleSpecRef = useRef(styleSpec);
  styleSpecRef.current = styleSpec;
  const selectedDirectionRef = useRef(selectedDirection);
  selectedDirectionRef.current = selectedDirection;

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
        if (allSessions.length) await loadSessionOnMount.current?.(allSessions[0].id);

        if (!isWebApp) await analyzeArticleStyles();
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

  // Auto-select first layout direction after article-generated layout analysis
  useEffect(() => {
    if (autoLayoutRef.current && layoutDirections.length > 0 && !selectedDirection && generatedText) {
      autoLayoutRef.current = false;
      handleLayoutDirectionSelect(layoutDirections[0], generatedText);
    }
  }, [layoutDirections, selectedDirection, generatedText, handleLayoutDirectionSelect]);

  const agentView=editorialSession ? editorialPreviewFields(editorialSession) : undefined;
  const snapshot = useMemo<GeneratorSessionState>(() => {
    const agentView=editorialSession ? editorialPreviewFields(editorialSession) : undefined;
    return ({
    messages: chatMessages.map((message) => ({ ...message, timestamp: message.timestamp.toISOString() })),
    chatInput, generatedText:agentView?.contentText ?? generatedText, generatedHtml:agentView?.contentHtml ?? generatedHtml, generatedTitle:agentView?.title ?? generatedTitle, layoutHtml:agentView?.contentHtml ?? layoutHtml,
    layoutStrategyJson: layoutStrategy ? JSON.stringify(layoutStrategy) : '',
    styleSpecJson: styleSpec ? JSON.stringify(styleSpec) : '',
    selectedDirectionJson: selectedDirection ? JSON.stringify(selectedDirection) : '',
    selectedTemplateId: selectedId,
    editorial, editorialSession, creationMode,
  }); }, [chatMessages, chatInput, generatedText, generatedHtml, generatedTitle, layoutHtml, layoutStrategy, styleSpec, selectedDirection, selectedId, editorial, editorialSession, creationMode]);

  const flushSave = async () => {
    if (snapshot.messages.length || snapshot.generatedText || snapshot.editorialSession) await persistenceRef.current!.save(snapshot);
  };

  const stopAllTasks = () => {
    cancelChatRun(); cancelArticlePipeline(); cancelLayoutPipeline();
    setLoading(false); setEditorialProgress(''); setLayoutFeedbackState('idle');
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
      editorialState.restore(undefined);
      setLayoutHtml('');
      setLayoutStrategy(null);
      reset();
      setLayoutFeedbackState('idle');
      cancelArticlePipeline();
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
        editorialState.restore(loaded.state.editorialSession);
        setCreationMode(loaded.state.creationMode ?? 'agent');
        setLayoutHtml(loaded.state.layoutHtml);
        if (loaded.state.layoutStrategyJson) {
          try {
            setLayoutStrategy(JSON.parse(loaded.state.layoutStrategyJson));
          } catch {
            setLayoutStrategy(null);
          }
        } else {
          setLayoutStrategy(null);
        }
        reset();
        cancelArticlePipeline();
        if (loaded.state.styleSpecJson) {
          try { setStyleSpec(JSON.parse(loaded.state.styleSpecJson)); } catch { /* keep null */ }
        }
        if (loaded.state.selectedDirectionJson) {
          try { setSelectedDirection(JSON.parse(loaded.state.selectedDirectionJson)); } catch { /* keep null */ }
        }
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

  // Split AI response: non-article content (questions, confirmations) separated from article content (# headings)
  const splitAiResponse = (reply: string): string[] => {
    const headingIdx = reply.search(/\n\n(?=# )/);
    if (headingIdx === -1) return [reply];
    const nonArticle = reply.substring(0, headingIdx).trim();
    const article = reply.substring(headingIdx + 2).trim();
    if (!nonArticle || !article) return [reply];
    return [nonArticle, article];
  };

  /** Shared result mapping for chat sends and retries: no evidence or user bubble is added here. */
  const applyEditorialResult = (result: EditorialOutcome, baseMessages: ChatMessage[]) => {
    setQuestionNotice(result.type === 'question' ? result.notice ?? '' : '');
    if (result.type === 'draft') {
      setLayoutStrategy(null); reset();
      setEditorial({ status: 'pending', notes: [], sources: [] });
    }
    const content = result.type === 'question' ? formatQuestionBubble(result.question) : editorialStopExplanation(result.session);
    setChatMessages([...baseMessages, { role: 'assistant', content, timestamp: new Date() }]);
  };

  const handleChatSend = async (overrideText?: unknown) => {
    if (sessionChanging.current || confirmationInFlight.current || loading || articlePipelineLoading || layoutStage === 'generating' || specLoading) return;
    const questionPayload = overrideText && typeof overrideText === 'object' && 'batchId' in overrideText ? overrideText as { batchId: string; slots: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[]; text: string; bubbleText?: string } : undefined;
    const rawText = (questionPayload?.text ?? (typeof overrideText === 'string' ? overrideText : chatInput)).trim() || lastUserInputRef.current;
    if (!rawText) return;
    const chatRun = beginChatRun();
    try {
      const text = rawText;
      lastUserInputRef.current = text;
      setChatError(null);

      // Intercept layout feedback messages (before template check)
      if (layoutFeedbackState === 'awaitingFeedback') {
        const newUserMessage: ChatMessage = { role: 'user', content: text, timestamp: new Date() };
        setChatMessages((prev) => [...prev, newUserMessage]);
        setChatInput('');

        if (text.trim() === '全都不满意') {
          setLayoutFeedbackState('awaitingDirection');
          const directionMsg: ChatMessage = {
            role: 'assistant',
            content: '想要什么感觉？比如更活泼、更正式、更简约……请描述一下你期望的风格方向。',
            timestamp: new Date(),
          };
          setChatMessages((prev) => [...prev, directionMsg]);
          return;
        }

        setLoading(true);
        try {
          const intent = await classifyFeedbackIntent(text, chatRun.signal);
          if (!chatRun.isCurrent()) return;
          if (intent === 'redo') {
            setLayoutFeedbackState('awaitingDirection');
            const directionMsg: ChatMessage = {
              role: 'assistant',
              content: '想要什么感觉？比如更活泼、更正式、更简约……请描述一下你期望的风格方向。',
              timestamp: new Date(),
            };
            setChatMessages((prev) => [...prev, directionMsg]);
          } else {
            if (!layoutHtml) {
              showToast('请先生成排版后再修改', 'warning');
              setLayoutFeedbackState('idle');
              setLoading(false);
              return;
            }
            if (!styleSpecRef.current || !selectedDirectionRef.current) {
              showToast('请先点击「智能排版」生成排版后再修改', 'warning');
              setLayoutFeedbackState('idle');
              setLoading(false);
              return;
            }
            setLayoutFeedbackState('processing');
            const updated = await handleRefineLayout(layoutHtml, text, styleSpecRef.current, selectedDirectionRef.current);
            if (!chatRun.isCurrent()) return;
            if (!updated) { setLayoutFeedbackState('awaitingFeedback'); return; }
            setLayoutFeedbackState('idle');
            const doneMsg: ChatMessage = {
              role: 'assistant',
              content: '已根据你的反馈调整排版，请在右侧预览查看。',
              timestamp: new Date(),
            };
            setChatMessages((prev) => [...prev, doneMsg]);
          }
        } catch (err) {
        if (!chatRun.isCurrent() || isAbortError(err)) return;
          showToast('处理反馈失败：' + String(err), 'error');
          setLayoutFeedbackState('idle');
        } finally {
          if (chatRun.isCurrent()) setLoading(false);
        }
        return;
      }

      if (layoutFeedbackState === 'awaitingDirection') {
        const newUserMessage: ChatMessage = { role: 'user', content: text, timestamp: new Date() };
        setChatMessages((prev) => [...prev, newUserMessage]);
        setChatInput('');

        setLoading(true);
        await handleFullRedoDirection(text, chatRun.signal);
        if (!chatRun.isCurrent()) return;
        setLoading(false);
        return;
      }

      if (!selectedTemplate) return;

      void track('content_submitted', { flow: 'write', inputType: 'text', inputHash: contentHash(text), charCount: text.length, sessionId: session }).catch(console.error);
      const latestMessage = chatMessages[chatMessages.length - 1];
      const retrying = !chatInput.trim() && latestMessage?.role === 'user' && latestMessage.content === text;
      const newUserMessage: ChatMessage = { role: 'user', content: questionPayload?.bubbleText?.trim() || text, timestamp: new Date() };
      const newMessages = retrying ? chatMessages : [...chatMessages, newUserMessage];
      setChatMessages(newMessages);
      setChatInput('');
      setLoading(true);

      if (creationMode === 'agent') {
        try {
          const messageId = 'message-' + (retrying ? latestMessage.timestamp : newUserMessage.timestamp).getTime() + '-' + newMessages.length;
          editorialState.appendMessage(text, messageId, questionPayload ? { replyToBatchId: questionPayload.batchId, slots: questionPayload.slots } : undefined);
          const owner = editorialState.begin();
          const targetSession = sessionRef.current,writer=persistenceRef.current!;
          const isCurrent = () => chatRun.isCurrent() && owner.isCurrent() && persistenceRef.current===writer && !writer.hasConflict() && sessionRef.current === targetSession;
          const result = await runEditorialAgent({
            session: owner.session, runId: owner.runId,
            template: { name: selectedTemplate.name, structureJson: selectedTemplate.structureJson },
            signal: chatRun.signal, isCurrent,
            onCheckpoint: next => { if (isCurrent()) owner.checkpoint(next); },
            onStep: label => { if (isCurrent()) setEditorialProgress(label); },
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

      try {
        const result = await gatherRequirements(newMessages, chatRun.signal);

        if (!chatRun.isCurrent()) return;
        if (result.type === 'ready') {
          if (articleStage) {
            showToast('已有文章生成任务进行中，请先取消当前任务', 'warning');
            return;
          }

          const transitionMsg: ChatMessage = {
            role: 'assistant',
            content: result.content,
            timestamp: new Date(),
          };
          const messagesWithTransition = [...newMessages, transitionMsg];
          setChatMessages(messagesWithTransition);

          const pipelineHistory = messagesWithTransition
            .map((m) => `${m.role === 'user' ? '用户' : 'AI'}：${m.content}`)
            .join('\n');
          await launchArticlePipeline(result.collectedInfo?.materials || text, pipelineHistory);
          return;
        }

        // Question — display in chat
        const parts = splitAiResponse(result.content);
        const assistantMessages: ChatMessage[] = parts.map((content, i) => ({
          role: 'assistant',
          content,
          timestamp: new Date(Date.now() + i),
        }));
        setChatMessages([...newMessages, ...assistantMessages]);
      } catch (err) {
        if (!chatRun.isCurrent() || isAbortError(err)) return;
        const errorMsg = String(err);
        showToast(errorMsg, 'error');
        setChatError(errorMsg);
      } finally {
        if (chatRun.isCurrent()) setLoading(false);
      }
    } finally {
      if (chatRun.isCurrent()) { setLoading(false); chatRun.finish(); }
    }
  };

  /** Retry from persisted session state. Never reuses the chat path or adds evidence/user bubbles. */
  const handleRetryRun = async () => {
    if (sessionChanging.current || confirmationInFlight.current || loading || articlePipelineLoading || layoutStage === 'generating' || specLoading) return;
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
      // Reset layout pipeline state when new article content is generated, so the
      // preview panel shows the latest article instead of stale layout artifacts.
      setLayoutStrategy(null);
      setLayoutHtml('');
      reset();
      setLayoutFeedbackState('idle');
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

  // PreviewPanel callbacks
  const handlePreviewArticleDirectionSelect = (direction: WritingDirection) => {
    const history = chatMessages
      .map((m) => `${m.role === 'user' ? '用户' : 'AI'}：${m.content}`)
      .join('\n');
    handleArticleDirectionSelect(direction, history);
  };

  const handlePreviewArticleAdjustStyle = () => {
    const adjustMsg: ChatMessage = {
      role: 'assistant',
      content: '请描述您对风格模板的调整要求（如语气、篇幅、结构等），我会重新分析并更新风格规格。',
      timestamp: new Date(),
    };
    setChatMessages((prev) => [...prev, adjustMsg]);
  };

  const handleArticleSpecConfirm = () => {
    setArticleStage('directionSelect');
  };

  const handleArticleBackToStyle = () => {
    setArticleStage('styleConfirm');
  };

  const handlePreviewLayoutAnalyze = async () => {
    await handleLayoutAnalyze(generatedText);
  };

  const handlePreviewLayoutDirectionSelect = (direction: LayoutDirection) => {
    handleLayoutDirectionSelect(direction, generatedText);
  };

  const handleRequestRefine = () => {
    setLayoutFeedbackState('awaitingFeedback');
    const refineMsg: ChatMessage = {
      role: 'assistant',
      content: '请说说不满意的地方，我会针对性修改。\n__LAYOUT_TAGS__:颜色,间距,结构,装饰,字体,全都不满意',
      timestamp: new Date(),
    };
    setChatMessages((prev) => [...prev, refineMsg]);
  };

  const handleLayoutTagAction = (tag: string) => {
    if (tag === '全都不满意') {
      setLayoutFeedbackState('awaitingDirection');
      const directionMsg: ChatMessage = {
        role: 'assistant',
        content: '想要什么感觉？比如更活泼、更正式、更简约……请描述一下你期望的风格方向。',
        timestamp: new Date(),
      };
      setChatMessages((prev) => [...prev, directionMsg]);
    }
  };

  const handleFullRedoDirection = async (directionDesc: string, signal?: AbortSignal) => {
    const spec = styleSpecRef.current;
    if (!spec) return;
    setLayoutFeedbackState('processing');

    try {
      const { callAI } = await import('@/lib/ai');

      const directionPrompt = `基于以下风格规格和用户描述，生成一个新排版方向。输出纯 JSON：

{
  "id": "d-refine",
  "name": "方向名称",
  "description": "简短描述",
  "features": ["特征1", "特征2"],
  "whyFit": "为什么适合",
  "philosophy": "设计哲学"
}

风格规格：
- 文章类型：${spec.articleType}
- 情感基调：${spec.emotionTone}
- 主色：${spec.primaryColor}
- 辅色：${spec.secondaryColor}
- 装饰密度：${spec.density}
- 关键词：${spec.keywords.join('、')}

用户描述：${directionDesc}`;

      const response = await callAI({
        messages: [
          { role: 'system', content: '你是排版方向设计师。根据用户描述生成一个新的排版方向。只输出 JSON，不要其他。' },
          { role: 'user', content: directionPrompt },
        ],
        temperature: 0.5,
        purpose: 'general',
        signal,
      });

      throwIfAborted(signal);
      const newDirection = parseLayoutDirection(parseJsonObject(response.content));

      const result = await runLayoutAgent(generatedText, spec, newDirection, { skipAnalyze: true, signal });

      throwIfAborted(signal);
      const strategy: LayoutStrategy = {
        articleType: spec.articleType as LayoutStrategy['articleType'],
        style: newDirection.name,
        density: spec.density,
        colorScheme: {
          primary: spec.primaryColor,
          secondary: spec.secondaryColor,
          ...(spec.accentColor ? { accent: spec.accentColor } : {}),
        },
        layoutPattern: 'default',
        decorations: [],
      };

      setLayoutHtml(result.html);
      setLayoutStrategy(strategy);
      setSelectedDirection(newDirection);
      setLayoutFeedbackState('idle');
      const doneMsg: ChatMessage = {
        role: 'assistant',
        content: `已按「${newDirection.name}」方向重新生成排版，请在右侧预览查看。`,
        timestamp: new Date(),
      };
      setChatMessages((prev) => [...prev, doneMsg]);
      showToast(result.review.passed ? '排版已重新生成' : '排版已生成，请检查效果', result.review.passed ? 'success' : 'warning');
    } catch (err) {
      if (signal?.aborted || isAbortError(err)) return;
      showToast('重新排版失败：' + String(err), 'error');
      setLayoutFeedbackState('idle');
    }
  };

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
  let outputLocked=creationMode==='agent' || !!editorial || !!editorialSession;
  if (editorialSession) { try { requireConfirmedOutput(editorialSession); outputLocked=false; } catch { /* locked */ } }
  outputLocked=outputLocked || loading || confirming || persistenceConflict;
  const retryBlockedReason = loading || confirming || articlePipelineLoading || specLoading || layoutStage === 'generating'
    ? '正在处理本轮任务，完成后可操作。'
    : persistenceConflict ? '保存版本冲突尚未解决，暂不能重试。'
      : editorialSession?.phase === 'confirmed' ? '成稿已确认；如需修改，请直接说明新的修改要求。'
        : undefined;
  let canConfirm=false;
  if (editorialSession?.phase==='pending_confirmation' && !loading && !confirming && !persistenceConflict) { try { assertConfirmable(editorialSession); canConfirm=true; } catch { /* specific blockers in sidebar */ } }
  // Legacy fields are only a read-only view of the chosen public version for agent sessions.
  const previewHtml=agentView?.contentHtml ?? generatedHtml, previewLayout=agentView?.contentHtml ?? layoutHtml, previewText=agentView?.contentText ?? generatedText, previewTitle=agentView?.title ?? generatedTitle;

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
    const html=editorialState.getCurrent() ? requireConfirmedOutput(editorialState.getCurrent()!).layout.html : safeArticleHtml(layoutHtml || generatedHtml);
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
          contentHtml: safeArticleHtml(layoutHtml || generatedHtml),
          contentText: generatedText,
          createdAt: Date.now(),
        }).then(() => draftId);
      void track('draft_saved', { mode: 'generator-draft', contentHash: contentHash(safeArticleHtml(layoutHtml || generatedHtml)), sessionId: editorialState.getCurrent()?.sessionId ?? session, draftId: savedId }).catch(console.error);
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

  return (
    <div className={`${isWebApp ? 'min-h-full lg:h-full lg:flex lg:flex-col' : 'flex h-screen flex-col overflow-hidden'} bg-gradient-to-b from-stone-50 to-white transition-opacity duration-500 ${mounted ? 'opacity-100' : 'opacity-0'}`}>
      {/* 页面标题区域 */}
      <div className={`max-w-5xl w-full mx-auto shrink-0 px-5 sm:px-8 pt-8 sm:pt-12 pb-6 sm:pb-8 transition-all duration-500 ease-out ${mounted ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-3xl font-bold text-stone-900 tracking-tight mb-2">文章生成器</h1>
            <div role="group" aria-label="创作模式" className="mt-3 flex flex-wrap gap-2">
              <Button variant={creationMode === 'agent' ? 'secondary' : 'ghost'} aria-pressed={creationMode === 'agent'}
                disabled={loading || articleStage !== null || specLoading || layoutStage === 'generating' || confirming}
                onClick={() => setCreationMode('agent')}>Agent 创作</Button>
              <Button variant={creationMode === 'manual' ? 'secondary' : 'ghost'} aria-pressed={creationMode === 'manual'}
                disabled={loading || specLoading || layoutStage === 'generating' || confirming}
                onClick={async () => { if (editorialSession) await handleNewSession(); setCreationMode('manual'); }}>手动共创</Button>
            </div>
            <p className="mt-2 text-sm text-stone-600">{creationMode === 'agent'
              ? '按需查工作台素材，写作、审稿和排版后由你确认。检索到的相关片段会发给当前模型。'
              : '分步选择写作方向和排版，或直接排版现有稿件。'}</p>
            {(loading || articlePipelineLoading || specLoading || layoutStage === 'generating') && (
              <div className="mt-3 flex items-center gap-3 text-sm" role="status">
                <span className="text-stone-500">{editorialProgress || articleProgress || layoutProgress || '正在整理需求'}</span>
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
          <div className={`grid gap-6 ${isWebApp ? 'grid-cols-1 lg:grid-cols-2 lg:h-full' : 'grid-cols-2 h-full'}`}>
            <div className={isWebApp ? "h-[28rem] min-h-0 min-w-0 lg:h-full overflow-hidden" : "h-full min-h-0 overflow-hidden"}>
              <ChatPanel
                messages={chatMessages}
                inputValue={chatInput}
                loading={loading}
                pipelineLoading={confirming || articlePipelineLoading || specLoading || layoutStage === 'generating'}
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
                onGeneratePreview={generateResultFromText}
                allowMessagePreview={creationMode === 'manual' && !outputLocked}
                onRetry={handleChatSend}
                onPreviewInput={isWebApp ? () => {
                  const text = chatInput.trim();
                  if (!text) return;
                  const draft = text.startsWith('# ') ? text : text.includes('\n') ? '# ' + text : '# 未命名稿件\n' + text;
                  void generateResultFromText(draft);
                } : undefined}
                onLayoutTagClick={handleLayoutTagAction}
                activeBatch={activeQuestionBatch}
                notice={questionNotice}
                onQuestionSubmit={payload => { void handleChatSend(payload); }}
              />
            </div>
            <PreviewPanel
              editorial={editorial}
              editorialSession={editorialSession}
              onWaiveSource={waiveSource}
              onVerify={verifyCriterion}
              onResolveDiagnostic={resolveDiagnostic}
              onSelectOutput={selectedOutput=>editorChange(s=>({...s,selectedOutput,revision:s.revision+1}))}
              editorialBusy={loading || confirming}
              canConfirm={canConfirm}
              outputLocked={outputLocked}
              onConfirmFinal={confirmFinal}
              onStopAction={handleStopAction}
              retryBlockedReason={retryBlockedReason}
              articleStage={articleStage}
              articleSpec={articleSpec}
              articleDirections={articleDirections}
              articleReview={articleReview}
              articleFixRounds={articleFixRounds}
              onArticleSpecConfirm={handleArticleSpecConfirm}
              onArticleDirectionSelect={handlePreviewArticleDirectionSelect}
              onArticleCancel={stopAllTasks}
              onArticleAdjustStyle={handlePreviewArticleAdjustStyle}
              onArticleBackToStyle={handleArticleBackToStyle}
              layoutStage={layoutStage}
              styleSpec={styleSpec}
              layoutDirections={layoutDirections}
              selectedDirection={selectedDirection}
              specLoading={specLoading}
              layoutError={layoutError}
              layoutStrategy={layoutStrategy}
              pipelineSnapshot={pipelineSnapshot}
              layoutHtml={previewLayout}
              onLayoutAnalyze={handlePreviewLayoutAnalyze}
              onLayoutDirectionSelect={handlePreviewLayoutDirectionSelect}
              onStyleSpecChange={setStyleSpec}
              generatedHtml={previewHtml}
              generatedText={previewText}
              generatedTitle={previewTitle}
              selectedTemplateName={selectedTemplate.name}
              selectedTemplateId={selectedTemplate.id}
              layoutFeedbackState={layoutFeedbackState}
              onLayoutRefineRequest={handleRequestRefine}
              onLayoutTagAction={handleLayoutTagAction}
              onCopyHtml={handleCopyHtml}
              onSaveDraft={handleSaveDraft}
              onExportWord={handleExportWord}
            />
          </div>
        )}
      </div>
    </div>
  );
}
