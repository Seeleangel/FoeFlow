import { currentWebWorkspace } from '@/lib/webWorkspace';

const KEY_PREFIX = 'foeflow_user_api_key';

function storageKey(workspace?: string | null): string {
  const ws = (workspace ?? currentWebWorkspace() ?? '').trim();
  return ws ? `${KEY_PREFIX}:${ws}` : KEY_PREFIX;
}

export function loadUserApiKey(workspace?: string | null): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    const scoped = (localStorage.getItem(storageKey(workspace)) ?? '').trim();
    if (scoped) return scoped;
    return (localStorage.getItem(KEY_PREFIX) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveUserApiKey(apiKey: string, workspace?: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const trimmed = apiKey.trim();
    const key = storageKey(workspace);
    if (trimmed) localStorage.setItem(key, trimmed);
    else localStorage.removeItem(key);
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchConfiguredApiKey(): Promise<string> {
  try {
    const local = loadUserApiKey();
    if (local || typeof fetch === 'undefined') return local;
    const ws = (currentWebWorkspace() ?? '').trim();
    const res = await fetch(`${import.meta.env.BASE_URL}model/config`, {
      method: 'GET',
      headers: ws ? { 'X-FoeFlow-Workspace': ws } : undefined,
      credentials: 'same-origin',
    });
    if (!res.ok) return '';
    const data = (await res.json()) as { apiKey?: string };
    const serverKey = (data.apiKey ?? '').trim();
    if (serverKey) saveUserApiKey(serverKey);
    return serverKey;
  } catch {
    return '';
  }
}
