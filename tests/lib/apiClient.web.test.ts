import { afterEach, describe, expect, it, vi } from 'vitest';
import { callSchoolLLM } from '../../src/lib/apiClient';

vi.mock('@/lib/platform', () => ({ isWebApp: true, publicAsset: (name: string) => '/foeflow/' + name }));
vi.mock('@/lib/settingsStorage', () => ({ loadSettings: vi.fn(async () => ({ apiUrl: '', apiKey: '', modelName: 'ecnu-max' })) }));
vi.mock('@/lib/webWorkspace', () => ({ currentWebWorkspace: () => 'workspace-test' }));

afterEach(() => vi.unstubAllGlobals());

describe('web model proxy', () => {
  it('should use the authenticated backend without a browser API key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: 'ok' } }] })));
    vi.stubGlobal('fetch', fetchMock);
    await callSchoolLLM([{ role: 'user', content: 'test' }]);
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('/model/chat/completions');
    expect(options.headers.Authorization).toBeUndefined();
    expect(options.credentials).toBe('same-origin');
  });
});
