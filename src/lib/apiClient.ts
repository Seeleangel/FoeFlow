import { currentWebWorkspace, reloadForSessionChange } from '@/lib/webWorkspace';
import { loadSettings } from '@/lib/settingsStorage';
import { isWebApp } from '@/lib/platform';
import { loadUserApiKey } from '@/lib/userApiKey';
import { loadPromptTemplates, applyPromptTemplate } from '@/lib/promptStorage';
import type { AppSettings, AuditUsage } from '@/types';

export interface LLMResponse {
  content: string;
  usage: AuditUsage | null;
  latencyMs: number;
  modelName: string;
  responseModelName: string | null;
}

interface APIUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

function readUsage(usage?: APIUsage): AuditUsage | null {
  if (!usage) return null;
  return {
    promptTokens: typeof usage.prompt_tokens === 'number' ? usage.prompt_tokens : null,
    completionTokens: typeof usage.completion_tokens === 'number' ? usage.completion_tokens : null,
    totalTokens: typeof usage.total_tokens === 'number' ? usage.total_tokens : null,
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

const API_TIMEOUT_MS = 120000;

async function proxyFetch(
  url: string,
  options: { method: string; headers: Record<string, string>; body: string },
  signal?: AbortSignal,
  userApiKey?: string,
): Promise<{ status: number; body: string }> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) controller.abort();
  const timeout = setTimeout(abort, API_TIMEOUT_MS);
  try {
    let requestUrl = url;
    if (isWebApp) {
      requestUrl = import.meta.env.BASE_URL + 'model/' + (url.includes('/images/generations') ? 'images/generations' : 'chat/completions');
    }
    const headers: Record<string, string> = isWebApp ? { 'Content-Type': 'application/json' } : options.headers;
    const isLocalPath = requestUrl.startsWith('/');
    const webHeaders: Record<string, string> = { ...headers };
    if (isLocalPath) {
      webHeaders['X-FoeFlow-Workspace'] = currentWebWorkspace() ?? '';
      if (userApiKey) webHeaders['X-FoeFlow-Api-Key'] = userApiKey;
    }
    const fetchInit: RequestInit = { ...options, signal: controller.signal, headers };
    if (isWebApp) {
      fetchInit.credentials = isLocalPath ? 'same-origin' : 'omit';
      fetchInit.redirect = 'error';
      fetchInit.headers = webHeaders;
    }
    const response = await fetch(requestUrl, fetchInit);
    const body = await response.text();
    if (controller.signal.aborted) throw new DOMException('请求已取消', 'AbortError');
    return { status: response.status, body };
  } catch (error) {
    if (signal?.aborted) throw new DOMException('任务已停止', 'AbortError');
    if (controller.signal.aborted) throw new Error('AI 请求超过 120 秒，请稍后重试');
    if (isWebApp && error instanceof TypeError) {
      throw new Error('浏览器无法连接模型服务。请检查接口地址、网络和服务的跨域（CORS）设置。');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

function parseErrorCodeAndHandleSession(status: number, body: string): string {
  let errCode = '';
  try {
    const parsedErr = JSON.parse(body) as { error?: string };
    if (typeof parsedErr?.error === 'string') errCode = parsedErr.error;
  } catch { /* ignore non-JSON */ }
  if (status === 401 && errCode === 'sign_in_required' && isWebApp && currentWebWorkspace()) {
    reloadForSessionChange();
  }
  return errCode;
}

export async function callSchoolLLM(
  messages: ChatMessage[], temperature?: number, maxTokens?: number, signal?: AbortSignal,
  configuration?: Pick<AppSettings, 'apiUrl' | 'apiKey' | 'modelName'>,
): Promise<LLMResponse> {
  if (signal?.aborted) throw new DOMException('任务已停止', 'AbortError');
  const settings = configuration ?? await loadSettings();
  if (signal?.aborted) throw new DOMException('任务已停止', 'AbortError');
  const userApiKey = configuration !== undefined ? (configuration.apiKey?.trim() ?? '') : loadUserApiKey();
  if (!isWebApp && (!settings.apiUrl || !(settings.apiKey || userApiKey))) {
    throw new Error('API 配置不完整，请先在设置中填写');
  }
  const modelName = settings.modelName || 'default';
  const body: Record<string, unknown> = {
    model: modelName, messages, temperature: temperature ?? 0.2,
  };
  if (maxTokens) body.max_tokens = maxTokens;
  const startedAt = Date.now();
  const response = await proxyFetch(settings.apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey || userApiKey}` },
    body: JSON.stringify(body),
  }, signal, userApiKey);
  const latencyMs = Date.now() - startedAt;
  if (response.status !== 200) {
    const errCode = parseErrorCodeAndHandleSession(response.status, response.body);
    const apiErrorMessages: Record<string, string> = {
      model_not_configured: '服务端未配置默认模型密钥，请先在「设置」中填写个人 API Key',
      invalid_api_key: '个人 API Key 格式无效，请检查后重试',
      slow_down: '模型请求过于频繁，请稍后再试',
      sign_in_required: '登录已失效，请重新登录',
    };
    throw new Error(apiErrorMessages[errCode] ?? `API 请求失败：${response.status}`);
  }
  let data: {
    choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
    model?: string;
    usage?: APIUsage;
    error?: { message?: string };
  };
  try {
    data = JSON.parse(response.body);
  } catch {
    throw new Error('API 返回数据格式异常');
  }
  if (data.error?.message) throw new Error(`API 错误：${data.error.message}`);
  const choice = data.choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('模型输出被长度限制截断，请缩短素材或提高输出长度设置');
  if (choice?.finish_reason === 'content_filter') throw new Error('模型未能返回内容，请调整素材后重试');
  const content = choice?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('模型返回了空内容，请重试');
  return { content, usage: readUsage(data.usage), latencyMs, modelName, responseModelName: data.model ?? null };
}

const RULE_DESCRIPTIONS: Record<string, string> = {
  typo: '错别字检查',
  punctuation: '标点符号规范',
  sensitive_words: '敏感词审查',
  notification_completeness: '通知完整性：检查活动通知是否缺少时间、地点、报名方式等关键信息。注意：如果文中写了"扫描下方二维码""填写下方报名问卷"等表述，说明二维码/问卷图片已存在于排版中，只是文本提取时看不到，不要标记为信息缺失',
  date_consistency: '日期一致性',
  logic_conflict: '逻辑矛盾：检查内容是否存在自相矛盾。注意：文中提到"下方"的链接/二维码/问卷（如"扫码进群""点击下方链接"）不视为矛盾——这些元素在排版平台中已作为图片添加',
  copyright_image: '图片版权：检查图片是否存在版权风险。注意：来自 xiumi.us 域名的图片是秀米排版平台的合法素材，不要标记为版权问题',
  portrait_rights: '肖像权',
  political_risk: '政治风险',
  paragraph_length: '段落长度',
  image_alt: '图片alt文本：检查图片是否有替代文本。注意：秀米等排版平台生成的图片通常不包含alt属性，这在公众号推文中是正常现象，不要标记为问题',
  structure_clarity: '结构清晰度',
};

export async function buildAuditPrompt(text: string, enabledRules: string[], promptTemplate?: string): Promise<string> {
  const auditPrompt = promptTemplate ?? (await loadPromptTemplates()).auditPrompt;
  const rulesText = enabledRules
    .map((r) => RULE_DESCRIPTIONS[r] ? `${r}：${RULE_DESCRIPTIONS[r]}` : r)
    .join('\n- ');
  return applyPromptTemplate(auditPrompt, {
    year: String(new Date().getFullYear()),
    enabledRules: '- ' + rulesText,
    text,
  });
}

export function buildGenerationPrompt(
  templateName: string,
  templateStructure: Record<string, unknown>,
  params: Record<string, string>,
  styleGuidance?: string
): string {
  const styleSection = styleGuidance
    ? `

${styleGuidance}`
    : '';

  return `你是一位熟悉"未来教育引领者"公众号风格的资深编辑。

当前使用的风格模板是：${templateName}
模板结构说明：${JSON.stringify(templateStructure, null, 2)}

用户提供的素材：
${JSON.stringify(params, null, 2)}
${styleSection}

请根据以上模板结构和素材，生成一篇完整的公众号推文。要求：
1. 语言风格贴合模板调性，遵循风格指南
2. 段落层次分明，适合手机屏幕阅读
3. 输出纯文本内容，不需要 HTML 标签
4. 在需要配图的位置标注【此处配图：配图说明】`;
}

export interface ImageGenerationResponse {
  created: number;
  data: Array<{
    url?: string;
    b64_json?: string;
    revised_prompt?: string;
  }>;
}

export interface ImageGenerationOptions {
  prompt: string;
  size?: '512x512' | '768x768' | '720x1280' | '1280x720' | '1024x1024';
  responseFormat?: 'url' | 'b64_json';
}

/**
 * 调用华东师大文生图 API 生成图片
 */
export async function callImageAPI(
  prompt: string,
  options?: ImageGenerationOptions,
  signal?: AbortSignal,
): Promise<ImageGenerationResponse> {
  if (signal?.aborted) throw new DOMException('任务已停止', 'AbortError');
  const settings = await loadSettings();
  if (signal?.aborted) throw new DOMException('任务已停止', 'AbortError');
  const userApiKey = loadUserApiKey();
  if (!isWebApp && (!settings.apiUrl || !(settings.apiKey || userApiKey))) {
    throw new Error('API 配置不完整，请先在设置中填写 API Key');
  }

  // Extract base URL from apiUrl (e.g., https://chat.ecnu.edu.cn/open/api/v1/chat/completions)
  const baseUrl = settings.apiUrl.replace(/\/open\/api\/v1\/chat\/completions$/, '').replace(/\/$/, '');
  const imageUrl = `${baseUrl}/open/api/v1/images/generations`;

  const requestBody = JSON.stringify({
    model: 'ecnu-image',
    prompt: prompt,
    size: options?.size || '1280x720',
    response_format: options?.responseFormat || 'url',
  });
  const requestHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${settings.apiKey || userApiKey}`,
  };

  const response = await proxyFetch(imageUrl, {
    method: 'POST',
    headers: requestHeaders,
    body: requestBody,
  }, signal, userApiKey);

  if (response.status !== 200) {
    parseErrorCodeAndHandleSession(response.status, response.body);
    throw new Error(`文生图 API 请求失败：${response.status} ${response.body}`);
  }

  try {
    return JSON.parse(response.body) as ImageGenerationResponse;
  } catch {
    throw new Error('文生图 API 返回数据格式异常');
  }
}
