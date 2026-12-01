import { useCallback, useEffect, useRef, useState } from 'react';
import { applyControlEvent, assertConfirmable } from '@/lib/editorialState';
import { createEditorialSession, currentInputKey, hashText, type EditorialSession } from '@/lib/editorialTypes';
import type { AnswerChoice } from '@/lib/editorialTypesV3';
import type { ParsedAttachment } from '@/lib/fileAttachmentParser';
function applyMessageAttachments(s: EditorialSession, attachments: ParsedAttachment[]): boolean {
 let mutated = false;
 for (const att of attachments) {
  if (att.kind === 'document' && att.textContent?.trim()) {
   const docText = `【上传文档：${att.name}】\n${att.textContent.trim()}`;
   const evId = 'upload-doc-' + hashText(att.name + ':' + docText).slice(0, 20);
   if (!s.evidence.some(e => e.id === evId)) {
    s.evidence.push({ id: evId, revision: 1, text: docText, contentHash: hashText(docText), kind: 'import', provenance: { documentId: 'upload:' + att.id, documentTitle: att.name, complete: true }, context: { scenario: 'real' } });
    mutated = true;
   }
   const receiptId = 'receipt-' + evId;
   if (!s.readReceipts.some(r => r.id === receiptId)) {
    s.readReceipts.push({ id: receiptId, documentId: 'upload:' + att.id, contentHash: hashText(docText), range: [0, docText.length], evidenceIds: [evId], consumedByStage: 'brief', contextHash: hashText(att.name) });
    mutated = true;
   }
  } else if (att.kind === 'image' && att.dataUrl) {
   const imgId = 'upload-img-' + att.id;
   const existing = (s.sessionImages ?? []).filter(img => img.id !== imgId);
   s.sessionImages = [...existing.filter(img => img.kind !== 'uploaded'), ...existing.filter(img => img.kind === 'uploaded').slice(-3), { id: imgId, src: att.dataUrl, caption: att.name || '上传图片', kind: 'uploaded' as const, createdAt: Date.now() }];
   const imgEvText = `【已上传图片附件：${att.name || '截图'}（请结合多模态图像内容提取关键信息与文字细节）】`;
   const imgEvId = 'upload-img-ev-' + att.id;
   if (!s.evidence.some(e => e.id === imgEvId)) {
    s.evidence.push({ id: imgEvId, revision: 1, text: imgEvText, contentHash: hashText(imgEvText), kind: 'import', provenance: { documentId: 'upload:img:' + att.id, documentTitle: att.name || '截图', complete: true }, context: { scenario: 'real' } });
   }
   mutated = true;
  }
 }
 return mutated;
}
/** Single UI owner. Checkpoints are retained, but never grant an output capability. */
export function useEditorialSession(sessionId: string) {
 const [session, setSession] = useState<EditorialSession>();
 const latest = useRef(session); const owner = useRef(0); const alive = useRef(true);
 const put = useCallback((next: EditorialSession | undefined) => { latest.current = next; setSession(next); }, []);
 useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
 const restore = useCallback((next?: EditorialSession) => { owner.current++; put(next); }, [put]);
 const begin = useCallback(() => {
  const token = ++owner.current, base = latest.current ?? createEditorialSession(sessionId);
  const runId = 'ui-' + crypto.randomUUID();
  const isCurrent = () => alive.current && owner.current === token && (!latest.current || latest.current.sessionId === base.sessionId);
  const checkpoint = (next: EditorialSession) => {
   if (!isCurrent() || next.sessionId !== base.sessionId || next.activeRunId !== runId || next.revision <= (latest.current?.revision ?? base.revision)) return false;
   put(next); return true;
  };
  return { runId, session: base, isCurrent, checkpoint };
 }, [sessionId, put]);
 const appendMessage = useCallback((text: string, messageId: string, metadata?: { replyToBatchId?: string; slots?: { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }[]; attachments?: ParsedAttachment[] }) => {
  const s = structuredClone(latest.current ?? createEditorialSession(sessionId));
  let mutated = metadata?.attachments?.length ? applyMessageAttachments(s, metadata.attachments) : false;
  if (!s.evidence.some(e => e.provenance.messageId === messageId)) {
   const provenance: EditorialSession['evidence'][number]['provenance'] = { messageId };
   if (metadata?.replyToBatchId) provenance.replyToBatchId = metadata.replyToBatchId;
   if (metadata?.slots) provenance.slots = metadata.slots;
   s.evidence.push({ id: messageId, revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance, context: {scenario:'unknown'} });
   mutated = true;
  }
  if (mutated) {
   s.evidenceRevision++; s.revision++; s.review = undefined; s.gate = undefined; s.humanVerifications=[]; s.selectedOutput='candidate';
  }
  put(s); return s;
 }, [sessionId, put]);
 const confirm = useCallback(async (persist: (next: EditorialSession, expectedRevision: number) => Promise<void>) => {
  const s = latest.current; if (!s) throw new Error('confirmation_blocked'); assertConfirmable(s);
  const runId = s.activeRunId ?? '';
  const htmlHash = s.layout?.htmlHash ?? '';
  const token = owner.current, next = applyControlEvent(s, { type:'editor_confirmed', sessionId:s.sessionId,runId,expectedRevision:s.revision,confirmation:{inputKey:currentInputKey(s),htmlHash,actor:'editor',confirmedAt:new Date().toISOString()} });
  await persist(next,s.revision);
  if (!alive.current || owner.current !== token || latest.current !== s) return false;
  put(next); return true;
 }, [put]);
 return {session, restore, begin, appendMessage, confirm, getCurrent: () => latest.current};
}
