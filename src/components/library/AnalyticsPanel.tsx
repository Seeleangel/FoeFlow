import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { getAnalyticsMetrics, type AnalyticsMetrics } from '@/lib/analyticsMetrics';
import { exportAnalyticsCsv, exportAnalyticsJson } from '@/lib/analyticsExport';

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

  return (
    <div className="space-y-5 py-4">
      <section className="flex flex-wrap items-end gap-3">
        <div><label className="text-xs text-stone-500 block mb-1">开始日期</label><Input type="date" value={startDate} onChange={event => setStartDate(event.target.value)} /></div>
        <div><label className="text-xs text-stone-500 block mb-1">结束日期</label><Input type="date" value={endDate} onChange={event => setEndDate(event.target.value)} /></div>
        <Button variant="outline" onClick={load}>刷新</Button>
        <Button variant="outline" disabled={exporting} onClick={() => exportFile('json')}>导出 JSON</Button>
        <Button variant="outline" disabled={exporting} onClick={() => exportFile('csv')}>导出 CSV</Button>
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
    </div>
  );
}
