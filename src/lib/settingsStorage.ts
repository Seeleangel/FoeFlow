import { getDb } from '@/hooks/useDb';
import type { AppSettings } from '@/types';
import { setAgentRuntimeMode, type AgentRuntimeMode } from './agentRuntimeMode';
import { setCachedEditorialProfileMd } from './editorialProfile';

const DEFAULT_SETTINGS: AppSettings = {
  apiUrl: 'https://chat.ecnu.edu.cn/open/api/v1/chat/completions',
  apiKey: '',
  modelName: 'ecnu-max',
  brandColor: '#8B1A1A',
  enabledAuditRules: [
    'typo',
    'punctuation',
    'sensitive_words',
    'notification_completeness',
    'date_consistency',
    'logic_conflict',
    'copyright_image',
    'portrait_rights',
    'political_risk',
    'paragraph_length',
    'image_alt',
    'structure_clarity',
  ],
  hasSeenWelcome: false,
  imapEmail: '',
  imapAuthCode: '',
  imapPollInterval: 5,
  pricingJson: '',
  agentRuntime: 'loop',
  fastModelName: '',
  layoutModelName: '',
  editorialProfileMd: '',
};

export async function loadSettings(): Promise<AppSettings> {
  const db = await getDb();
  const rows = await db.select<{ key: string; value: string }[]>(
    'SELECT key, value FROM settings'
  );
  const map = new Map(rows.map((r) => [r.key, r.value]));

  let enabledAuditRules = DEFAULT_SETTINGS.enabledAuditRules;
  const rawRules = map.get('enabledAuditRules');
  if (rawRules) {
    try {
      const parsed = JSON.parse(rawRules);
      if (Array.isArray(parsed)) {
        enabledAuditRules = parsed;
      }
    } catch {
      // ignore parse error, use default
    }
  }

  const imapPollIntervalRaw = map.get('imapPollInterval');
  if (map.has('apiKey') || map.has('imapAuthCode')) {
    await db.execute("DELETE FROM settings WHERE key IN ('apiKey', 'imapAuthCode')");
  }
  const imapPollInterval = imapPollIntervalRaw ? parseInt(imapPollIntervalRaw, 10) : DEFAULT_SETTINGS.imapPollInterval;

  const editorialProfileMd = map.get('editorialProfileMd') ?? '';
  setCachedEditorialProfileMd(editorialProfileMd);

  return {
    apiUrl: map.get('apiUrl') ?? DEFAULT_SETTINGS.apiUrl,
    apiKey: '',
    modelName: map.get('modelName') ?? DEFAULT_SETTINGS.modelName,
    brandColor: map.get('brandColor') ?? DEFAULT_SETTINGS.brandColor,
    enabledAuditRules,
    hasSeenWelcome: map.get('hasSeenWelcome') === 'true',
    imapEmail: map.get('imapEmail') ?? DEFAULT_SETTINGS.imapEmail,
    imapAuthCode: '',
    imapPollInterval: Number.isNaN(imapPollInterval) ? DEFAULT_SETTINGS.imapPollInterval : imapPollInterval,
    pricingJson: map.get('pricingJson') ?? '',
    agentRuntime: map.get('agentRuntime') === 'legacy' ? 'legacy' : 'loop',
    fastModelName: map.get('fastModelName') ?? '',
    layoutModelName: map.get('layoutModelName') ?? '',
    editorialProfileMd,
  };
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const db = await getDb();
  const entries = [
    ['apiUrl', settings.apiUrl],
    ['modelName', settings.modelName],
    ['brandColor', settings.brandColor],
    ['enabledAuditRules', JSON.stringify(settings.enabledAuditRules)],
    ['hasSeenWelcome', settings.hasSeenWelcome ? 'true' : 'false'],
    ['imapEmail', settings.imapEmail ?? ''],
    ['imapPollInterval', String(settings.imapPollInterval ?? 5)],
    ['pricingJson', settings.pricingJson ?? ''],
    ['agentRuntime', settings.agentRuntime ?? 'loop'],
    ['fastModelName', settings.fastModelName ?? ''],
    ['layoutModelName', settings.layoutModelName ?? ''],
    ['editorialProfileMd', settings.editorialProfileMd ?? ''],
  ];
  for (const [key, value] of entries) {
    await db.execute(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      [key, value],
      { table: 'settings', ids: [key], deleted: false },
    );
  }
  setAgentRuntimeMode(settings.agentRuntime ?? 'loop');
  setCachedEditorialProfileMd(settings.editorialProfileMd);
}

export async function saveAgentRuntimeMode(mode: AgentRuntimeMode): Promise<void> {
  setAgentRuntimeMode(mode);
  const db = await getDb();
  await db.execute('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', ['agentRuntime', mode], { table: 'settings', ids: ['agentRuntime'], deleted: false });
}
