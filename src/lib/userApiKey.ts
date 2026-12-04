import { currentWebWorkspace } from '@/lib/webWorkspace';

const KEY_PREFIX = 'foeflow_user_api_key';

function storageKey(workspace?: string | null): string {
  const ws = (workspace ?? currentWebWorkspace() ?? '').trim();
  return ws ? `${KEY_PREFIX}:${ws}` : KEY_PREFIX;
}

export function loadUserApiKey(workspace?: string | null): string {
  if (typeof localStorage === 'undefined') return '';
  try {
    return (localStorage.getItem(storageKey(workspace)) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveUserApiKey(apiKey: string, workspace?: string | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const trimmed = apiKey.trim();
    const key = storageKey(workspace);
    if (trimmed) {
      localStorage.setItem(key, trimmed);
    } else {
      localStorage.removeItem(key);
      localStorage.removeItem(KEY_PREFIX);
    }
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchServerModelConfigured(): Promise<boolean> {
  try {
    if (typeof fetch === 'undefined') return false;
    const ws = (currentWebWorkspace() ?? '').trim();
    const res = await fetch(`${import.meta.env.BASE_URL}model/config`, {
      method: 'GET',
      headers: ws ? { 'X-FoeFlow-Workspace': ws } : undefined,
      credentials: 'same-origin',
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { configured?: boolean };
    return Boolean(data.configured);
  } catch {
    return false;
  }
}
