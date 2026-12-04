import { applyEditorVerification } from './editorialControls';
import { canHandoff } from './editorialGates';
import { parseContentBlocks, projectPublicArtifact } from './editorialDocument';
import { resolveEditorDiagnostic } from './editorialFacts';
import { makePublicDocument } from './editorialOutput';
import { recordSessionSnapshot } from './editorialSnapshots';
import { applyEditorTaskPatch } from './editorialTask';
import { artifactContentHash, currentInputKey, hashText, type ContentBlock, type EditorialSession, type LayoutStamp, type SessionImageItem } from './editorialTypes';
import { createFreeLayoutStamp } from './freeLayout';
import type { XiumiPresetKey } from './xiumiHtml';

export interface CandidateTextPatch {
  title?: string;
  blockUpdates?: Record<string, string>;
  captionUpdates?: { figureIndex: number; afterBlockId?: string; caption: string }[];
}

function detectHtmlPreset(html?: string): XiumiPresetKey {
  const match = html?.match(/xiumi-preset-(editorial|academic|minimal|youth)/);
  return (match?.[1] as XiumiPresetKey | undefined) ?? 'editorial';
}

function syncCommittedLayout(s: EditorialSession, stamp: LayoutStamp): void {
  s.layout = stamp;
  if (s.committed && s.committed.artifact.contentHash === stamp.contentHash && s.committed.confirmation) {
    s.committed = {
      ...s.committed,
      layout: stamp,
      confirmation: { ...s.committed.confirmation, htmlHash: stamp.htmlHash },
    };
  }
  s.revision++;
}

export function extractCurrentPlacements(html: string) {
  if (!html || typeof DOMParser === 'undefined') return [];
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  return [...parsed.querySelectorAll('figure[data-xiumi-figure="true"]')].map(fig => {
    const img = fig.querySelector('img');
    return {
      afterBlockId: fig.getAttribute('data-after-block') ?? 'title',
      src: img?.getAttribute('src') ?? '',
      caption: (fig.querySelector('figcaption')?.textContent ?? img?.getAttribute('alt') ?? '').replace(/^▲\s*/, '').trim(),
      imageId: fig.getAttribute('data-image-id') ?? undefined,
    };
  }).filter(item => !!item.src);
}

export function waiveSourceInSession(s: EditorialSession, id: string): EditorialSession {
  const text = '编辑明确豁免指定来源：' + (s.task.requiredSources.find(x => x.id === id)?.selector.title ?? id);
  const eid = 'editor-choice-' + crypto.randomUUID();
  s.evidence.push({ id: eid, revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: eid }, context: { scenario: 'unknown' } });
  s.evidenceRevision++;
  s.revision++;
  const refs = [{ evidenceId: eid, revision: 1, start: 0, end: text.length, quote: text }];
  return applyEditorTaskPatch(s, { baseRevision: s.task.revision, refs, sourceWaivers: [{ sourceRequirementId: id, actor: 'editor', refs, reason: text }] });
}

export function resolveDiagnosticInSession(s: EditorialSession, owner: string): EditorialSession {
  const text = '编辑明确拒绝或处理诊断候选：' + owner;
  const id = 'diagnostic-choice-' + crypto.randomUUID();
  s.evidence.push({ id, revision: 1, text, contentHash: hashText(text), kind: 'editor_message', provenance: { messageId: id }, context: { scenario: 'unknown' } });
  s.evidenceRevision++;
  s.revision++;
  return resolveEditorDiagnostic(s, owner, [{ evidenceId: id, revision: 1, start: 0, end: text.length, quote: text }]);
}

export function verifyCriterionInSession(s: EditorialSession, id: string): EditorialSession {
  if (!s.activeRunId) s.activeRunId = 'editor-' + crypto.randomUUID();
  return applyEditorVerification(s, {
    type: 'human_verified',
    sessionId: s.sessionId,
    runId: s.activeRunId,
    expectedRevision: s.revision,
    verification: { criterionId: id, inputKey: currentInputKey(s), status: 'pass', actor: 'editor', verifiedAt: new Date().toISOString() },
  });
}

export function applyLayoutPresetToSession(s: EditorialSession, preset: XiumiPresetKey): EditorialSession {
  const doc = makePublicDocument(s).document;
  if (!doc) return s;
  const stamp = createFreeLayoutStamp(s.layout?.html || '', doc, { preset, forcePreset: true }).layout;
  syncCommittedLayout(s, stamp);
  return s;
}

export function toggleSessionImages(s: EditorialSession, include: boolean): EditorialSession {
  const doc = makePublicDocument(s).document;
  if (!doc) return s;
  const currentHtml = s.layout?.html || '';
  const stamp = createFreeLayoutStamp(currentHtml, doc, {
    preset: detectHtmlPreset(currentHtml),
    forcePreset: !currentHtml,
    includeImages: include ? true : 'remove',
  }).layout;
  syncCommittedLayout(s, stamp);
  return s;
}

export function uploadSessionImage(s: EditorialSession, dataUrl: string, caption: string): EditorialSession {
  const doc = makePublicDocument(s).document;
  if (!doc) return s;
  const currentHtml = s.layout?.html || '';
  const imageItem: SessionImageItem = { id: 'img-' + crypto.randomUUID().slice(0, 8), src: dataUrl, caption, kind: 'uploaded', createdAt: Date.now() };
  const stamp = createFreeLayoutStamp(currentHtml, doc, {
    preset: detectHtmlPreset(currentHtml),
    forcePreset: !currentHtml,
    includeImages: true,
    customImages: [{ src: dataUrl, caption }],
  }).layout;
  s.sessionImages = [...(s.sessionImages ?? []), imageItem];
  syncCommittedLayout(s, stamp);
  return s;
}

export function insertSessionImageAtBlock(s: EditorialSession, image: SessionImageItem, afterBlockId: string, replaceFigureIndex?: number): EditorialSession {
  const doc = makePublicDocument(s).document;
  if (!doc) return s;
  const currentHtml = s.layout?.html || '';
  const placements = extractCurrentPlacements(currentHtml);
  const nextItem = { afterBlockId, src: image.src, caption: image.caption, imageId: image.id };
  if (typeof replaceFigureIndex === 'number' && replaceFigureIndex >= 0 && replaceFigureIndex < placements.length) {
    placements[replaceFigureIndex] = { ...nextItem, afterBlockId: placements[replaceFigureIndex].afterBlockId };
  } else {
    placements.push(nextItem);
  }
  const stamp = createFreeLayoutStamp(currentHtml, doc, {
    preset: detectHtmlPreset(currentHtml),
    forcePreset: !currentHtml,
    includeImages: true,
    figurePlacements: placements,
  }).layout;
  syncCommittedLayout(s, stamp);
  return s;
}

export function removeSessionFigure(s: EditorialSession, figureIndex: number): EditorialSession {
  const doc = makePublicDocument(s).document;
  if (!doc || !s.layout?.html) return s;
  const currentHtml = s.layout.html;
  const placements = extractCurrentPlacements(currentHtml).filter((_, idx) => idx !== figureIndex);
  const stamp = createFreeLayoutStamp(currentHtml, doc, {
    preset: detectHtmlPreset(currentHtml),
    includeImages: placements.length ? true : 'remove',
    figurePlacements: placements,
  }).layout;
  syncCommittedLayout(s, stamp);
  return s;
}

function formatBlockMarkdown(block: ContentBlock, updated?: string): string {
  if (updated === undefined) {
    if (block.kind === 'heading') return /^#{1,6}\s/.test(block.text) ? block.text : `## ${block.text}`;
    if (block.kind === 'quote') return block.text.startsWith('>') ? block.text : `> ${block.text}`;
    if (block.kind === 'list') return /^(?:[-*]|\d+\.)\s/.test(block.text) ? block.text : `- ${block.text}`;
    return block.text;
  }
  const clean = updated.replace(/[\r\n]+/g, ' ').trim();
  if (block.kind === 'heading') return (block.text.match(/^(#{1,6}\s+)/)?.[1] ?? '## ') + clean;
  if (block.kind === 'quote') return `> ${clean}`;
  if (block.kind === 'list') return `- ${clean}`;
  return clean;
}

export function updateCandidateTextInSession(s: EditorialSession, patch: CandidateTextPatch): EditorialSession {
  const prevCandidate = s.candidate;
  if (!prevCandidate) return s;
  let next = !s.snapshots?.length ? recordSessionSnapshot(s, 'manual_edit', '编辑前版本') : s;
  const candidate = next.candidate ?? prevCandidate;
  const nextTitle = patch.title?.trim() || candidate.title;
  const oldBlocks = candidate.blocks;
  const nextBody = patch.blockUpdates && Object.keys(patch.blockUpdates).length > 0
    ? oldBlocks.map(block => formatBlockMarkdown(block, patch.blockUpdates?.[block.id])).join('\n\n')
    : candidate.bodyMarkdown;
  const nextBlocks = parseContentBlocks(nextBody);
  const nextContentHash = artifactContentHash(nextTitle, nextBody, candidate.assets);
  const idMap = new Map<string, string>();
  oldBlocks.forEach((b, idx) => {
    if (nextBlocks[idx]) idMap.set(b.id, nextBlocks[idx].id);
  });
  const contentChanged = nextContentHash !== candidate.contentHash;
  const updatedCandidate = {
    ...candidate,
    title: nextTitle,
    bodyMarkdown: nextBody,
    blocks: nextBlocks,
    claimLinks: candidate.claimLinks
      .map(link => ({ ...link, blockId: idMap.get(link.blockId) ?? link.blockId }))
      .filter(link => nextBlocks.some(b => b.id === link.blockId)),
    contentHash: nextContentHash,
    revision: candidate.revision + 1,
  };
  next.candidate = updatedCandidate;
  if (next.layout?.html) {
    const placements = extractCurrentPlacements(next.layout.html).map((p, idx) => {
      const mappedAfter = p.afterBlockId === 'title' ? 'title' : (idMap.get(p.afterBlockId) ?? p.afterBlockId);
      const capUpdate = patch.captionUpdates?.find(u => u.figureIndex === idx);
      return { ...p, afterBlockId: mappedAfter, caption: capUpdate ? capUpdate.caption : p.caption };
    });
    const parsedDom = new DOMParser().parseFromString(next.layout.html, 'text/html');
    for (const el of parsedDom.querySelectorAll('[data-editorial-block]')) {
      const oldId = el.getAttribute('data-editorial-block');
      if (oldId && idMap.has(oldId)) el.setAttribute('data-editorial-block', idMap.get(oldId)!);
    }
    const doc = makePublicDocument(next).document ?? projectPublicArtifact(updatedCandidate);
    if (doc) {
      next.layout = createFreeLayoutStamp(parsedDom.body.innerHTML, doc, {
        preset: detectHtmlPreset(next.layout.html),
        includeImages: placements.length ? true : false,
        ...(placements.length ? { figurePlacements: placements } : {}),
      }).layout;
    }
  }
  if (contentChanged) {
    delete next.review;
    delete next.committed;
    if (next.phase === 'confirmed' || next.phase === 'pending_confirmation') {
      next.phase = 'writing';
    }
  }
  next.gate = canHandoff(next);
  next.revision++;
  return recordSessionSnapshot(next, 'manual_edit', '手动编辑');
}
