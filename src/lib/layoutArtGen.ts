import { callImageAPI } from '@/lib/apiClient';
import {
  hexToRgb,
  normalizeHex,
  rgbRelativeLuminance,
  rgbToHex,
} from '@/lib/layoutBlueprint';

export interface GeneratedArtAsset {
  src: string;
  sampledEdgeHex?: string;
  centerLuminance?: number;
  prompt?: string;
}

export interface LayoutArtBundle {
  hero?: GeneratedArtAsset;
  section?: GeneratedArtAsset;
  transition?: GeneratedArtAsset;
}

export type ArtSlotAction = 'generate' | 'keep' | 'remove';

export interface LayoutArtPrompts {
  heroPrompt?: string;
  sectionPrompt?: string;
  transitionPrompt?: string;
  artActions?: {
    hero?: ArtSlotAction;
    section?: ArtSlotAction;
    transition?: ArtSlotAction;
  };
}

export type LayoutImageGenerator = (
  prompt: string,
  size?: '1280x720' | '1024x1024',
  signal?: AbortSignal,
) => Promise<string | null>;

function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) return Promise.resolve(fallback);
  return new Promise(resolve => {
    let settled = false;
    const finish = (value: T) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => finish(fallback);
    const timer = setTimeout(() => finish(fallback), ms);
    signal?.addEventListener('abort', onAbort, { once: true });
    promise
      .then(v => finish(v))
      .catch(() => finish(fallback));
  });
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T | null> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.resolve(null);
  return new Promise(resolve => {
    let settled = false;
    const finish = (value: T | null) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => finish(null);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      v => finish(v),
      () => finish(null),
    );
  });
}

/**
 * Call ECNU text-to-image API (`ecnu-image`) and normalize to a data URL or HTTPS URL.
 * Gracefully returns null on timeout, abort, or service error so layout falls back smoothly.
 */
export function fetchRawGeneratedImage(
  prompt: string,
  size?: '1280x720' | '1024x1024',
  signal?: AbortSignal,
): Promise<string | null>;
export function fetchRawGeneratedImage(
  prompt: string,
  size?: '1280x720' | '1024x1024',
  timeoutMs?: number,
  signal?: AbortSignal,
): Promise<string | null>;
export async function fetchRawGeneratedImage(
  prompt: string,
  size: '1280x720' | '1024x1024' = '1280x720',
  timeoutMsOrSignal: number | AbortSignal = 20_000,
  signalArg?: AbortSignal,
): Promise<string | null> {
  const timeoutMs = typeof timeoutMsOrSignal === 'number' ? timeoutMsOrSignal : 20_000;
  const signal = typeof timeoutMsOrSignal === 'number' ? signalArg : timeoutMsOrSignal;
  if (signal?.aborted) return null;
  const trimmed = prompt.trim();
  if (!trimmed) return null;
  try {
    const res = await withTimeout(
      callImageAPI(
        trimmed,
        {
          prompt: trimmed,
          size,
          responseFormat: 'b64_json',
        },
        signal,
      ),
      timeoutMs,
      null,
      signal,
    );
    if (signal?.aborted) return null;
    const first = res?.data?.[0];
    if (!first) return null;
    if (typeof first.b64_json === 'string' && first.b64_json.trim()) {
      const b64 = first.b64_json.trim();
      return b64.startsWith('data:image/') ? b64 : `data:image/png;base64,${b64}`;
    }
    if (typeof first.url === 'string' && /^https:\/\//i.test(first.url)) {
      return first.url;
    }
    return null;
  } catch {
    return null;
  }
}

function loadBrowserImage(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    if (!src.startsWith('data:')) img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawCoverCrop(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  targetW: number,
  targetH: number,
): void {
  const sw = img.naturalWidth || img.width || targetW;
  const sh = img.naturalHeight || img.height || targetH;
  const targetRatio = targetW / targetH;
  const srcRatio = sw / sh;
  let sx = 0;
  let sy = 0;
  let cropW = sw;
  let cropH = sh;
  if (srcRatio > targetRatio) {
    cropW = Math.round(sh * targetRatio);
    sx = Math.round((sw - cropW) / 2);
  } else {
    cropH = Math.round(sw / targetRatio);
    sy = Math.round((sh - cropH) / 2);
  }
  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, targetW, targetH);
}

function sampleMedianRowRgb(
  ctx: CanvasRenderingContext2D,
  width: number,
  yStart: number,
  rows: number,
): [number, number, number] | null {
  try {
    const data = ctx.getImageData(0, yStart, width, rows).data;
    const rs: number[] = [];
    const gs: number[] = [];
    const bs: number[] = [];
    for (let i = 0; i < data.length; i += 16) {
      rs.push(data[i]);
      gs.push(data[i + 1]);
      bs.push(data[i + 2]);
    }
    if (!rs.length) return null;
    rs.sort((a, b) => a - b);
    gs.sort((a, b) => a - b);
    bs.sort((a, b) => a - b);
    const mid = Math.floor(rs.length / 2);
    return [rs[mid], gs[mid], bs[mid]];
  } catch {
    return null;
  }
}

function measureCenterRegionLuminance(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): number {
  try {
    const x0 = Math.floor(width * 0.2);
    const y0 = Math.floor(height * 0.28);
    const w = Math.max(1, Math.floor(width * 0.6));
    const h = Math.max(1, Math.floor(height * 0.44));
    const data = ctx.getImageData(x0, y0, w, h).data;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      sum += rgbRelativeLuminance(data[i], data[i + 1], data[i + 2]);
      count++;
    }
    return count > 0 ? Number((sum / count).toFixed(3)) : 0.4;
  } catch {
    return 0.4;
  }
}

/**
 * Resize/crop a generated image to compact JPEG dimensions, sample edge hex (for hero),
 * feather edges cleanly into targetCanvasHex, and measure center luminance (for section ribbon).
 */
export async function processLayoutArtOnCanvas(
  rawSrc: string,
  role: 'hero' | 'section' | 'transition',
  fallbackCanvasHex: string,
  allowEdgeSampling = true,
): Promise<GeneratedArtAsset> {
  const fallbackAsset: GeneratedArtAsset = {
    src: rawSrc,
    sampledEdgeHex: fallbackCanvasHex,
    centerLuminance: 0.35,
  };
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return fallbackAsset;
  }
  const targetW = role === 'hero' ? 720 : role === 'transition' ? 680 : 640;
  const targetH = role === 'hero' ? 380 : role === 'transition' ? 186 : 200;
  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) {
    return fallbackAsset;
  }
  const img = await loadBrowserImage(rawSrc);
  if (!img) {
    return fallbackAsset;
  }

  try {
    drawCoverCrop(ctx, img, targetW, targetH);

    let effectiveEdgeHex = fallbackCanvasHex;
    if (role === 'hero' && allowEdgeSampling) {
      const sampled = sampleMedianRowRgb(ctx, targetW, Math.max(0, targetH - 6), 6);
      if (sampled && rgbRelativeLuminance(sampled[0], sampled[1], sampled[2]) >= 0.72) {
        effectiveEdgeHex = rgbToHex(sampled[0], sampled[1], sampled[2]);
      }
    }

    const [er, eg, eb] = hexToRgb(normalizeHex(effectiveEdgeHex) ?? '#ffffff');
    const centerLuminance = role === 'section' ? measureCenterRegionLuminance(ctx, targetW, targetH) : undefined;

    if (role === 'hero') {
      const fadeStart = Math.round(targetH * 0.82);
      const grad = ctx.createLinearGradient(0, fadeStart, 0, targetH);
      grad.addColorStop(0, `rgba(${er}, ${eg}, ${eb}, 0)`);
      grad.addColorStop(1, `rgba(${er}, ${eg}, ${eb}, 1)`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, fadeStart, targetW, targetH - fadeStart);
    } else {
      // Soft feather on outer edges so section & transition motifs fuse cleanly into canvasBg without clipping center detail
      const vBand = Math.round(targetH * 0.1);
      const topG = ctx.createLinearGradient(0, 0, 0, vBand);
      topG.addColorStop(0, `rgba(${er}, ${eg}, ${eb}, 1)`);
      topG.addColorStop(1, `rgba(${er}, ${eg}, ${eb}, 0)`);
      ctx.fillStyle = topG;
      ctx.fillRect(0, 0, targetW, vBand);

      const botG = ctx.createLinearGradient(0, targetH - vBand, 0, targetH);
      botG.addColorStop(0, `rgba(${er}, ${eg}, ${eb}, 0)`);
      botG.addColorStop(1, `rgba(${er}, ${eg}, ${eb}, 1)`);
      ctx.fillStyle = botG;
      ctx.fillRect(0, targetH - vBand, targetW, vBand);

      const hBand = Math.round(targetW * 0.06);
      const leftG = ctx.createLinearGradient(0, 0, hBand, 0);
      leftG.addColorStop(0, `rgba(${er}, ${eg}, ${eb}, 1)`);
      leftG.addColorStop(1, `rgba(${er}, ${eg}, ${eb}, 0)`);
      ctx.fillStyle = leftG;
      ctx.fillRect(0, 0, hBand, targetH);

      const rightG = ctx.createLinearGradient(targetW - hBand, 0, targetW, 0);
      rightG.addColorStop(0, `rgba(${er}, ${eg}, ${eb}, 0)`);
      rightG.addColorStop(1, `rgba(${er}, ${eg}, ${eb}, 1)`);
      ctx.fillStyle = rightG;
      ctx.fillRect(targetW - hBand, 0, hBand, targetH);
    }

    const encoded = canvas.toDataURL('image/jpeg', 0.86);
    return {
      src: encoded && encoded.startsWith('data:image/') ? encoded : rawSrc,
      sampledEdgeHex: effectiveEdgeHex,
      ...(centerLuminance !== undefined ? { centerLuminance } : {}),
    };
  } catch {
    return { src: rawSrc, sampledEdgeHex: fallbackCanvasHex, centerLuminance: 0.35 };
  }
}

export interface GenerateLayoutArtParams {
  prompts: LayoutArtPrompts;
  previousArt?: LayoutArtBundle;
  targetCanvasHex: string;
  allowHeroEdgeSampling?: boolean;
  generateImage?: LayoutImageGenerator;
  signal?: AbortSignal;
}

export async function generateLayoutArtBundle(params: GenerateLayoutArtParams): Promise<LayoutArtBundle> {
  const { prompts, previousArt, targetCanvasHex, allowHeroEdgeSampling = true, generateImage = fetchRawGeneratedImage, signal } = params;
  if (signal?.aborted) return {};
  const actions = prompts.artActions ?? {};

  const resolveSlotAction = (slot: 'hero' | 'section' | 'transition', prompt?: string): ArtSlotAction => {
    const explicit = actions[slot];
    if (explicit) return explicit;
    if (prompt && prompt.trim()) return 'generate';
    if (previousArt?.[slot]) return 'keep';
    return 'remove';
  };

  const heroAction = resolveSlotAction('hero', prompts.heroPrompt);
  const sectionAction = resolveSlotAction('section', prompts.sectionPrompt);
  const transitionAction = resolveSlotAction('transition', prompts.transitionPrompt);

  const generated = await raceWithAbort(
    Promise.all([
      heroAction === 'generate' && prompts.heroPrompt
        ? generateImage(prompts.heroPrompt, '1280x720', signal).catch(() => null)
        : Promise.resolve(null),
      sectionAction === 'generate' && prompts.sectionPrompt
        ? generateImage(prompts.sectionPrompt, '1280x720', signal).catch(() => null)
        : Promise.resolve(null),
      transitionAction === 'generate' && prompts.transitionPrompt
        ? generateImage(prompts.transitionPrompt, '1280x720', signal).catch(() => null)
        : Promise.resolve(null),
    ]),
    signal,
  );
  if (!generated || signal?.aborted) return {};
  const [rawHero, rawSection, rawTransition] = generated;

  const bundle: LayoutArtBundle = {};
  let effectiveCanvasHex = targetCanvasHex;

  if (heroAction === 'keep' && previousArt?.hero) {
    bundle.hero = previousArt.hero;
    if (allowHeroEdgeSampling && previousArt.hero.sampledEdgeHex) {
      effectiveCanvasHex = previousArt.hero.sampledEdgeHex;
    }
  } else if (heroAction === 'generate' && rawHero) {
    if (signal?.aborted) return {};
    const processed = await processLayoutArtOnCanvas(rawHero, 'hero', targetCanvasHex, allowHeroEdgeSampling);
    bundle.hero = { ...processed, prompt: prompts.heroPrompt };
    if (allowHeroEdgeSampling && processed.sampledEdgeHex) {
      effectiveCanvasHex = processed.sampledEdgeHex;
    }
  } else if (heroAction === 'generate' && previousArt?.hero) {
    bundle.hero = previousArt.hero;
  }

  if (signal?.aborted) return {};

  if (sectionAction === 'keep' && previousArt?.section) {
    bundle.section = previousArt.section;
  } else if (sectionAction === 'generate' && rawSection) {
    const processed = await processLayoutArtOnCanvas(rawSection, 'section', effectiveCanvasHex, false);
    bundle.section = { ...processed, prompt: prompts.sectionPrompt };
  } else if (sectionAction === 'generate' && previousArt?.section) {
    bundle.section = previousArt.section;
  }

  if (signal?.aborted) return {};

  if (transitionAction === 'keep' && previousArt?.transition) {
    bundle.transition = previousArt.transition;
  } else if (transitionAction === 'generate' && rawTransition) {
    const processed = await processLayoutArtOnCanvas(rawTransition, 'transition', effectiveCanvasHex, false);
    bundle.transition = { ...processed, prompt: prompts.transitionPrompt };
  } else if (transitionAction === 'generate' && previousArt?.transition) {
    bundle.transition = previousArt.transition;
  }

  return bundle;
}
