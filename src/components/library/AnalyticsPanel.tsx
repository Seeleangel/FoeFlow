import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getAnalyticsMetrics, type AnalyticsMetrics } from '@/lib/analyticsMetrics';
import { exportAnalyticsCsv, exportAnalyticsJson } from '@/lib/analyticsExport';
import { exportGoldenCandidates, exportRejectedBadCases } from '@/lib/goldenExport';
import { retainAuditRecords, enforceRetention } from '@/lib/analyticsRetention';

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

export default function AnalyticsPanel() {
  const [metrics, setMetrics] = useState<AnalyticsMetrics | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [exporting, setExporting] = useState(false);
  const range = {
    ...(startDate ? { startAt: new Date(startDate + 'T00:00:00').getTime() } : {}),
    ...(endDate ? { endAt: new Date(endDate + 'T23:59:59.999').getTime() } : {}),
  };
  const load = () => getAnalyticsMetrics(range).then(setMetrics).catch(console.error);
  useEffect(() => { load(); }, []);

  const exportFile = async (format: 'json' | 'csv') => {
    setExporting(true);
    try {
      const content = format === 'json' ? await exportAnalyticsJson(range) : await exportAnalyticsCsv(range);
      download(`foeflow-analytics.${format}`, content, format === 'json' ? 'application/json' : 'text/csv');
    } finally {
      setExporting(false);
    }
  };

  const exportGolden = async () => {
    try {
      const { content, warnings } = await exportGoldenCandidates();
      download('foeflow-online-golden.json', content, 'application/json');
      if (warnings.length) alert(`已跳过 ${warnings.length} 条问题：\n${warnings.join('\n')}`);
    }
    catch (error) { alert(error instanceof Error ? error.message : '无法导出黄金集'); }
  };
  const exportBadCases = async () => download('foeflow-rejected-bad-cases.csv', await exportRejectedBadCases(), 'text/csv');
  const cleanupAudits = async () => {
    if (!window.confirm('请先导出需要保留的数据。确认仅保留最新 1000 条审核记录？')) return;
    await retainAuditRecords();
    load();
  };

  const cleanupAnalytics = async () => {
    if (!window.confirm('清理会删除过期事件和运行。请先用本页导出按钮备份，确认继续？')) return;
    await enforceRetention();
    load();
  };

  return (
    <div className="space-y-5 py-4">
      <section className="flex flex-wrap items-end gap-3">
        <div><label className="text-xs text-stone-500 block mb-1">开始日期</label><Input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></div>
        <div><label className="text-xs text-stone-500 block mb-1">结束日期</label><Input type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></div>
        <Button variant="outline" onClick={load}>刷新</Button>
        <Button variant="outline" disabled={exporting} onClick={() => exportFile('json')}>导出 JSON</Button>
        <Button variant="outline" disabled={exporting} onClick={() => exportFile('csv')}>导出 CSV</Button>
        <Button variant="outline" onClick={exportGolden}>导出线上黄金集</Button>
        <Button variant="outline" onClick={exportBadCases}>导出驳回 bad cases</Button>
        <Button variant="outline" onClick={cleanupAudits}>审核保留 1000 条</Button>
        <Button variant="outline" onClick={cleanupAnalytics}>执行保留清理</Button>
      </section>

      <section className="p-5 border border-stone-200 rounded-lg bg-red-50">
        <p className="text-xs text-red-700">近 7 日交付成稿</p>
        <p className="text-3xl font-semibold text-red-900 mt-1">{metrics?.northStarWeeklyDeliveries ?? '—'}</p>
        <p className="text-xs text-red-700 mt-1">确认后完成保存、复制或导出的去重会话</p>
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        <section className="p-4 border border-stone-200 rounded-lg bg-white">
          <h3 className="text-sm font-semibold text-stone-800 mb-3">审核漏斗</h3>
          <dl className="space-y-2 text-sm"><div className="flex justify-between"><dt>提交</dt><dd>{metrics?.auditFunnel.submitted ?? '—'}</dd></div><div className="flex justify-between"><dt>审核完成</dt><dd>{metrics?.auditFunnel.completed ?? '—'}</dd></div><div className="flex justify-between"><dt>任一反馈</dt><dd>{metrics?.auditFunnel.feedback ?? '—'}</dd></div></dl>
        </section>
        <section className="p-4 border border-stone-200 rounded-lg bg-white">
          <h3 className="text-sm font-semibold text-stone-800 mb-3">写作漏斗</h3>
          <dl className="space-y-2 text-sm"><div className="flex justify-between"><dt>提交</dt><dd>{metrics?.writingFunnel.submitted ?? '—'}</dd></div><div className="flex justify-between"><dt>Agent ready</dt><dd>{metrics?.writingFunnel.ready ?? '—'}</dd></div><div className="flex justify-between"><dt>确认</dt><dd>{metrics?.writingFunnel.confirmed ?? '—'}</dd></div><div className="flex justify-between"><dt>交付</dt><dd>{metrics?.writingFunnel.delivered ?? '—'}</dd></div></dl>
        </section>
      </div>

      <section className="p-4 border border-stone-200 rounded-lg bg-white">
        <h3 className="text-sm font-semibold text-stone-800 mb-3">流失原因</h3>
        {metrics?.dropoffs.length ? <table className="w-full text-sm"><tbody>{metrics.dropoffs.map(item => <tr key={item.code} className="border-b border-stone-50 last:border-0"><td className="py-2 text-stone-600">{item.code}</td><td className="py-2 text-right text-stone-800">{item.count}</td></tr>)}</tbody></table> : <p className="text-sm text-stone-400">暂无流失记录</p>}
      </section>

      <section className="p-4 border border-stone-200 rounded-lg bg-white">
        <h3 className="text-sm font-semibold text-stone-800 mb-3">审核质量</h3>
        <p className="text-sm text-stone-600">反馈覆盖率：{metrics?.quality.coverage == null ? '—' : `${(metrics.quality.coverage * 100).toFixed(1)}%`}（{metrics?.quality.markedIssues}/{metrics?.quality.totalIssues}）</p>
        {metrics?.quality.coverage != null && metrics.quality.coverage < 0.5 && <p className="text-xs text-amber-700 mt-1">覆盖率较低，采纳率不能代表整体准确率。</p>}
        <table className="w-full text-xs mt-3"><tbody>{metrics?.quality.ruleStats.map(stat => <tr key={stat.ruleId ?? 'unassigned'} className="border-b border-stone-50 last:border-0"><td className="py-1.5">{stat.ruleId ?? '未归属'}</td><td className="py-1.5 text-right">采纳 {(stat.acceptanceRate * 100).toFixed(0)}% / 驳回 {(stat.rejectionRate * 100).toFixed(0)}%</td></tr>)}</tbody></table>
        <p className="text-xs text-stone-500 mt-3">理由码：{metrics ? Object.entries(metrics.quality.reasonCodes).map(([code, count]) => `${code} ${count}`).join(' · ') || '暂无' : '—'}</p>
        <p className="text-xs text-stone-500 mt-2">门禁 Pareto：{metrics?.quality.gatePareto.map(item => `${item.code} ${item.count}`).join(' · ') || '暂无'}</p>
        <p className="text-xs text-stone-500 mt-2">返工轮次：{metrics ? Object.entries(metrics.quality.rework).map(([round, count]) => `${round} 轮 ${count} 次`).join(' · ') : '—'}</p>
      </section>

      <section className="p-4 border border-stone-200 rounded-lg bg-white">
        <h3 className="text-sm font-semibold text-stone-800 mb-3">成本与性能</h3>
        <p className="text-sm text-stone-600">总 tokens：{metrics?.cost.totalTokens ?? '—'}；P50：{metrics?.cost.p50LatencyMs ?? '—'} ms；P95：{metrics?.cost.p95LatencyMs ?? '—'} ms</p>
        <p className="text-sm text-stone-600 mt-2">单次交付：{metrics?.cost.perDeliveryTokens == null ? '—' : `${metrics.cost.perDeliveryTokens.toFixed(0)} tokens`}{metrics?.cost.perDeliveryAmount != null && ` / ¥${metrics.cost.perDeliveryAmount.toFixed(4)}`}</p>
        {metrics?.cost.amount != null && <p className="text-xs text-stone-500 mt-1">总金额估算 ¥{metrics.cost.amount.toFixed(4)}</p>}
        <div className="mt-3 space-y-1 text-xs text-stone-500">{metrics?.cost.perModel.map(item => <p key={item.model}>{item.model}：{item.tokens} tokens{item.amount != null && ` / ¥${item.amount.toFixed(4)}`}</p>)}</div>
      </section>

      <section className="p-4 border border-stone-200 rounded-lg bg-white">
        <h3 className="text-sm font-semibold text-stone-800 mb-3">线上重复审核稳定性</h3>
        <p className="text-sm text-stone-600">{metrics?.stability.averageJaccard == null ? '样本不足' : `两两 Jaccard ${(metrics.stability.averageJaccard * 100).toFixed(1)}%（${metrics.stability.groups} 组）`}</p>
      </section>

      <section className="p-4 border border-stone-200 rounded-lg bg-white">
        <h3 className="text-sm font-semibold text-stone-800 mb-3">云端同步</h3>
        <p className="text-sm text-stone-600">近 7 天成功率（不计网络失败）：{metrics?.sync.successRate == null ? '—' : `${(metrics.sync.successRate * 100).toFixed(1)}%`}；冲突率：{metrics?.sync.conflictRate == null ? '—' : `${(metrics.sync.conflictRate * 100).toFixed(1)}%`}；本机待同步：{metrics?.sync.pending ?? '—'}</p>
        <p className="text-xs text-stone-500 mt-2">网络失败 {metrics?.sync.networkFailures ?? 0}；服务失败 {metrics?.sync.serviceFailures ?? 0}；原因：{metrics?.sync.failureReasons.map(item => `${item.code} ${item.count}`).join(' · ') || '暂无'}</p>
        {!!metrics?.sync.devices.length && <table className="w-full text-xs mt-3"><tbody>{metrics.sync.devices.map(device => <tr key={device.deviceId} className="border-b border-stone-50 last:border-0"><td className="py-2" title={device.deviceId}>{device.deviceId.slice(0, 8)}…</td><td className="py-2">活跃 {new Date(device.lastActiveAt).toLocaleString()}</td><td className="py-2 text-right">成功 {device.successes}/{device.runs} · {device.rowCount} 行 · 冲突 {device.conflictCount}</td></tr>)}</tbody></table>}
      </section>

      <section className="p-4 border border-stone-200 rounded-lg bg-white">
        <h3 className="text-sm font-semibold text-stone-800 mb-2">Prompt 前后对比</h3>
        <p className="text-xs text-amber-700 mb-3">观察性对比，非因果结论；因果验证请使用离线回放。</p>
        {metrics?.promptComparisons.length ? metrics.promptComparisons.map(group => <div key={group.key} className="mb-3 text-xs"><p className="text-stone-500 mb-1">{group.key}{group.insufficient && '（样本量不足）'}</p>{group.variants.map(variant => <p key={variant.promptHash} className="py-1">{variant.promptHash.slice(0, 12)}…：ready {(variant.readyRate * 100).toFixed(0)}%，返工 {variant.averageRework.toFixed(1)}，{variant.totalTokens} tokens，门禁 {(variant.gateRate * 100).toFixed(0)}%</p>)}</div>) : <p className="text-sm text-stone-400">样本不足，至少需要同输入同模型的两个 prompt 版本。</p>}
      </section>
    </div>
  );
}
