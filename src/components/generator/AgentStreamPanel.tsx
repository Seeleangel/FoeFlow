import type { EditorialSession } from '@/lib/editorialTypes';
import type { StopAction } from '@/lib/editorialTypesV3';
import type { AuditRecord } from '@/types';
import { EditorialStatusPanel } from './EditorialStatusPanel';
import AuditReportCard from '@/components/AuditReportCard';

interface Props {
  session: EditorialSession;
  busy: boolean;
  canConfirm: boolean;
  retryBlockedReason?: string;
  records: AuditRecord[];
  onFeedback: (recordId: string, feedback: AuditRecord['feedback']) => Promise<void>;
  onWaiveSource?: (id: string) => void;
  onVerify?: (id: string) => void;
  onResolveDiagnostic?: (owner: string) => void;
  onSelectOutput?: (output: 'candidate' | 'committed' | 'legacy') => void;
  onStopAction: (action: StopAction) => void;
}

export default function AgentStreamPanel({ session, busy, canConfirm, retryBlockedReason, records, onFeedback, onWaiveSource, onVerify, onResolveDiagnostic, onSelectOutput, onStopAction }: Props) {
  return (
    <div data-testid="agent-stream-card" className="space-y-4 border-t border-stone-100 pt-4 text-sm">
      <p className="text-xs font-medium text-stone-500">Agent 工作卡片</p>
      <EditorialStatusPanel session={session} onWaiveSource={onWaiveSource} onVerify={onVerify} onResolveDiagnostic={onResolveDiagnostic} onSelectOutput={onSelectOutput} onStopAction={onStopAction} retryBlockedReason={retryBlockedReason} canConfirm={canConfirm} disabled={busy} />
      <AuditReportCard records={records} busy={busy} onFeedback={onFeedback} />
    </div>
  );
}
