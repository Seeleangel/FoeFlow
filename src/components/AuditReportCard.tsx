import { useEffect, useMemo, useRef, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { getSeverityColor, getSeverityLabel } from '@/lib/severity';
import { auditIssueId, updateIssueFeedback } from '@/lib/auditFeedback';
import type { AuditIssue, AuditRecord } from '@/types';

function versionDiff(before: string, after: string): string {
  const left = before.split('\n').slice(0, 200);
  const right = after.split('\n').slice(0, 200);
  const table = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) {
    table[i][j] = left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  }
  const lines: string[] = [];
  let i = 0, j = 0;
  while (i < left.length && j < right.length) {
    if (left[i] === right[j]) { lines.push('  ' + left[i]); i++; j++; }
    else if (table[i + 1][j] >= table[i][j + 1]) lines.push('- ' + left[i++]);
    else lines.push('+ ' + right[j++]);
  }
  while (i < left.length) lines.push('- ' + left[i++]);
  while (j < right.length) lines.push('+ ' + right[j++]);
  return lines.slice(0, 400).join('\n') || '正文无变化';
}

function repairStatus(record: AuditRecord, next?: AuditRecord): '已修复' | '未修复' | null {
  if (!next || next.inputHash === record.inputHash || !record.resultJson.issues.length) return null;
  const remaining = new Set(next.resultJson.issues.map(issue => `${issue.ruleId ?? ''}:${issue.message}`));
  return record.resultJson.issues.every(issue => !remaining.has(`${issue.ruleId ?? ''}:${issue.message}`)) ? '已修复' : '未修复';
}

interface Props {
  records: AuditRecord[];
  busy: boolean;
  onFeedback: (recordId: string, feedback: AuditRecord['feedback']) => Promise<void>;
}

export default function AuditReportCard({ records, busy, onFeedback }: Props) {
  const [expanded, setExpanded] = useState(!busy);
  const [localRecords, setLocalRecords] = useState(records);
  const [saveStates, setSaveStates] = useState<Record<string, 'saving' | 'saved' | 'failed'>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ordered = useMemo(() => [...localRecords].sort((a, b) => a.createdAt - b.createdAt), [localRecords]);
  useEffect(() => { setLocalRecords(records); }, [records]);
  useEffect(() => { setExpanded(!busy); }, [busy]);
  useEffect(() => () => { if (saveTimer.current) clearTimeout(saveTimer.current); }, []);
  if (!ordered.length) return null;

  const persist = async (recordId: string, feedback: AuditRecord['feedback']) => {
    setSaveStates(current => ({ ...current, [recordId]: 'saving' }));
    try { await onFeedback(recordId, feedback); setSaveStates(current => ({ ...current, [recordId]: 'saved' })); }
    catch { setSaveStates(current => ({ ...current, [recordId]: 'failed' })); }
  };

  const update = (record: AuditRecord, issue: AuditIssue, status?: 'accepted' | 'rejected', reason?: string, reasonCode?: Parameters<typeof updateIssueFeedback>[4], debounce = false) => {
    const issueId = auditIssueId(issue);
    const feedback = updateIssueFeedback(record.feedback, issueId, status, reason, reasonCode);
    setLocalRecords(current => current.map(item => item.id === record.id ? { ...item, feedback } : item));
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (debounce) saveTimer.current = setTimeout(() => void persist(record.id, feedback), 400);
    else void persist(record.id, feedback);
  };

  return (
    <section aria-label="Agent 审核报告" className="mb-4 rounded-lg border border-stone-200 bg-white">
      <details open={expanded && !busy} onToggle={event => { if (busy) event.currentTarget.open = false; else setExpanded(event.currentTarget.open); }}>
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-stone-800">
          审核报告 · {ordered.length} 轮{busy ? '（自动返工中，只读）' : ''}
        </summary>
        <div className="border-t border-stone-100 px-4 pb-4">
          <p className="py-3 text-xs text-stone-500">AI 审核结果仅供参考，请结合原文人工复核。原始问题在各轮记录中保留。</p>
          {ordered.map((record, index) => {
            const issues = record.resultJson.issues;
            const status = repairStatus(record, ordered[index + 1]);
            return (
              <details key={record.id} open={!busy && index === ordered.length - 1} className="border-t border-stone-100 py-4 first:border-t-0 first:pt-0">
                <summary className="mb-3 flex cursor-pointer flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-stone-800">第 {index + 1} 轮 · {record.resultJson.parseStatus === 'failed' ? '解析异常' : `${issues.length} 条问题`}</span>
                  {status && <Badge variant={status === '已修复' ? 'outline' : 'destructive'} className={status === '已修复' ? 'border-green-200 bg-green-50 text-green-700' : undefined}>{status}</Badge>}
                  {record.latencyMs != null && <span className="text-xs text-stone-500">{(record.latencyMs / 1000).toFixed(1)} 秒</span>}
                </summary>
                {record.resultJson.parseStatus === 'failed' ? (
                  <div className="text-sm text-amber-700">AI 返回格式异常，原始响应已保存。<pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap text-xs">{record.resultJson.rawResponse}</pre></div>
                ) : issues.length === 0 ? <p className="text-sm text-green-700">未发现明显问题</p> : (
                  <div className="space-y-3">
                    {issues.map((issue, index) => {
                      const id = auditIssueId(issue);
                      const feedback = record.feedback[id];
                      return (
                        <div key={id || index} className="space-y-2 text-sm">
                          <div><Badge className={`${getSeverityColor(issue.severity)} border text-xs`}>{getSeverityLabel(issue.severity)}</Badge></div>
                          <p className="text-stone-800">{issue.message}</p>
                          {issue.suggestion && <p className="text-stone-500">建议：{issue.suggestion}</p>}
                          {!busy && <div className="flex flex-wrap items-center gap-2 text-xs">
                            <button type="button" aria-pressed={feedback?.status === 'accepted'} onClick={() => update(record, issue, 'accepted')} className={`rounded border px-2.5 py-1 ${feedback?.status === 'accepted' ? 'border-green-300 bg-green-50 text-green-700' : 'border-stone-200 text-stone-500'}`}>采纳</button>
                            <button type="button" aria-pressed={feedback?.status === 'rejected'} onClick={() => update(record, issue, 'rejected', undefined, feedback?.reasonCode ?? 'other')} className={`rounded border px-2.5 py-1 ${feedback?.status === 'rejected' ? 'border-red-300 bg-red-50 text-red-700' : 'border-stone-200 text-stone-500'}`}>驳回</button>
                            {feedback && <button type="button" onClick={() => update(record, issue)} className="text-stone-400">撤销</button>}
                          </div>}
                          {!busy && feedback?.status === 'rejected' && <div className="space-y-2">
                            <Select value={feedback.reasonCode ?? 'uncategorized'} onValueChange={value => update(record, issue, 'rejected', feedback.reason, (value === 'uncategorized' ? undefined : value) as Parameters<typeof updateIssueFeedback>[4])}>
                              <SelectTrigger aria-label="驳回理由码" className="h-11 w-full whitespace-normal text-xs text-stone-600"><SelectValue /></SelectTrigger>
                              <SelectContent><SelectItem value="uncategorized">未分类</SelectItem><SelectItem value="false_positive">误报</SelectItem><SelectItem value="not_applicable">不适用</SelectItem><SelectItem value="style_preference">风格偏好</SelectItem><SelectItem value="wrong_location">定位错误</SelectItem><SelectItem value="other">其他</SelectItem></SelectContent>
                            </Select>
                            <Input aria-label="驳回理由" value={feedback.reason ?? ''} maxLength={200} placeholder="驳回理由（可选）" onChange={event => update(record, issue, 'rejected', event.target.value, feedback.reasonCode, true)} className="h-11 w-full text-xs text-stone-600" />
                          </div>}
                        </div>
                      );
                    })}
                  </div>
                )}
                {ordered[index + 1] && ordered[index + 1].inputHash !== record.inputHash && <details className="mt-3 text-xs">
                  <summary className="cursor-pointer text-stone-500">与第 {index + 2} 轮正文 diff</summary>
                  <div className="mt-2 max-h-64 overflow-auto rounded bg-stone-50 p-3 font-mono text-xs">{versionDiff(record.inputContent, ordered[index + 1].inputContent).split('\n').map((line, lineIndex) => <div key={lineIndex} className={line.startsWith('- ') ? 'bg-red-50 text-red-800' : line.startsWith('+ ') ? 'bg-green-50 text-green-800' : 'text-stone-600'}>{line}</div>)}</div>
                  {versionDiff(record.inputContent, ordered[index + 1].inputContent).split('\n').length >= 400 && <p className="mt-1 text-xs text-stone-500">仅显示前 400 行，其余已截断。</p>}
                </details>}
                {saveStates[record.id] && <p role="status" className="mt-2 text-xs text-stone-500">{saveStates[record.id] === 'saving' ? '保存中' : saveStates[record.id] === 'saved' ? '已保存' : <button className="text-red-700 underline" onClick={() => void persist(record.id, record.feedback)}>保存失败，重试</button>}</p>}
              </details>
            );
          })}
        </div>
      </details>
    </section>
  );
}
