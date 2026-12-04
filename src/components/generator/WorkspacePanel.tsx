import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { X } from 'lucide-react';
import type { EditorialHandoff, EditorialSession, SessionImageItem } from '@/lib/editorialTypes';
import type { AuditRecord } from '@/types';
import type { StopAction } from '@/lib/editorialTypesV3';
import AuditReportCard from '@/components/AuditReportCard';
import PreviewPanel from '@/components/generator/PreviewPanel';
import { EditorialStatusPanel, editorialCheckCount } from '@/components/generator/EditorialStatusPanel';

export type WorkspaceTab = 'preview' | 'audit' | 'check';
interface Props {
  tab: WorkspaceTab;
  onTab: (tab: WorkspaceTab) => void;
  onClose: () => void;
  session?: EditorialSession;
  records: AuditRecord[];
  busy: boolean;
  generatedHtml: string;
  generatedText?: string;
  editorial?: EditorialHandoff;
  canConfirm: boolean;
  confirming: boolean;
  outputLocked: boolean;
  onConfirmFinal: () => void;
  onRepairAudit: () => void;
  onWaiveAudit: () => void;
  onCopyHtml: () => void;
  onSaveDraft: () => void;
  onExportWord: () => void;
  onFeedback: (id: string, feedback: AuditRecord['feedback']) => Promise<void>;
  onWaiveSource?: (id: string) => void;
  onVerify?: (id: string) => void;
  onResolveDiagnostic?: (owner: string) => void;
  onSelectOutput?: (output: 'candidate' | 'committed' | 'legacy') => void;
  onStopAction: (action: StopAction) => void;
  retryBlockedReason?: string;
  onToggleImages?: (include: boolean) => void;
  onUploadImage?: (dataUrl: string, caption: string) => void;
  onUpdateCandidateText?: (patch: { title?: string; blockUpdates?: Record<string, string>; captionUpdates?: { figureIndex: number; afterBlockId?: string; caption: string }[] }) => void;
  onInsertImageAtBlock?: (image: SessionImageItem, afterBlockId: string, replaceFigureIndex?: number) => void;
  onRemoveFigure?: (figureIndex: number) => void;
  onAddSessionImage?: (image: SessionImageItem) => void;
  onDeleteSessionImage?: (imageId: string) => void;
  onUpdateSessionImageCaption?: (imageId: string, caption: string) => void;
  onUndoSnapshot?: () => void;
  onRestoreSnapshot?: (snapshotId: string) => void;
}

export default function WorkspacePanel({ tab, onTab, onClose, session, records, busy, generatedHtml, generatedText, editorial, canConfirm, confirming, outputLocked, onConfirmFinal, onRepairAudit, onWaiveAudit, onCopyHtml, onSaveDraft, onExportWord, onFeedback, onWaiveSource, onVerify, onResolveDiagnostic, onSelectOutput, onStopAction, retryBlockedReason, onToggleImages, onUploadImage, onUpdateCandidateText, onInsertImageAtBlock, onRemoveFigure, onAddSessionImage, onDeleteSessionImage, onUpdateSessionImageCaption, onUndoSnapshot, onRestoreSnapshot }: Props) {
  const blockerCount = session?.gate?.blockers.length ?? 0;
  const checkCount = session ? editorialCheckCount(session) : 0;
  const deliveryAudit = [...records].sort((a, b) => b.createdAt - a.createdAt).find(record => record.inputHash && record.inputHash === session?.candidate?.contentHash);
  return (
    <section aria-label="工作台" className="flex h-full min-h-0 flex-col border-l border-stone-200 bg-white">
      <Tabs value={tab} onValueChange={value => onTab(value as WorkspaceTab)} className="flex min-h-0 flex-1 flex-col gap-0">
        <div className="flex h-14 shrink-0 items-center gap-2 border-b border-stone-200/80 px-3">
          <TabsList className="flex-1"><TabsTrigger className="h-11 md:h-8" value="preview" disabled={!generatedHtml && !generatedText && !session?.candidate}>预览</TabsTrigger><TabsTrigger className="h-11 md:h-8" value="audit" disabled={!records.length}>审核{records.length ? ` ${records.length}` : ''}</TabsTrigger><TabsTrigger className="h-11 md:h-8" value="check">检查{checkCount ? ` ${checkCount}` : ''}{blockerCount ? ' !' : ''}</TabsTrigger></TabsList>
          <Button variant="ghost" size="icon-sm" aria-label="关闭工作台" className="hidden md:inline-flex" onClick={onClose}><X /></Button>
        </div>
        <TabsContent value="preview" className="motion-surface-enter mt-0 min-h-0 flex-1"><PreviewPanel busy={busy} generatedHtml={generatedHtml} generatedText={generatedText} deliveryAudit={deliveryAudit} onRepairAudit={onRepairAudit} onWaiveAudit={onWaiveAudit} editorial={editorial} editorialSession={session} canConfirm={canConfirm} outputLocked={outputLocked || confirming} onConfirmFinal={onConfirmFinal} onCopyHtml={onCopyHtml} onSaveDraft={onSaveDraft} onExportWord={onExportWord} onToggleImages={onToggleImages} onUploadImage={onUploadImage} onUpdateCandidateText={onUpdateCandidateText} onInsertImageAtBlock={onInsertImageAtBlock} onRemoveFigure={onRemoveFigure} onAddSessionImage={onAddSessionImage} onDeleteSessionImage={onDeleteSessionImage} onUpdateSessionImageCaption={onUpdateSessionImageCaption} onUndoSnapshot={onUndoSnapshot} onRestoreSnapshot={onRestoreSnapshot} onCheck={() => onTab('check')} confirming={confirming} /></TabsContent>
        <TabsContent value="audit" className="motion-surface-enter mt-0 min-h-0 flex-1"><ScrollArea className="h-full px-3 py-3"><AuditReportCard records={records} busy={busy} onFeedback={onFeedback} /></ScrollArea></TabsContent>
        <TabsContent value="check" className="motion-surface-enter mt-0 min-h-0 flex-1"><ScrollArea className="h-full p-3">{session ? <EditorialStatusPanel session={session} onWaiveSource={onWaiveSource} onVerify={onVerify} onResolveDiagnostic={onResolveDiagnostic} onSelectOutput={onSelectOutput} onStopAction={onStopAction} retryBlockedReason={retryBlockedReason} canConfirm={canConfirm} disabled={busy} /> : <p className="text-sm text-stone-600">尚无检查内容</p>}</ScrollArea></TabsContent>
      </Tabs>
    </section>
  );
}
