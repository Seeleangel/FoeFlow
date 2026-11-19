import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { FileText, Image, CheckCircle, AlertCircle, Sparkles } from 'lucide-react';
import { callSchoolLLM, buildAuditPrompt, callSchoolLLMWithImages, type LLMResponse } from '@/lib/apiClient';
import { showToast } from '@/components/ui/toaster';
import { parseAuditResult } from '@/lib/auditParser';
import { loadSettings } from '@/lib/settingsStorage';
import { saveAuditRecord, updateAuditFeedback, loadAuditDraft, saveAuditDraft } from '@/lib/auditStorage';
import { updateIssueFeedback, auditIssueId } from '@/lib/auditFeedback';
import { AUTO_SAVE_DEBOUNCE_MS } from '@/lib/constants';
import { track, contentHash } from '@/lib/analytics';
import { getSeverityColor, getSeverityLabel } from '@/lib/severity';
import type { AuditIssue, AuditRecord } from '@/types';

interface ScreenshotItem {
  id: string;
  file: File;
  name: string;
  base64: string;
  previewUrl: string;
  size: number;
}

function readFileAsScreenshotItem(file: File): Promise<ScreenshotItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      resolve({
        id: crypto.randomUUID(),
        file,
        name: file.name || '已粘贴的图片.png',
        base64: result.split(',')[1],
        previewUrl: URL.createObjectURL(file),
        size: file.size,
      });
    };
    reader.onerror = () => reject(new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

function validateImageFile(file: File): string | null {
  if (file.size > 5 * 1024 * 1024) return '图片过大，请选择小于 5MB 的文件';
  if (!['image/png', 'image/jpeg'].includes(file.type)) return '仅支持 PNG 和 JPG 格式';
  return null;
}

const SEVERITY_ICONS: Record<string, string> = {
  high: '🔴',
  medium: '🟡',
  low: '🔵',
  pass: '🟢',
};

export default function AuditStation() {
  const [xiemiUrl, setXiemiUrl] = useState('');
  const [textContent, setTextContent] = useState('');
  const [issues, setIssues] = useState<AuditIssue[] | null>(null);
  const [parseStatus, setParseStatus] = useState<'ok' | 'degraded' | 'failed'>('ok');
  const [auditMetrics, setAuditMetrics] = useState<LLMResponse | null>(null);
  const [feedback, setFeedback] = useState<AuditRecord['feedback']>({});
  const [currentRecordId, setCurrentRecordId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultVisible, setResultVisible] = useState(false);
  const [inputMode, setInputMode] = useState<'text' | 'screenshot'>('text');
  const [screenshots, setScreenshots] = useState<ScreenshotItem[]>([]);
  const [pageLoading, setPageLoading] = useState(true);
  const [mounted, setMounted] = useState(false);
  const tabContainerRef = useRef<HTMLDivElement>(null);
  const [sliderStyle, setSliderStyle] = useState({ left: 0, width: 0 });
  const autoSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastAuditTypeRef = useRef<'text' | 'screenshot' | null>(null);
  const pendingIssueCount = (issues ?? []).filter(issue => feedback[auditIssueId(issue)]?.status !== 'rejected').length;
  const issueFeedback = (issue: AuditIssue) => feedback[auditIssueId(issue)];

  useEffect(() => {
    setMounted(true);
    // 加载已保存的输入草稿
    loadAuditDraft()
      .then((draft) => {
        if (draft) {
          setInputMode(draft.inputMode === 'screenshot' ? 'screenshot' : 'text');
          setTextContent(draft.textContent);
          setXiemiUrl(draft.xiemiUrl);
        }
      })
      .catch(console.error)
      .finally(() => setPageLoading(false));
  }, []);

  // 自动保存输入草稿
  useEffect(() => {
    if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    autoSaveTimer.current = setTimeout(() => {
      saveAuditDraft({
        inputMode,
        textContent,
        xiemiUrl,
      }).catch(console.error);
    }, AUTO_SAVE_DEBOUNCE_MS);
    return () => {
      if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
    };
  }, [inputMode, textContent, xiemiUrl]);

  useEffect(() => () => {
    if (feedbackSaveTimer.current) clearTimeout(feedbackSaveTimer.current);
  }, []);

  // Trigger result entrance animation when issues arrive
  useEffect(() => {
    if (issues !== null) {
      const timer = setTimeout(() => setResultVisible(true), 50);
      return () => clearTimeout(timer);
    } else {
      setResultVisible(false);
    }
  }, [issues]);

  const tabs = [
    { mode: 'text' as const, icon: FileText, label: '纯文本' },
    { mode: 'screenshot' as const, icon: Image, label: '截图上传' },
  ];

  useEffect(() => {
    const updateSlider = () => {
      const container = tabContainerRef.current;
      if (!container) return;
      const activeIndex = tabs.findIndex((t) => t.mode === inputMode);
      const activeBtn = container.children[activeIndex + 1] as HTMLElement; // +1 for slider div
      if (activeBtn) {
        setSliderStyle({
          left: activeBtn.offsetLeft,
          width: activeBtn.offsetWidth,
        });
      }
    };
    updateSlider();
    window.addEventListener('resize', updateSlider);
    return () => window.removeEventListener('resize', updateSlider);
  }, [inputMode]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (screenshots.length >= 10) {
      showToast('最多支持 10 张图片', 'error');
      return;
    }

    const error = validateImageFile(file);
    if (error) {
      showToast(error, 'error');
      return;
    }

    try {
      const item = await readFileAsScreenshotItem(file);
      setScreenshots((prev) => [...prev, item]);
    } catch {
      showToast('读取文件失败', 'error');
    }
  };

  const handleRemoveScreenshot = (id: string) => {
    setScreenshots((prev) => {
      const item = prev.find((s) => s.id === id);
      if (item) {
        URL.revokeObjectURL(item.previewUrl);
      }
      return prev.filter((s) => s.id !== id);
    });
  };

  const handleScreenshotAudit = async () => {
    if (screenshots.length === 0) return;
    lastAuditTypeRef.current = 'screenshot';
    setLoading(true);
    setError(null);
    setIssues(null);
    setParseStatus('ok');
    setAuditMetrics(null);
    setFeedback({});
    setCurrentRecordId(null);
    const sessionId = crypto.randomUUID();
    let inputHash: string | null = null;
    try {
      const settings = await loadSettings();
      const prompt = await buildAuditPrompt('截图中的推文', settings.enabledAuditRules);
      const base64Images = screenshots.map((s) => s.base64);
      inputHash = contentHash(base64Images.join('|'));
      void track('content_submitted', { flow: 'audit', inputType: 'screenshot', inputHash, charCount: 0, sessionId }).catch(console.error);
      const response = await callSchoolLLMWithImages(prompt, base64Images);
      const raw = response.content;
      console.log('[AuditStation] Screenshot LLM returned, raw length:', raw.length);
      const parsed = parseAuditResult(raw);
      console.log('[AuditStation] Screenshot parsed issues:', parsed.issues.length, parsed.issues);
      setIssues(parsed.issues);
      setParseStatus(parsed.parseStatus ?? 'ok');
      setAuditMetrics(response);

      // 保存审核记录
      try {
        const recordId = crypto.randomUUID();
        await saveAuditRecord({
          id: recordId,
          inputType: 'screenshot',
          inputContent: `截图审核（${screenshots.length} 张图片）`,
          resultJson: parsed,
          usage: response.usage,
          latencyMs: response.latencyMs,
          modelName: response.modelName,
          feedback: {},
          sessionId,
          inputHash,
          promptHash: contentHash(prompt),
          createdAt: Date.now(),
        });
        setCurrentRecordId(recordId);
      } catch (saveErr) {
        console.error('[AuditStation] Failed to save screenshot audit record:', saveErr);
      }
    } catch (err) {
      const msg = String(err);
      console.error('[AuditStation] Screenshot audit failed:', err);
      if (inputHash) void track('audit_failed', { inputType: 'screenshot', inputHash, errorCode: err instanceof TypeError ? 'network_error' : 'audit_failed', sessionId }).catch(console.error);
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleAudit = async () => {
    lastAuditTypeRef.current = 'text';
    setLoading(true);
    setError(null);
    setIssues(null);
    setParseStatus('ok');
    setAuditMetrics(null);
    setFeedback({});
    setCurrentRecordId(null);
    setResultVisible(false);
    const sessionId = crypto.randomUUID();
    let inputHash: string | null = null;
    try {
      const settings = await loadSettings();
      console.log('[AuditStation] Settings loaded, enabledRules:', settings.enabledAuditRules);
      const content = textContent;
      inputHash = contentHash(content);
      void track('content_submitted', { flow: 'audit', inputType: 'text', inputHash, charCount: content.length, sessionId }).catch(console.error);
      const prompt = await buildAuditPrompt(content, settings.enabledAuditRules);
      console.log('[AuditStation] Prompt built, length:', prompt.length);
      const response = await callSchoolLLM([
        { role: 'system', content: '你是一位专业的教育类公众号推文审核专家。' },
        { role: 'user', content: prompt },
      ]);
      const raw = response.content;
      console.log('[AuditStation] LLM returned, raw length:', raw.length, 'received');
      const parsed = parseAuditResult(raw);
      console.log('[AuditStation] Parsed issues:', parsed.issues.length, parsed.issues);
      setIssues(parsed.issues);
      setParseStatus(parsed.parseStatus ?? 'ok');
      setAuditMetrics(response);

      // 清空已提交的输入内容（截图模式保留）
      setTextContent('');

      // 保存审核记录
      try {
        const recordId = crypto.randomUUID();
        await saveAuditRecord({
          id: recordId,
          inputType: 'text',
          inputContent: content,
          resultJson: parsed,
          usage: response.usage,
          latencyMs: response.latencyMs,
          modelName: response.modelName,
          feedback: {},
          sessionId,
          inputHash,
          promptHash: contentHash(prompt),
          createdAt: Date.now(),
        });
        setCurrentRecordId(recordId);
        console.log('[AuditStation] Audit record saved');
      } catch (saveErr) {
        console.error('[AuditStation] Failed to save audit record:', saveErr);
      }
    } catch (err) {
      const msg = String(err);
      console.error('[AuditStation] Audit failed:', err);
      if (inputHash) void track('audit_failed', { inputType: 'text', inputHash, errorCode: err instanceof TypeError ? 'network_error' : 'audit_failed', sessionId }).catch(console.error);
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const persistFeedback = (next: AuditRecord['feedback']) => {
    if (!currentRecordId) return;
    updateAuditFeedback(currentRecordId, next).catch(error => {
      console.error('[AuditStation] Failed to save feedback:', error);
      showToast('反馈保存失败，请重试', 'error');
    });
  };
  const handleFeedback = (issueId: string, status?: 'accepted' | 'rejected') => {
    const next = updateIssueFeedback(feedback, issueId, status, undefined, status === 'rejected' ? 'other' : undefined);
    setFeedback(next);
    persistFeedback(next);
  };

  const handleFeedbackReason = (issueId: string, reason: string) => {
    const next = updateIssueFeedback(feedback, issueId, 'rejected', reason);
    setFeedback(next);
    if (feedbackSaveTimer.current) clearTimeout(feedbackSaveTimer.current);
    feedbackSaveTimer.current = setTimeout(() => persistFeedback(next), 400);
  };

  const handleFeedbackReasonCode = (issueId: string, reasonCode: 'false_positive' | 'not_applicable' | 'style_preference' | 'wrong_location' | 'other' | '') => {
    const next = updateIssueFeedback(feedback, issueId, 'rejected', feedback[issueId]?.reason, reasonCode || undefined);
    setFeedback(next);
    persistFeedback(next);
  };

  // Cleanup preview URLs on unmount
  useEffect(() => {
    return () => {
      // Cannot reliably clean up all URLs here since screenshots state is stale
      // Individual removals already call URL.revokeObjectURL
    };
  }, []);

  // 监听全局 paste 事件
  useEffect(() => {
    const handlePasteEvent = async (e: ClipboardEvent) => {
      if (inputMode !== 'screenshot') return;

      const items = e.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.indexOf('image') !== -1) {
          const file = items[i].getAsFile();
          if (!file) continue;

          if (screenshots.length >= 10) {
            showToast('最多支持 10 张图片', 'error');
            return;
          }

          const error = validateImageFile(file);
          if (error) {
            showToast(error, 'error');
            return;
          }

          try {
            const item = await readFileAsScreenshotItem(file);
            setScreenshots((prev) => [...prev, item]);
          } catch {
            showToast('读取文件失败', 'error');
          }
          break;
        }
      }
    };

    window.addEventListener('paste', handlePasteEvent);
    return () => {
      window.removeEventListener('paste', handlePasteEvent);
    };
  }, [inputMode, screenshots]);

  return (
    <div className={`p-8 pb-12 transition-opacity duration-500 ${mounted ? 'opacity-100' : 'opacity-0'}`}>
      {/* 页面标题 */}
      <div className={`mb-6 transition-all duration-500 ease-out ${mounted ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}>
        <h1 className="text-2xl font-bold text-stone-900 tracking-tight hover:scale-[1.01] transition-transform duration-300 origin-left flex items-center gap-3">
          智能审核台
          <Sparkles className="w-5 h-5 text-red-500 animate-pulse-slow" />
        </h1>
        <p className="text-sm text-stone-500 mt-1 transition-colors duration-300">多模式推文审核，识别文字、内容、合规、排版问题</p>
      </div>

      {/* 模式选择 - 滑动分段控制器 */}
      <div
        ref={tabContainerRef}
        className={`relative flex gap-1 mb-6 p-1 bg-stone-100 rounded-lg w-fit transition-all duration-500 ease-out ${mounted ? 'translate-y-0 opacity-100' : 'translate-y-4 opacity-0'}`}
        style={{ transitionDelay: '100ms' }}
      >
        {/* 滑动背景 */}
        <div
          className="absolute top-1 bottom-1 bg-white rounded-md shadow-sm transition-all duration-300 ease-out"
          style={{ left: sliderStyle.left, width: sliderStyle.width }}
        />
        {tabs.map(({ mode, icon: Icon, label }) => (
          <button
            key={mode}
            onClick={() => setInputMode(mode)}
            className={`relative z-10 px-4 py-2 rounded-md text-sm font-medium transition-colors duration-300 flex items-center gap-2 ${
              inputMode === mode ? 'text-stone-900' : 'text-stone-600 hover:text-stone-900'
            }`}
          >
            <Icon className={`w-4 h-4 transition-transform duration-300 ${inputMode === mode ? 'scale-110' : ''}`} />
            {label}
          </button>
        ))}
      </div>

      {/* Skeleton loading — crossfade to content */}
      <div className="relative">
        <div
          className={`space-y-3 transition-opacity duration-300 ${pageLoading ? 'opacity-100' : 'opacity-0 pointer-events-none absolute inset-0'}`}
        >
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-2/3" />
          <Skeleton className="h-32 w-full" />
        </div>
        <div className={`transition-opacity duration-300 ${pageLoading ? 'opacity-0' : 'opacity-100'}`}>
          {/* 纯文本模式 */}
          {inputMode === 'text' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label className="text-sm font-medium text-stone-700 mb-2 block transition-colors duration-300 hover:text-red-600">推文内容</label>
                <Textarea
                  value={textContent}
              onChange={(e) => setTextContent(e.target.value)}
              placeholder="请粘贴推文文字内容..."
              rows={16}
              className="resize-none text-base leading-relaxed transition-all duration-300 focus:ring-4 focus:ring-red-100 focus:border-red-300 hover:border-red-200"
            />
          </div>
          <Button
            onClick={handleAudit}
            disabled={loading || !textContent.trim()}
            className="bg-red-600 hover:bg-red-700 text-white px-8 shadow-lg shadow-red-200/50 hover-lift press-scale disabled:opacity-50 disabled:shadow-none transition-all duration-300 group"
          >
            {loading ? (
              <>
                <span className="inline-block animate-spin mr-2">⏳</span>
                审核中...
              </>
            ) : (
              <>
                <CheckCircle className="w-4 h-4 mr-2 transition-transform duration-300 group-hover:scale-110" />
                开始审核
              </>
            )}
          </Button>
        </div>
      )}

      {/* 截图上传模式 */}
      {inputMode === 'screenshot' && (
        <div className="space-y-4 max-w-2xl">
          <div className="space-y-2">
            <label className="text-sm font-medium text-stone-700 mb-2 block transition-colors duration-300 hover:text-red-600">上传截图</label>
            <Input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              disabled={screenshots.length >= 10}
              className="transition-all duration-300 focus:ring-4 focus:ring-red-100 focus:border-red-300 disabled:opacity-50"
            />
            <p className="text-sm text-stone-500 mt-2 flex items-center gap-1">
              <span className="animate-pulse">💡</span>
              <span>按 Ctrl+V 粘贴截图（最多 10 张）</span>
            </p>
          </div>

          {/* 图片列表 - 水平滚动 */}
          {screenshots.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm text-stone-600 transition-colors duration-300">已添加 <span className="font-semibold text-red-600">{screenshots.length}</span> 张图片</p>
              <div className="flex gap-3 overflow-x-auto pb-2">
                {screenshots.map((item) => (
                  <div
                    key={item.id}
                    className="relative flex-shrink-0 group"
                  >
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="w-28 h-28 object-cover rounded-lg border border-stone-200 transition-all duration-300 group-hover:scale-105 group-hover:shadow-lg group-hover:border-red-200"
                    />
                    <button
                      onClick={() => handleRemoveScreenshot(item.id)}
                      className="absolute -top-2 -right-2 w-6 h-6 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 shadow-sm transition-all duration-300 hover:scale-110 hover:rotate-90"
                    >
                      ×
                    </button>
                    <p className="text-xs text-stone-500 mt-1 text-center max-w-[7rem] truncate transition-colors duration-300 group-hover:text-stone-700">
                      {item.name}
                    </p>
                    <p className="text-xs text-stone-400 text-center transition-colors duration-300 group-hover:text-stone-500">
                      {(item.size / 1024).toFixed(1)} KB
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <Button
            onClick={handleScreenshotAudit}
            disabled={loading || screenshots.length === 0}
            className="bg-red-600 hover:bg-red-700 text-white px-8 shadow-lg shadow-red-200/50 hover-lift press-scale disabled:opacity-50 disabled:shadow-none transition-all duration-300 group"
          >
            {loading ? (
              <>
                <span className="inline-block animate-spin mr-2">⏳</span>
                审核中...
              </>
            ) : (
              <>
                <CheckCircle className="w-4 h-4 mr-2 transition-transform duration-300 group-hover:scale-110" />
                开始审核
              </>
            )}
          </Button>
        </div>
          )}
        </div>
      </div>

      {/* 错误提示 */}
      {error && (
        <div
          className="mt-6 p-4 bg-red-50 border border-red-200 rounded-lg"
          style={{
            opacity: 1,
            transform: 'translateY(0)',
            animation: 'fade-in-down 0.4s cubic-bezier(0.25, 1, 0.5, 1) forwards',
          }}
        >
          <div className="flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 text-red-700 font-medium mb-1">
                <AlertCircle className="w-5 h-5" />
                审核失败
              </div>
              <p className="text-sm text-red-600">{error}</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                if (lastAuditTypeRef.current === 'screenshot') {
                  handleScreenshotAudit();
                } else if (lastAuditTypeRef.current) {
                  handleAudit();
                }
              }}
              className="ml-3 text-red-600 border-red-200 hover:bg-red-50 flex-shrink-0"
            >
              重试
            </Button>
          </div>
        </div>
      )}

      {/* 审核结果 - 明显分离 */}
      {issues && (
        <div
          className="pt-6 border-t border-stone-100 mt-8"
          style={{
            opacity: resultVisible ? 1 : 0,
            transform: resultVisible ? 'translateY(0)' : 'translateY(12px)',
            transition: 'opacity 0.5s cubic-bezier(0.25, 1, 0.5, 1), transform 0.5s cubic-bezier(0.25, 1, 0.5, 1)',
          }}
        >
          <div className="mb-4 p-3 bg-stone-50 border border-stone-100 rounded-lg flex items-start gap-2 text-xs text-stone-500">
            <span className="mt-0.5 flex-shrink-0">💡</span>
            <span>AI 审核结果由大模型自动生成，仅供参考，请务必结合实际情况进行人工复核。</span>
          </div>
          {auditMetrics && (
            <div className="mb-4 text-xs text-stone-400">
              本次耗时 {(auditMetrics.latencyMs / 1000).toFixed(1)} 秒
              {auditMetrics.usage?.totalTokens != null && ` · ${auditMetrics.usage.totalTokens} tokens`}
            </div>
          )}
          {parseStatus === 'failed' ? (
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-lg flex items-start gap-3 text-amber-800">
              <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium">AI 返回格式异常</p>
                <p className="text-sm mt-1">本次未生成问题列表，原始响应已保存到审核记录，请重试或人工核对。</p>
              </div>
            </div>
          ) : (
            <>
              {parseStatus === 'degraded' && (
                <p className="mb-4 text-xs text-amber-700">AI 返回格式已自动修复，请结合原始响应人工复核。</p>
              )}
          <div className={`flex items-center gap-2 mb-5 transition-all duration-300 ${pendingIssueCount === 0 ? 'text-green-600' : 'text-red-600'}`}>
            <h2 className="text-lg font-bold text-stone-900 flex items-center gap-2">
              {pendingIssueCount === 0 ? (
                <CheckCircle className="w-5 h-5 text-green-600 animate-pulse" />
              ) : (
                <AlertCircle className="w-5 h-5 text-red-600 animate-pulse" />
              )}
              审核结果
            </h2>
            <Badge variant={pendingIssueCount === 0 ? 'default' : 'destructive'} className="text-xs">
              {pendingIssueCount} 个待处理
            </Badge>
          </div>

          {issues.length === 0 ? (
            <div
              className="p-6 bg-green-50 border border-green-200 rounded-lg flex items-center gap-4 hover:shadow-md transition-all duration-300 hover:scale-[1.01]"
              style={{
                opacity: resultVisible ? 1 : 0,
                transform: resultVisible ? 'translateY(0)' : 'translateY(8px)',
                transition: 'opacity 0.45s cubic-bezier(0.25, 1, 0.5, 1) 80ms, transform 0.45s cubic-bezier(0.25, 1, 0.5, 1) 80ms',
              }}
            >
              <CheckCircle className="w-12 h-12 text-green-600 flex-shrink-0 animate-pulse-slow" />
              <div>
                <p className="font-medium text-green-900 transition-colors duration-300 hover:text-green-700">未发现明显问题</p>
                <p className="text-sm text-green-700 transition-colors duration-300 hover:text-green-600">推文内容符合审核标准要求</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {issues.map((issue, idx) => (
                <div
                  key={idx}
                  className="p-4 border border-stone-200 rounded-lg bg-white hover:shadow-md transition-shadow duration-200"
                  style={{
                    opacity: resultVisible ? 1 : 0,
                    transform: resultVisible ? 'translateY(0)' : 'translateY(8px)',
                    transition: `opacity 0.4s cubic-bezier(0.25, 1, 0.5, 1) ${Math.min(idx * 45, 270)}ms, transform 0.4s cubic-bezier(0.25, 1, 0.5, 1) ${Math.min(idx * 45, 270)}ms`,
                  }}
                >
                  <div className="space-y-2.5">
                    {/* 风险等级标签 */}
                    <Badge
                      className={`${getSeverityColor(issue.severity)} border font-semibold text-xs px-2 py-0.5`}
                    >
                      <span className="mr-1">{SEVERITY_ICONS[issue.severity]}</span>
                      {getSeverityLabel(issue.severity)}
                    </Badge>

                    {/* 问题描述 */}
                    <p className="text-base text-stone-800 leading-relaxed">
                      {issue.message}
                    </p>

                    {/* 修改建议 */}
                    {issue.suggestion && (
                      <p className="text-base text-stone-500 leading-relaxed">
                        <span className="font-medium text-stone-600">建议：</span>
                        {issue.suggestion}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                      <button
                        type="button"
                        aria-pressed={issueFeedback(issue)?.status === 'accepted'}
                        onClick={() => handleFeedback(auditIssueId(issue), 'accepted')}
                        className={`px-2.5 py-1 rounded border ${issueFeedback(issue)?.status === 'accepted' ? 'bg-green-50 border-green-300 text-green-700' : 'border-stone-200 text-stone-500 hover:border-green-300'}`}
                      >采纳</button>
                      <button
                        type="button"
                        aria-pressed={issueFeedback(issue)?.status === 'rejected'}
                        onClick={() => handleFeedback(auditIssueId(issue), 'rejected')}
                        className={`px-2.5 py-1 rounded border ${issueFeedback(issue)?.status === 'rejected' ? 'bg-red-50 border-red-300 text-red-700' : 'border-stone-200 text-stone-500 hover:border-red-300'}`}
                      >驳回</button>
                      {issueFeedback(issue) && (
                        <button type="button" onClick={() => handleFeedback(auditIssueId(issue))} className="px-2 py-1 text-stone-400 hover:text-stone-600">撤销</button>
                      )}
                    </div>
                    {issueFeedback(issue)?.status === 'rejected' && (
                      <div className="space-y-2">
                        <select
                          aria-label="驳回理由码"
                          value={issueFeedback(issue)?.reasonCode ?? ''}
                          onChange={(event) => handleFeedbackReasonCode(auditIssueId(issue), event.target.value as 'false_positive' | 'not_applicable' | 'style_preference' | 'wrong_location' | 'other' | '')}
                          className="rounded border border-stone-200 px-2 py-1 text-xs text-stone-600"
                        >
                          <option value="">未分类</option>
                          <option value="false_positive">误报</option>
                          <option value="not_applicable">不适用</option>
                          <option value="style_preference">风格偏好</option>
                          <option value="wrong_location">定位错误</option>
                          <option value="other">其他</option>
                        </select>
                      <input
                        value={issueFeedback(issue)?.reason ?? ''}
                        onChange={(event) => handleFeedbackReason(auditIssueId(issue), event.target.value)}
                        maxLength={200}
                        placeholder="驳回理由（可选）"
                        className="w-full rounded border border-stone-200 px-2 py-1 text-xs text-stone-600 outline-none focus:border-red-300"
                      />
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
