import { describe, it, expect, vi, afterEach } from 'vitest';
import { buildAuditPrompt, buildGenerationPrompt, callImageAPI, callSchoolLLM } from '../../src/lib/apiClient';
import { saveUserApiKey } from '../../src/lib/userApiKey';

afterEach(() => vi.unstubAllGlobals());

describe('buildAuditPrompt', () => {
  it('should include rule descriptions instead of bare keys', async () => {
    const prompt = await buildAuditPrompt('这是一篇测试推文', ['typo', 'sensitive_words']);
    expect(prompt).toContain('错别字检查');
    expect(prompt).toContain('typo：错别字检查');
    expect(prompt).toContain('敏感词审查');
    expect(prompt).not.toContain('typo, sensitive_words');
    expect(prompt).toContain('这是一篇测试推文');
    expect(prompt).toContain('"coverage"');
    expect(prompt).toContain('"issues"');
  });
});

describe('buildGenerationPrompt', () => {
  it('should include template name and params', () => {
    const prompt = buildGenerationPrompt(
      '活动通知模板',
      { intro: '简短引入', body: '分点说明' },
      { title: '春季读书会', time: '3 月 15 日' }
    );
    expect(prompt).toContain('活动通知模板');
    expect(prompt).toContain('春季读书会');
    expect(prompt).toContain('此处配图');
  });
});

describe('callSchoolLLM metadata', () => {
  const configuration = { apiUrl: 'https://example.test/v1/chat/completions', apiKey: 'test-only', modelName: 'test-model' };
  const messages = [{ role: 'user' as const, content: '审核' }];

  it('should return token usage, latency, and model name', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '[]' } }],
      model: 'deepseek-flash',
      usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 },
    }))));
    const result = await callSchoolLLM(messages, undefined, undefined, undefined, configuration);
    expect(result.content).toBe('[]');
    expect(result.usage).toEqual({ promptTokens: 12, completionTokens: 3, totalTokens: 15 });
    expect(result.latencyMs).toEqual(expect.any(Number));
    expect(result.modelName).toBe('test-model');
    expect(result.responseModelName).toBe('deepseek-flash');
  });

  it('should accept responses without usage metadata', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      choices: [{ message: { content: '[]' } }],
    }))));
    const result = await callSchoolLLM(messages, undefined, undefined, undefined, configuration);
    expect(result.content).toBe('[]');
    expect(result.usage).toBeNull();
    expect(result.latencyMs).toEqual(expect.any(Number));
  });
});

describe('callImageAPI AbortSignal', () => {
  afterEach(() => saveUserApiKey(''));

  it('propagates AbortSignal to fetch and rejects promptly when aborted', async () => {
    saveUserApiKey('test-only');
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    }));
    vi.stubGlobal('fetch', fetchMock);

    const controller = new AbortController();
    const pending = callImageAPI('test prompt', { prompt: 'test prompt', size: '1280x720' }, controller.signal);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
