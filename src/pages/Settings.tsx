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
import { Key, Save, Palette, BookOpen, Info, Sparkles, Shield, Library, Mail } from 'lucide-react';
import { loadSettings, saveAgentRuntimeMode, saveSettings } from '@/lib/settingsStorage';
import { setAgentRuntimeMode, type AgentRuntimeMode } from '@/lib/agentRuntimeMode';
import { showToast } from '@/components/ui/toaster';
import type { AppSettings } from '@/types';
import { track } from '@/lib/analytics';

function validateSettings(settings: AppSettings): string[] {
  const errors: string[] = [];

  // API URL validation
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

  // Model name validation — must not be empty
  if (!settings.modelName || !settings.modelName.trim()) {
    errors.push('模型名称不能为空');
  }

  // Email validation
  if (settings.imapEmail && settings.imapEmail.trim()) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(settings.imapEmail.trim())) {
      errors.push('邮箱地址格式不正确');
    }
  }

  // Brand color HEX validation
  if (settings.brandColor && settings.brandColor.trim()) {
    const hexRegex = /^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/;
    if (!hexRegex.test(settings.brandColor.trim())) {
      errors.push('品牌色格式不正确，请输入有效的 HEX 颜色值（如 #8B1A1A）');
    }
  }

  return errors;
}

export default function Settings({ onOpenMailbox }: { onOpenMailbox?: () => void }) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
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
    if (workspace) import('@/lib/browserDb').then(({ listImportableWorkspaces }) => listImportableWorkspaces(workspace)).then(sources => {
      setImportSources(sources);
      if (sources[0]) setImportSource(sources[0].key);
    }).catch(() => {});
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
    loadSettings()
      .then(updated => { setSettings(updated); setAgentRuntimeMode(updated.agentRuntime ?? 'legacy'); })
      .finally(() => setLoading(false));
  }, []);

  const loadSyncStatus = async () => {
    const db = await getDb();
    if (db.syncStatus) setSyncInfo(await db.syncStatus());
    if (db.syncConflicts) setSyncConflictRows(await db.syncConflicts());
  };
  useEffect(() => { loadSyncStatus().catch(console.error); }, []);

  const handleSync = async () => {
    const db = await getDb();
    if (!db.sync) return;
    setSyncBusy(true);
    try {
      const report = await db.sync();
      const updated = await loadSettings();
      setSettings(updated);
      setAgentRuntimeMode(updated.agentRuntime ?? 'legacy');
      await track('sync_completed', report).catch(console.error);
      await loadSyncStatus();
      showToast('同步完成', 'success');
    } catch (error) {
      const status = db.syncStatus ? await db.syncStatus() : null;
      const errorCode = error instanceof TypeError ? 'network_error' : error instanceof Error && /^sync_(push|pull)_failed$/.test(error.message) ? error.message : 'sync_failed';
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
      await saveSettings({ ...settings, apiUrl: settings.apiUrl.trim(), apiKey: settings.apiKey.trim(), modelName: settings.modelName.trim() });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch {
      showToast('保存失败，请检查浏览器存储空间', 'error');
    }
  };

  if (loading || !settings) {
    return (
      <div className="p-8 pb-12 max-w-4xl">
        <Skeleton className="h-8 w-48 mb-4" />
        <Skeleton className="h-4 w-72 mb-8" />
        <div className="space-y-4">
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-32 w-full rounded-lg" />
          <Skeleton className="h-24 w-full rounded-lg" />
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 pb-12 max-w-4xl">
      {/* 页面标题 */}
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-stone-900 tracking-tight">设置</h1>
        <p className="text-sm text-stone-500 mt-1">配置 API 参数和应用偏好</p>
      </div>

      {/* API 配置 */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-blue-50 flex items-center justify-center">
            <Key className="w-5 h-5 text-blue-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-stone-900">{isWebApp ? '模型配置' : '校内 API 配置'}</h2>
            <p className="text-sm text-stone-500">{isWebApp ? '支持校内模型和允许浏览器跨域请求的 OpenAI 兼容接口' : '配置学校大模型 API 访问参数'}</p>
          </div>
        </div>
        <div className="space-y-4 p-6 bg-white border border-stone-200 rounded-lg">
          <p className="text-xs leading-relaxed text-stone-500">模型请求由 FoeFlow 后端固定转发，浏览器不保存 API Key。</p>
          <div className="space-y-2">
            <Label htmlFor="model-name">模型名称</Label>
            <Input
              id="model-name"
              value={settings.modelName}
              onChange={(e) => setSettings({ ...settings, modelName: e.target.value })}
              placeholder="qwen-max"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="pricing-json">模型单价（可选，每千 token）</Label>
            <Input
              id="pricing-json"
              value={settings.pricingJson ?? ''}
              onChange={(e) => setSettings({ ...settings, pricingJson: e.target.value })}
              placeholder='{"inputPer1k":0.01,"outputPer1k":0.02}'
            />
            <p className="text-xs text-stone-400">留空则仅显示 token，不估算金额。</p>
          </div>
        </div>
      </div>

      {isWebApp && (
        <div className="mb-8 flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={testing || !settings.modelName} onClick={async () => {
            const errors = validateSettings(settings);
            if (errors.length) { errors.forEach((error) => showToast(error, 'error')); return; }
            setTesting(true);
            try {
              await callSchoolLLM([{ role: 'user', content: '请只回复 OK' }], 0, 16, undefined, {
                ...settings, modelName: settings.modelName.trim(),
              });
              showToast('模型连接成功', 'success');
            } catch (error) {
              showToast(error instanceof Error ? error.message : '模型连接失败', 'error');
            } finally {
              setTesting(false);
            }
          }}>{testing ? '正在连接…' : '测试模型连接'}</Button>
          <span className="text-xs text-stone-500">测试会发送一条短请求，不会保存设置。</span>
        </div>
      )}

      <section className="mb-8 rounded-lg border border-stone-200 bg-white p-5">
        <h2 className="text-base font-semibold text-stone-900">Agent 运行模式</h2>
        <div className="mt-3 space-y-2">
          <Label htmlFor="agent-runtime">新运行使用</Label>
          <Select value={settings.agentRuntime ?? 'legacy'} onValueChange={value => {
            const mode = value as AgentRuntimeMode;
            setSettings({ ...settings, agentRuntime: mode });
            void saveAgentRuntimeMode(mode).catch(() => showToast('运行模式已生效，但保存失败，请重试', 'error'));
          }}>
            <SelectTrigger id="agent-runtime" aria-label="Agent 运行模式" className="w-full"><SelectValue>{settings.agentRuntime === 'loop' ? 'loop · 通用对话流' : 'legacy · 旧流程'}</SelectValue></SelectTrigger>
            <SelectContent>
              <SelectItem value="loop">loop · 通用对话流</SelectItem>
              <SelectItem value="legacy">legacy · 旧流程</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <p className="mt-3 text-sm leading-relaxed text-stone-600">loop 使用自然语言与结构化工具循环；legacy 使用原有分阶段控制器。只影响新运行，旧会话数据不变。选择后立即保存并生效。</p>
      </section>

      <section className="mb-8 rounded-lg border border-stone-200 bg-white p-5">
        <h2 className="text-base font-semibold text-stone-900">云端同步</h2>
        <p className="mt-2 text-sm text-stone-600">待同步 {syncInfo.pending} 条；待处理冲突 {syncInfo.conflicts} 条；最近同步：{syncInfo.lastSyncedAt ? new Date(syncInfo.lastSyncedAt).toLocaleString() : '尚未同步'}</p>
        <Button className="mt-3" type="button" variant="outline" disabled={syncBusy} onClick={handleSync}>{syncBusy ? '同步中…' : '立即同步'}</Button>
        {syncConflictRows.map(conflict => <div key={`${conflict.table}:${conflict.id}`} className="mt-3 flex flex-wrap items-center gap-2 text-sm text-stone-600">
          <span>{conflict.table} / {conflict.id}</span>
          <Button size="sm" variant="outline" onClick={async () => { const db = await getDb(); await db.resolveConflict?.(conflict.table, conflict.id, true); await loadSyncStatus(); }}>保留本地</Button>
          <Button size="sm" variant="outline" onClick={async () => { const db = await getDb(); await db.resolveConflict?.(conflict.table, conflict.id, false); await loadSyncStatus(); }}>保留云端</Button>
        </div>)}
      </section>

      {importSources.length > 0 && <section className="mb-8 rounded-lg border border-stone-200 bg-white p-5">
        <h2 className="text-base font-semibold text-stone-900">导入本地旧数据</h2>
        <p className="mt-2 text-sm text-stone-600">合并未登录快照或其它本地工作区；相同内容跳过，正文冲突另存副本，设置保留当前值，原快照不删除。</p>
        <select aria-label="导入来源" value={importSource} onChange={event => setImportSource(event.target.value)} className="mt-3 rounded border border-stone-200 px-2 py-1 text-sm">
          {importSources.map(source => <option key={source.key} value={source.key}>{source.label}</option>)}
        </select>
        <Button className="mt-3 ml-2" type="button" variant="outline" disabled={importing} onClick={importLegacy}>导入旧版资料</Button>
      </section>}

      {/* 邮箱配置 */}
      {isWebApp && onOpenMailbox && (
        <section className="mb-8 rounded-lg border border-stone-200 bg-white p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold text-stone-900"><Mail className="size-4 text-amber-600" />163 邮箱配置</h2>
          <p className="mt-2 text-sm text-stone-600">登录邮件账号后，可连接邮箱并查看全部收件。</p>
          <Button className="mt-3" type="button" variant="outline" onClick={onOpenMailbox}>前往邮件箱</Button>
        </section>
      )}
      {/* 品牌色设置 */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-purple-50 flex items-center justify-center">
            <Palette className="w-5 h-5 text-purple-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-stone-900">品牌色</h2>
            <p className="text-sm text-stone-500">自定义应用主题色（默认华师大红）</p>
          </div>
        </div>
        <div className="p-6 bg-white border border-stone-200 rounded-lg">
          <div className="flex items-center gap-4">
            <div
              className="w-12 h-12 rounded-lg border border-stone-200 flex-shrink-0"
              style={{ backgroundColor: settings.brandColor }}
            />
            <div className="flex-1 space-y-2">
              <Label htmlFor="brand-color">颜色值（HEX）</Label>
              <Input
                id="brand-color"
                value={settings.brandColor}
                onChange={(e) => setSettings({ ...settings, brandColor: e.target.value })}
                placeholder="#8B1A1A"
              />
            </div>
          </div>
        </div>
      </div>

      {/* 使用指南 */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-green-50 flex items-center justify-center">
            <BookOpen className="w-5 h-5 text-green-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-stone-900">使用指南</h2>
            <p className="text-sm text-stone-500">各功能模块的简要说明</p>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-5 bg-white border border-stone-200 rounded-lg">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <h3 className="font-semibold text-stone-800 text-sm">文章生成器</h3>
            </div>
            <p className="text-sm text-stone-600 leading-relaxed">
              与 AI 对话共创推文内容。左侧为对话区，右侧实时显示排版预览。对话完成后点击「智能排版」即可生成可直接复制到秀米的 HTML 代码。
            </p>
          </div>
          <div className="p-5 bg-white border border-stone-200 rounded-lg">
            <div className="flex items-center gap-2 mb-3">
              <Shield className="w-4 h-4 text-red-600" />
              <h3 className="font-semibold text-stone-800 text-sm">智能审核</h3>
            </div>
            <p className="text-sm text-stone-600 leading-relaxed">
              {isWebApp ? '粘贴文字或上传截图，使用已配置的模型检查推文。秀米链接请先复制文字或截图。' : '支持输入文字、粘贴秀米链接或上传截图三种方式。AI 会自动检查错别字、语法错误、敏感词、逻辑矛盾等常见问题。'}
            </p>
          </div>
          <div className="p-5 bg-white border border-stone-200 rounded-lg">
            <div className="flex items-center gap-2 mb-3">
              <Library className="w-4 h-4 text-amber-600" />
              <h3 className="font-semibold text-stone-800 text-sm">工作台</h3>
            </div>
            <p className="text-sm text-stone-600 leading-relaxed">
              {isWebApp ? '管理文章、草稿和审核历史，也可在浏览器内压缩图片。资料不会跨设备同步。' : '管理公众号文章素材。支持添加文章、搜索查找、展开查看详情。'}
            </p>
          </div>
        </div>
      </div>

      {/* 关于 */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg bg-stone-50 flex items-center justify-center">
            <Info className="w-5 h-5 text-stone-600" />
          </div>
          <div>
            <h2 className="text-lg font-semibold text-stone-900">关于</h2>
            <p className="text-sm text-stone-500">应用信息</p>
          </div>
        </div>
        <div className="p-6 bg-white border border-stone-200 rounded-lg space-y-3">
          <div className="flex justify-between items-center">
            <span className="text-sm text-stone-600">应用名称</span>
            <span className="text-sm font-medium text-stone-900">FoeFlow</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-stone-600">版本</span>
            <span className="text-sm font-medium text-stone-900">{isWebApp ? '0.1.1 · Web' : '0.1.1'}</span>
          </div>
          <div className="flex justify-between items-center">
            <span className="text-sm text-stone-600">开发者</span>
            <span className="text-sm font-medium text-stone-900">Violet·致义无反顾的自己</span>
          </div>
          <div className="pt-3 border-t border-stone-100">
            <p className="text-xs text-stone-400 leading-relaxed">
              面向公众号运营的浏览器工作台。文稿和设置存储在此浏览器；使用 AI 时，相关素材会发送给配置的模型服务。
            </p>
          </div>
        </div>
      </div>

      {/* 保存按钮 */}
      <div className="flex items-center gap-4 pt-4 border-t border-stone-200">
        <Button
          onClick={handleSave}
          disabled={saved}
          className="bg-red-600 hover:bg-red-700 text-white px-8"
        >
          {saved ? (
            <>
              <span aria-hidden="true" className="text-green-300 mr-2">✓</span>
              已保存
            </>
          ) : (
            <>
              <Save className="w-4 h-4 mr-2" />
              保存设置
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
