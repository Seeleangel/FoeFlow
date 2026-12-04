import { hashText, type EditorialSession, type LayoutStamp, type SessionImageItem, type SessionSnapshot } from '@/lib/editorialTypes';

export const MAX_SESSION_SNAPSHOTS = 20;
const RECENT_LAYOUT_SNAPSHOT_COUNT = 5;
const INLINE_DATA_IMAGE_LIMIT = 8 * 1024;
const MANUAL_EDIT_COALESCE_MS = 5000;

function deduplicateLayoutForSnapshot(
  layout: LayoutStamp,
  sessionImages: SessionImageItem[],
): LayoutStamp {
  const idBySrc = new Map<string, string>();
  for (const img of sessionImages) {
    if (img.src.startsWith('data:image/') && !idBySrc.has(img.src)) {
      idBySrc.set(img.src, img.id);
    }
  }
  const cloned = structuredClone(layout);
  if (!idBySrc.size) return cloned;
  cloned.html = cloned.html.replace(
    /(\bsrc\s*=\s*)(["'])(data:image\/[^"']*)\2/gi,
    (match, attr: string, quote: string, url: string) => {
      const id = idBySrc.get(url);
      return id ? `${attr}${quote}foeflow-img://${id}${quote}` : match;
    },
  );
  return cloned;
}

function hasLargeInlineDataImage(html: string): boolean {
  const matches = html.match(/data:image\/[^\s"'<>)]+/gi);
  return Boolean(matches?.some(uri => uri.length > INLINE_DATA_IMAGE_LIMIT));
}

function trimOlderSnapshotLayouts(
  snapshots: SessionSnapshot[],
  sessionImages: SessionImageItem[],
): SessionSnapshot[] {
  const keepLayoutThreshold = Math.max(0, snapshots.length - RECENT_LAYOUT_SNAPSHOT_COUNT);
  return snapshots.map((snap, index) => {
    if (index >= keepLayoutThreshold || !snap.layout) return snap;
    const deduped = deduplicateLayoutForSnapshot(snap.layout, sessionImages);
    if (hasLargeInlineDataImage(deduped.html)) {
      const { layout: _dropped, ...rest } = snap;
      return rest;
    }
    return deduped.html !== snap.layout.html ? { ...snap, layout: deduped } : snap;
  });
}

function rehydrateLayoutFromSession(
  layout: LayoutStamp,
  sessionImages: SessionImageItem[],
): LayoutStamp | undefined {
  const srcById = new Map(sessionImages.map(img => [img.id, img.src]));
  let missingImage = false;
  let hydrated = false;
  const hydratedHtml = layout.html.replace(/foeflow-img:\/\/([^\s"'<>()]+)/g, (match, imageId: string) => {
    const src = srcById.get(imageId);
    if (!src) {
      missingImage = true;
      return match;
    }
    hydrated = true;
    return src;
  });
  if (missingImage || !hydratedHtml.trim()) return undefined;
  const cloned = structuredClone(layout);
  cloned.html = hydratedHtml;
  if (hydrated) {
    cloned.htmlHash = hashText(hydratedHtml);
  }
  return cloned;
}

/**
 * Append a reversible draft+layout snapshot to the session history.
 * Coalesces rapid consecutive manual inline edits within 5s so keystrokes do not crowd out AI versions.
 */
export function recordSessionSnapshot(
  session: EditorialSession,
  source: SessionSnapshot['source'],
  label: string,
): EditorialSession {
  if (!session.candidate) return session;
  const currentCandidateHash = session.candidate.contentHash;
  const currentLayoutHash = session.layout?.htmlHash;
  const existing = session.snapshots ?? [];
  const latest = existing[existing.length - 1];
  if (
    latest &&
    latest.candidate.contentHash === currentCandidateHash &&
    (latest.layout?.htmlHash ?? undefined) === (currentLayoutHash ?? undefined)
  ) {
    return session;
  }

  const sessionImages = session.sessionImages ?? [];
  const nowMs = Date.now();
  const nextSnapshot: SessionSnapshot = {
    id: 'snap-' + hashText(`${currentCandidateHash}:${currentLayoutHash ?? ''}:${nowMs}:${existing.length}`).slice(0, 16),
    createdAt: new Date(nowMs).toISOString(),
    source,
    label: label.trim() || '版本快照',
    candidate: structuredClone(session.candidate),
    ...(session.layout ? { layout: deduplicateLayoutForSnapshot(session.layout, sessionImages) } : {}),
  };

  if (
    source === 'manual_edit' &&
    latest &&
    latest.source === 'manual_edit' &&
    Number.isFinite(Date.parse(latest.createdAt)) &&
    nowMs - Date.parse(latest.createdAt) < MANUAL_EDIT_COALESCE_MS
  ) {
    return {
      ...session,
      snapshots: trimOlderSnapshotLayouts([...existing.slice(0, -1), nextSnapshot], sessionImages),
    };
  }

  const nextSnapshots = trimOlderSnapshotLayouts([...existing, nextSnapshot].slice(-MAX_SESSION_SNAPSHOTS), sessionImages);
  return {
    ...session,
    snapshots: nextSnapshots,
  };
}

/**
 * Restore a historical draft/layout snapshot while preserving the pre-restore state so undo is reversible.
 */
export function restoreSessionSnapshot(session: EditorialSession, snapshotId: string): EditorialSession {
  const target = (session.snapshots ?? []).find(snap => snap.id === snapshotId);
  if (!target) return session;

  let next = structuredClone(session);
  next = recordSessionSnapshot(next, 'restore', '切换前版本');

  const nextCandidateRev = Math.max((next.candidate?.revision ?? 0) + 1, target.candidate.revision + 1);
  next.candidate = {
    ...structuredClone(target.candidate),
    revision: nextCandidateRev,
  };
  const restoredLayout = target.layout && target.layout.contentHash === target.candidate.contentHash
    ? rehydrateLayoutFromSession(target.layout, next.sessionImages ?? [])
    : undefined;
  if (restoredLayout) {
    next.layout = restoredLayout;
  } else {
    delete next.layout;
  }
  delete next.review;
  delete next.gate;
  delete next.committed;
  next.humanVerifications = [];
  next.phase = 'writing';
  next.selectedOutput = 'candidate';
  next.revision++;
  return next;
}

/**
 * Restore the most recent snapshot whose draft content or layout HTML differs from the active state.
 */
export function undoLastSnapshot(session: EditorialSession): EditorialSession {
  const snapshots = session.snapshots ?? [];
  const currentCandidateHash = session.candidate?.contentHash;
  const currentLayoutHash = session.layout?.htmlHash;
  for (let i = snapshots.length - 1; i >= 0; i--) {
    const snap = snapshots[i];
    if (
      snap.candidate.contentHash !== currentCandidateHash ||
      (snap.layout?.htmlHash ?? undefined) !== (currentLayoutHash ?? undefined)
    ) {
      return restoreSessionSnapshot(session, snap.id);
    }
  }
  return session;
}
