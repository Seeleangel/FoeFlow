import { initDb, getDb } from '@/hooks/useDb';
import { currentWebWorkspace } from '@/lib/webWorkspace';
import { isWebApp } from '@/lib/platform';
import { callSchoolLLM } from '@/lib/apiClient';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Eye, EyeOff, Save } from 'lucide-react';
import { loadSettings, saveSettings } from '@/lib/settingsStorage';
import { DEFAULT_EDITORIAL_PROFILE_MD } from '@/lib/editorialProfile';
import { fetchServerModelConfigured, loadUserApiKey, saveUserApiKey } from '@/lib/userApiKey';
import { showToast } from '@/components/ui/toaster';
import type { AppSettings } from '@/types';
import { track } from '@/lib/analytics';

function validateSettings(settings: AppSettings): string[] {
  const errors: string[] = [];

  if (settings.apiUrl && settings.apiUrl.trim()) {
    try {
      const url = new URL(settings.apiUrl.trim());
      if (isWebApp && (url.protocol !== 'https:' || url.username || url.password)) {
        errors.push('网页版需使用不含账号密码的 HTTPS API 地址');
      }
    } catch {
      errors.push('API 地址格式不正确，请输入有效的 URL（如 https://api.example.com）');
    }
  }

  if (!settings.modelName || !settings.modelName.trim()) {
    errors.push('模型名称不能为空');
  }

  return errors;
}

const GUIDE_ITEMS = [
  {
    title: '创作 Agent',
    body: '对话共创与现有稿件审校一体。自动检索学部范文语料与专题资料、按文体自适应追问、执行 12 项规则审核与秀米四色排版；支持右侧预览区光标直编与自然语言版式微调，确认成稿后一键复制秀米 HTML、存草稿或导出 Word。',
  },
  {
    title: '工作台',
    body: '内置 330+ 篇华东师大教育学部「未来教育引领者」精选推文语料，支持多列卡片筛选与沉浸式浮层阅读；新增自建素材可打标联动 Agent 文风萃取；草稿箱支持富文本与纯文本双视图预览，并提供审核历史与图片压缩工具。',
  },
  {
    title: '邮件箱',
    body: '在「邮件箱」页直接绑定 163 办公邮箱，在线浏览、筛选征稿与投稿邮件并下载附件素材，无需在设置页重复配置。',
  },
  {
    title: '多端同步与离线保护',
    body: '文稿、自建素材与创作会话实时保存在浏览器本地数据库（SQL.js + IndexedDB），支持通过「云端同步」跨设备增量同步并自动保护并发修改。',
  },
] as const;

export default function Settings({ onOpenMailbox }: { onOpenMailbox?: () => void } = {}) {
  void onOpenMailbox;
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [userApiKey, setUserApiKey] = useState(() => loadUserApiKey());
  const [serverKeyConfigured, setServerKeyConfigured] = useState<boolean | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [importSources, setImportSources] = useState<{ key: string; label: string }[]>([]);
  const [importSource, setImportSource] = useState('');
  const [importing, setImporting] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncInfo, setSyncInfo] = useState({ pending: 0, conflicts: 0, lastSyncedAt: null as number | null });
  const [syncConflictRows, setSyncConflictRows] = useState<{ table: string; id: string }[]>([]);

  useEffect(() => {
    const workspace = currentWebWorkspace();
    if (workspace) {
      import('@/lib/browserDb')
        .then(({ listImportableWorkspaces }) => listImportableWorkspaces(workspace))
        .then((sources) => {
          setImportSources(sources);
          if (sources[0]) setImportSource(sources[0].key);
        })
        .catch(() => {});
    }
  }, []);

  async function importLegacy() {
    const workspace = currentWebWorkspace();
    if (!workspace || importing) return;
    setImporting(true);
    try {
      const { importLegacyWorkspace } = await import('@/lib/browserDb');
      await importLegacyWorkspace(workspace, importSource);
      await initDb();
      const updated = await loadSettings();
      setSettings(updated);
      setImportSources([]);
      showToast('已导入旧版工作区。模型密钥需重新填写。', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '无法导入旧版工作区', 'error');
    } finally {
      setImporting(false);
    }
  }

  useEffect(() => {
    const existing = loadUserApiKey();
    if (existing) setUserApiKey(existing);
    void fetchServerModelConfigured().then(setServerKeyConfigured);
    loadSettings()
      .then((updated) => {
        setSettings(updated);
      })
      .finally(() => setLoading(false));
  }, []);

  const loadSyncStatus = async () => {
    const db = await getDb();
    if (db.syncStatus) setSyncInfo(await db.syncStatus());
    if (db.syncConflicts) setSyncConflictRows(await db.syncConflicts());
  };
  useEffect(() => {
    loadSyncStatus().catch(console.error);
  }, []);

  const handleSync = async () => {
    const db = await getDb();
    if (!db.sync) return;
    setSyncBusy(true);
    try {
      const report = await db.sync();
      const updated = await loadSettings();
      setSettings(updated);
      await track('sync_completed', report).catch(console.error);
      await loadSyncStatus();
      showToast('同步完成', 'success');
    } catch (error) {
      const status = db.syncStatus ? await db.syncStatus() : null;
      let errorCode = 'sync_failed';
      if (error instanceof TypeError) {
        errorCode = 'network_error';
      } else if (error instanceof Error && /^sync_(push|pull)_failed$/.test(error.message)) {
        errorCode = error.message;
      }
      await track('sync_failed', { deviceId: status?.deviceId ?? 'uninitialized', errorCode }).catch(console.error);
      showToast('同步失败，离线修改仍保留，稍后重试', 'error');
    } finally {
      setSyncBusy(false);
    }
  };

  const handleSave = async () => {
    if (!settings) return;
    const validationErrors = validateSettings(settings);
    if (validationErrors.length > 0) {
      validationErrors.forEach((err) => showToast(err, 'error'));
      return;
    }
    try {
      saveUserApiKey(userApiKey);
      await saveSettings({
        ...settings,
        apiUrl: settings.apiUrl.trim(),
        apiKey: '',
        modelName: settings.modelName.trim(),
        fastModelName: settings.fastModelName?.trim() ?? '',
        layoutModelName: settings.layoutModelName?.trim() ?? '',
        editorialProfileMd: settings.editorialProfileMd?.trim() ?? '',
      });
      setSaved(true);
      showToast('设置已保存', 'success');
      setTimeout(() => setSaved(false), 2000);
    } catch {
      showToast('保存失败，请检查浏览器存储空间', 'error');
    }
  };

  const handleTestConnection = async () => {
    if (!settings) return;
    const errors = validateSettings(settings);
    if (errors.length) {
      errors.forEach((error) => showToast(error, 'error'));
      return;
    }
    setTesting(true);
    try {
      await callSchoolLLM([{ role: 'user', content: '请只回复 OK' }], 0, 16, undefined, {
        apiUrl: settings.apiUrl,
        apiKey: userApiKey.trim(),
        modelName: settings.modelName.trim(),
      });
      showToast('模型连接成功', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : '模型连接失败', 'error');
    } finally {
      setTesting(false);
    }
  };

  if (loading || !settings) {
    return (
      <div className="p-8 pb-12 max-w-4xl mx-auto">
        <Skeleton className="h-8 w-32 mb-6" />
        <div className="space-y-4">
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 pb-12 max-w-4xl mx-auto">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-stone-900 tracking-tight">设置</h1>
      </div>

      {/* 模型配置 */}
      <section className="bg-white border border-stone-200/90 rounded-xl p-6 mb-6">
        <h2 className="text-base font-semibold text-stone-900 mb-4">模型配置</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label htmlFor="model-name">模型名称</Label>
            <Input
              id="model-name"
              name="modelName"
              value={settings.modelName}
              onChange={(e) => setSettings({ ...settings, modelName: e.target.value })}
              placeholder="ecnu-max"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="api-key">API Key</Label>
            <div className="relative">
              <Input
                id="api-key"
                name="apiKey"
                type={showApiKey ? 'text' : 'password'}
                value={userApiKey}
                onChange={(e) => setUserApiKey(e.target.value)}
                placeholder="填写个人 API Key（留空则使用默认密钥）"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-describedby="api-key-note"
                className="pr-9"
              />
              <button
                type="button"
                aria-pressed={showApiKey}
                aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                onClick={() => setShowApiKey((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center px-2.5 text-stone-400 hover:text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-400 rounded-r-md"
              >
                {showApiKey ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="fast-model-name">轻量阶段模型（可选）</Label>
            <Input
              id="fast-model-name"
              name="fastModelName"
              value={settings.fastModelName ?? ''}
              onChange={(e) => setSettings({ ...settings, fastModelName: e.target.value })}
              placeholder="留空则默认使用主模型（用于审核、交付检查）"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="layout-model-name">创意排版模型（可选）</Label>
            <Input
              id="layout-model-name"
              name="layoutModelName"
              value={settings.layoutModelName ?? ''}
              onChange={(e) => setSettings({ ...settings, layoutModelName: e.target.value })}
              placeholder="留空则默认使用主模型（用于创意 HTML 排版）"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
        </div>
        <p id="api-key-note" className="text-xs text-stone-500 mt-3 leading-relaxed">
          密钥仅保存在当前浏览器的个人工作区中，不会上传至云端同步库。
          {serverKeyConfigured === true && !userApiKey.trim() && '（服务端已配置默认密钥，留空即可直接使用）'}
          {serverKeyConfigured === false && !userApiKey.trim() && '（服务端未配置默认密钥，请填写个人 API Key）'}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 mt-4 border-t border-stone-100">
          <Button
            type="button"
            variant="outline"
            disabled={testing || !settings.modelName.trim()}
            onClick={handleTestConnection}
          >
            {testing ? '正在连接…' : '测试模型连接'}
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={saved}
            className="bg-red-600 hover:bg-red-700 text-white px-6"
          >
            <Save className="w-4 h-4 mr-2" aria-hidden="true" />
            {saved ? '已保存' : '保存设置'}
          </Button>
        </div>
      </section>

      {/* 公众号写作 Skill */}
      <section className="bg-white border border-stone-200/90 rounded-xl p-6 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-base font-semibold text-stone-900">公众号写作 Skill（Markdown）</h2>
            <p className="text-xs text-stone-500 mt-1">
              外置配置创作角色定位、口径规范与品牌词库；保存后即时注入创作 Agent 与文风萃取。
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setSettings({ ...settings, editorialProfileMd: '' })}
          >
            恢复默认
          </Button>
        </div>
        <textarea
          aria-label="公众号写作 Skill（Markdown）"
          rows={9}
          value={settings.editorialProfileMd || DEFAULT_EDITORIAL_PROFILE_MD}
          onChange={(e) => setSettings({ ...settings, editorialProfileMd: e.target.value })}
          className="w-full rounded-lg border border-stone-200 bg-stone-50/70 p-3 font-mono text-xs leading-5 text-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
        />
      </section>

      {/* 云端同步 */}
      <section className="bg-white border border-stone-200/90 rounded-xl p-6 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-stone-900">云端同步</h2>
            <p className="text-sm text-stone-600 mt-1">
              待同步 {syncInfo.pending} 条，待处理冲突 {syncInfo.conflicts} 条，最近同步：
              {syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : '尚未同步'}
            </p>
          </div>
          <Button type="button" variant="outline" disabled={syncBusy} onClick={handleSync}>
            {syncBusy ? '同步中…' : '立即同步'}
          </Button>
        </div>
        {syncConflictRows.length > 0 && (
          <div className="motion-panel-enter mt-4 pt-3 border-t border-stone-100 space-y-2">
            {syncConflictRows.map((conflict) => (
              <div
                key={`${conflict.table}:${conflict.id}`}
                className="flex flex-wrap items-center justify-between gap-2 text-sm text-stone-600"
              >
                <span>
                  {conflict.table} / {conflict.id}
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const db = await getDb();
                      await db.resolveConflict?.(conflict.table, conflict.id, true);
                      await loadSyncStatus();
                    }}
                  >
                    保留本地
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={async () => {
                      const db = await getDb();
                      await db.resolveConflict?.(conflict.table, conflict.id, false);
                      await loadSyncStatus();
                    }}
                  >
                    保留云端
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {importSources.length > 0 && (
        <section className="motion-panel-enter bg-white border border-stone-200/90 rounded-xl p-6 mb-6">
          <h2 className="text-base font-semibold text-stone-900 mb-2">导入本地旧数据</h2>
          <p className="text-sm text-stone-600 mb-4">
            相同内容跳过，正文冲突另存副本，设置保留当前值，原快照不删除。
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              value={importSource}
              onValueChange={(value) => {
                if (value) setImportSource(value);
              }}
            >
              <SelectTrigger aria-label="导入来源" className="w-full sm:w-72">
                <SelectValue placeholder="选择导入来源">
                  {importSources.find((source) => source.key === importSource)?.label ?? importSource}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {importSources.map((source) => (
                  <SelectItem key={source.key} value={source.key}>
                    {source.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" disabled={importing} onClick={importLegacy}>
              导入旧版资料
            </Button>
          </div>
        </section>
      )}

      {/* 使用指南 */}
      <section className="mb-6">
        <h2 className="text-base font-semibold text-stone-900 mb-3">使用指南</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          {GUIDE_ITEMS.map((item) => (
            <div key={item.title} className="p-5 bg-white border border-stone-200/90 rounded-xl">
              <h3 className="font-semibold text-stone-900 text-sm mb-2">{item.title}</h3>
              <p className="text-sm text-stone-600 leading-relaxed">{item.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 关于 */}
      <section className="bg-white border border-stone-200/90 rounded-xl p-6">
        <h2 className="text-base font-semibold text-stone-900 mb-3">关于</h2>
        <dl className="divide-y divide-stone-100 text-sm">
          <div className="flex justify-between items-center py-2.5">
            <dt className="text-stone-600">应用名称</dt>
            <dd className="font-medium text-stone-900">FoeFlow·未来教育引领者新媒体工作台</dd>
          </div>
          <div className="flex justify-between items-center py-2.5">
            <dt className="text-stone-600">当前版本</dt>
            <dd className="font-medium text-stone-900">{isWebApp ? '0.2.0 (Web)' : '0.2.0'}</dd>
          </div>
          <div className="flex justify-between items-center py-2.5">
            <dt className="text-stone-600">默认模型与语料</dt>
            <dd className="font-medium text-stone-900">ChatECNU (ecnu-max) / 教育学部官方精选推文语料库</dd>
          </div>
          <div className="flex justify-between items-center py-2.5">
            <dt className="text-stone-600">开发者</dt>
            <dd className="font-medium text-stone-900">Violet·致义无反顾的自己</dd>
          </div>
        </dl>
        <div className="pt-3 mt-1 border-t border-stone-100">
          <p className="text-xs text-stone-500 leading-relaxed">
            文稿、素材与个人 API Key 均按工作区隔离存储在当前浏览器本地；仅在调用 AI 生成、审校或专题检索时将必要上下文发送至所配置的模型接口。
          </p>
        </div>
      </section>
    </div>
  );
}
