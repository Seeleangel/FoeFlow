import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { History, ChevronDown, ChevronUp, Trash2, CheckCircle } from 'lucide-react';
import type { AuditRecord } from '@/types';
import { getSeverityColor, getSeverityLabel } from '@/lib/severity';
import { aggregateAuditFeedback, auditIssueId } from '@/lib/auditFeedback';
import { getGoldenCandidateIds, setGoldenCandidate } from '@/lib/analyticsRetention';

interface AuditsTabProps {
  audits: AuditRecord[];
  expandedId: string | null;
  onToggleExpand: (id: string | null) => void;
  onDelete: (id: string) => void;
}

const formatDateTime = (timestamp: number) => {
  return new Date(timestamp).toLocaleString('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const getInputTypeLabel = (type: string) => {
  const map: Record<string, string> = {
    text: '纯文本',
    'xiemi-link': '秀米链接',
    screenshot: '截图',
  };
  return map[type] || type;
};

export default function AuditsTab({
  audits,
  expandedId,
  onToggleExpand,
  onDelete,
}: AuditsTabProps) {
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [candidateIds, setCandidateIds] = useState<string[]>([]);
  useEffect(() => { getGoldenCandidateIds().then(setCandidateIds).catch(console.error); }, []);
  const feedbackStats = aggregateAuditFeedback(audits);

  return (
    <>
      {feedbackStats.length > 0 && (
        <section className="mb-4 p-4 border border-stone-200 rounded-lg bg-white">
          <h3 className="text-sm font-semibold text-stone-800 mb-3">反馈统计</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead><tr className="text-stone-400 border-b border-stone-100"><th className="py-2 pr-3">规则</th><th className="py-2 pr-3">采纳率</th><th className="py-2 pr-3">驳回率</th><th className="py-2">驳回理由</th></tr></thead>
              <tbody>
                {feedbackStats.map(stat => (
                  <tr key={stat.ruleId ?? 'unassigned'} className="border-b border-stone-50 last:border-0 align-top">
                    <td className="py-2 pr-3 font-medium text-stone-700">{stat.ruleId ?? '未归属'}</td>
                    <td className="py-2 pr-3 text-green-700">{(stat.acceptanceRate * 100).toFixed(0)}%（{stat.accepted}）</td>
                    <td className="py-2 pr-3 text-red-700">{(stat.rejectionRate * 100).toFixed(0)}%（{stat.rejected}）</td>
                    <td className="py-2 text-stone-500">{stat.reasons.length ? stat.reasons.map((reason, index) => <div key={index}>{reason}</div>) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {audits.length === 0 ? (
        <div className="text-center py-12 bg-stone-50 rounded-lg">
          <div className="w-16 h-16 rounded-full bg-stone-100 flex items-center justify-center mx-auto mb-4" style={{ animation: 'gentle-float 4s ease-in-out infinite' }}>
            <History className="w-8 h-8 text-stone-400" />
          </div>
          <p className="text-stone-600 font-medium">暂无审核记录</p>
          <p className="text-sm text-stone-400 mt-1">创作 Agent 完成的审核会显示在这里</p>
        </div>
      ) : (
        <div className="space-y-2">
          {audits.map((audit) => {
            const isExpanded = expandedId === audit.id;
            const issueCount = audit.resultJson.issues.length;
            const pendingIssueCount = audit.resultJson.issues.filter(issue => audit.feedback[auditIssueId(issue)]?.status !== 'rejected').length;
            const parseFailed = audit.resultJson.parseStatus === 'failed';
            return (
              <div
                key={audit.id}
                className="border border-stone-200 rounded-lg bg-white overflow-hidden w-full"
              >
                <div
                  className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer hover:bg-stone-50 transition-colors"
                  onClick={() => onToggleExpand(isExpanded ? null : audit.id)}
                >
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <History className="w-4 h-4 text-stone-400 flex-shrink-0" />
                    <span className="text-xs px-2 py-0.5 rounded bg-stone-100 text-stone-600 whitespace-nowrap flex-shrink-0">
                      {getInputTypeLabel(audit.inputType)}
                    </span>
                    <span className="text-sm text-stone-500 truncate">
                      {audit.inputContent.slice(0, 40)}
                      {audit.inputContent.length > 40 ? '...' : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {parseFailed ? (
                      <span className="text-xs px-2 py-0.5 rounded bg-amber-50 text-amber-700 font-medium">
                        格式异常
                      </span>
                    ) : pendingIssueCount > 0 ? (
                      <span className="text-xs px-2 py-0.5 rounded bg-red-50 text-red-600 font-medium">
                        {pendingIssueCount} 个待处理
                      </span>
                    ) : issueCount > 0 ? (
                      <span className="text-xs px-2 py-0.5 rounded bg-stone-100 text-stone-600 font-medium">
                        已处理
                      </span>
                    ) : (
                      <span className="text-xs px-2 py-0.5 rounded bg-green-50 text-green-600 font-medium">
                        通过
                      </span>
                    )}
                    <span className="text-xs text-stone-400">{formatDateTime(audit.createdAt)}</span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-stone-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-stone-400" />
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async (event) => {
                        event.stopPropagation();
                        const included = !candidateIds.includes(audit.id);
                        await setGoldenCandidate(audit.id, included);
                        setCandidateIds(current => included ? [...current, audit.id] : current.filter(id => id !== audit.id));
                      }}
                      className="text-xs"
                    >
                      {candidateIds.includes(audit.id) ? '已加入评估集' : '加入评估集'}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteConfirmId(audit.id);
                      }}
                      className="text-red-600 hover:text-red-700 hover:bg-red-50 h-8 w-8 p-0 hover:scale-110 active:scale-90 transition-all duration-150"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                <div className={`grid transition-all duration-300 ${isExpanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
                  <div className="overflow-hidden">
                    <div className="px-4 pb-4 border-t border-stone-100">
                      {parseFailed ? (
                        <div className="py-4 text-sm text-amber-700">
                          AI 返回格式异常，未生成问题列表。
                          {audit.resultJson.rawResponse && (
                            <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap text-xs text-stone-500">{audit.resultJson.rawResponse}</pre>
                          )}
                        </div>
                      ) : issueCount === 0 ? (
                        <div className="py-4 flex items-center gap-2 text-green-600">
                          <CheckCircle className="w-5 h-5" />
                          <span className="text-sm font-medium">未发现明显问题</span>
                        </div>
                      ) : (
                        <div className="space-y-2 py-3">
                          {audit.resultJson.issues.map((issue, idx) => (
                            <div key={idx} className="flex items-start gap-2">
                              <span className={`text-xs px-1.5 py-0.5 rounded font-medium flex-shrink-0 mt-0.5 ${getSeverityColor(issue.severity)}`}>
                                {getSeverityLabel(issue.severity)}
                              </span>
                              {audit.feedback[auditIssueId(issue)] && (
                                <span className={`text-xs px-1.5 py-0.5 rounded flex-shrink-0 mt-0.5 ${audit.feedback[auditIssueId(issue)]?.status === 'accepted' ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                                  {audit.feedback[auditIssueId(issue)]?.status === 'accepted' ? '已采纳' : '已驳回'}
                                </span>
                              )}
                              <div className="space-y-1">
                                <p className="text-base text-stone-800">{issue.message}</p>
                                {issue.suggestion && (
                                  <p className="text-base text-stone-500">
                                    <span className="font-medium text-stone-600">建议：</span>
                                    {issue.suggestion}
                                  </p>
                                )}
                                {audit.feedback[auditIssueId(issue)]?.status === 'rejected' && audit.feedback[auditIssueId(issue)]?.reason && (
                                  <p className="text-xs text-red-600">驳回理由：{audit.feedback[auditIssueId(issue)]?.reason}</p>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={deleteConfirmId !== null} onOpenChange={(open) => !open && setDeleteConfirmId(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>确认删除</DialogTitle>
            <DialogDescription>
              确定要删除此审核记录吗？此操作不可恢复。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteConfirmId(null)}>取消</Button>
            <Button
              className="bg-red-600 hover:bg-red-700 text-white"
              onClick={() => {
                if (deleteConfirmId) {
                  onDelete(deleteConfirmId);
                  setDeleteConfirmId(null);
                }
              }}
            >
              确认删除
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
