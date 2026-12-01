import type { XiumiPresetKey } from '@/lib/xiumiHtml';

export interface XiumiStickerPalette {
  primary: string;
  secondary: string;
  tint: string;
  ribbon: string;
  berry: string;
  ink: string;
}

export type XiumiStickerId =
  | 'book'
  | 'pen'
  | 'laurel'
  | 'envelope'
  | 'lamp'
  | 'ginkgo'
  | 'magnolia'
  | 'bamboo'
  | 'teacup'
  | 'bauble'
  | 'mitten'
  | 'branch'
  | 'plane'
  | 'ribbon'
  | 'sparkle';

const STICKER_PALETTES: Record<XiumiPresetKey, XiumiStickerPalette> = {
  academic: {
    primary: '#2b5b84',
    secondary: '#7eb8da',
    tint: '#eef6fb',
    ribbon: '#f3c46b',
    berry: '#8ab4d6',
    ink: '#173b6c',
  },
  minimal: {
    primary: '#1b4d3e',
    secondary: '#7ca982',
    tint: '#f2f7f3',
    ribbon: '#ebd08e',
    berry: '#9dc09d',
    ink: '#244237',
  },
  editorial: {
    primary: '#8c1515',
    secondary: '#c96f6b',
    tint: '#faf6f0',
    ribbon: '#d9a94e',
    berry: '#dfb08c',
    ink: '#5c1414',
  },
  youth: {
    primary: '#b83b1b',
    secondary: '#f2a65a',
    tint: '#fcf6f0',
    ribbon: '#f6c667',
    berry: '#ea8663',
    ink: '#7d2812',
  },
};

export function getXiumiStickerPalette(preset: XiumiPresetKey): XiumiStickerPalette {
  return STICKER_PALETTES[preset] ?? STICKER_PALETTES.editorial;
}

const SVG_INLINE_STYLE = 'display: inline-block; vertical-align: middle; flex-shrink: 0; overflow: visible; pointer-events: none; user-select: none;';

function wrapStickerSvg(role: string, viewBox: string, width: number, height: number, inner: string): string {
  return `<svg data-xiumi-decor="true" data-xiumi-role="${role}" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${width}" height="${height}" style="${SVG_INLINE_STYLE}">${inner}</svg>`;
}

/**
 * 1. Hanging Ribbon Bauble / Ornament
 */
export function buildHangingOrnamentSvg(preset: XiumiPresetKey, size = 42): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<line x1="32" y1="0" x2="32" y2="17" stroke="${c.ribbon}" stroke-width="1.8" stroke-dasharray="2 2" />`,
    `<path d="M32 14 C23 6 14 11 19 18 C22 21 28 18 32 15 Z" fill="${c.ribbon}" fill-opacity="0.92" stroke="${c.primary}" stroke-width="1.2" stroke-linejoin="round" />`,
    `<path d="M32 14 C41 6 50 11 45 18 C42 21 36 18 32 15 Z" fill="${c.ribbon}" fill-opacity="0.92" stroke="${c.primary}" stroke-width="1.2" stroke-linejoin="round" />`,
    `<path d="M30 15 L23 25 M34 15 L41 25" stroke="${c.ribbon}" stroke-width="2" stroke-linecap="round" />`,
    `<rect x="27" y="18" width="10" height="5" rx="2" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.2" />`,
    `<circle cx="32" cy="44" r="22" fill="${c.tint}" stroke="${c.secondary}" stroke-width="1.6" />`,
    `<circle cx="29" cy="41" r="18" fill="${c.secondary}" fill-opacity="0.24" />`,
    `<ellipse cx="35" cy="48" rx="14" ry="11" fill="${c.berry}" fill-opacity="0.28" />`,
    `<path d="M11 43 Q21 37 32 43 T53 43" fill="none" stroke="${c.secondary}" stroke-width="1.5" stroke-dasharray="3 2" />`,
    `<path d="M32 31 V57 M20 44 H44 M23.5 35.5 L40.5 52.5 M40.5 35.5 L23.5 52.5" stroke="${c.primary}" stroke-width="1.5" stroke-linecap="round" stroke-opacity="0.82" />`,
    `<circle cx="32" cy="44" r="3.2" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.1" />`,
    `<circle cx="22" cy="34" r="1.6" fill="${c.ribbon}" />`,
    `<circle cx="42" cy="53" r="1.6" fill="${c.secondary}" />`,
  ].join('');
  return wrapStickerSvg('sticker-bauble', '0 0 64 72', size, Math.round(size * 1.12), body);
}

/**
 * 2. Steaming Patterned Teacup
 */
export function buildTeacupStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M23 18 C20 13 25 9 23 4" fill="none" stroke="${c.secondary}" stroke-width="1.5" stroke-linecap="round" stroke-opacity="0.75" />`,
    `<path d="M32 16 C29 11 35 7 32 2" fill="none" stroke="${c.ribbon}" stroke-width="1.6" stroke-linecap="round" stroke-opacity="0.85" />`,
    `<path d="M41 18 C38 13 43 9 41 4" fill="none" stroke="${c.secondary}" stroke-width="1.5" stroke-linecap="round" stroke-opacity="0.75" />`,
    `<ellipse cx="32" cy="52" rx="24" ry="5" fill="${c.secondary}" fill-opacity="0.28" stroke="${c.primary}" stroke-width="1.3" />`,
    `<path d="M48 28 C57 28 58 41 47 42" fill="none" stroke="${c.primary}" stroke-width="2.4" stroke-linecap="round" />`,
    `<path d="M14 23 H50 L46 44 C45 49 39 51 32 51 C25 51 19 49 18 44 Z" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.6" stroke-linejoin="round" />`,
    `<ellipse cx="32" cy="23" rx="18" ry="4.2" fill="${c.ribbon}" fill-opacity="0.55" stroke="${c.primary}" stroke-width="1.4" />`,
    `<path d="M16 33 Q24 29 32 33 T48 33" fill="none" stroke="${c.secondary}" stroke-width="1.8" stroke-linecap="round" />`,
    `<path d="M17 39 Q24 43 32 39 T47 39" fill="none" stroke="${c.ribbon}" stroke-width="1.8" stroke-linecap="round" />`,
    `<circle cx="24" cy="36" r="1.8" fill="${c.primary}" fill-opacity="0.75" />`,
    `<circle cx="32" cy="36" r="1.8" fill="${c.ribbon}" />`,
    `<circle cx="40" cy="36" r="1.8" fill="${c.primary}" fill-opacity="0.75" />`,
  ].join('');
  return wrapStickerSvg('sticker-teacup', '0 0 68 60', size, Math.round(size * 0.88), body);
}

/**
 * 3. Washi-Taped Berry / Botanical Branch
 */
export function buildTapedBranchStickerSvg(preset: XiumiPresetKey, size = 44): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M12 54 C24 42 36 28 52 12" fill="none" stroke="${c.primary}" stroke-width="2" stroke-linecap="round" />`,
    `<path d="M26 39 L16 27 M35 30 L49 33 M39 25 L35 12" fill="none" stroke="${c.primary}" stroke-width="1.5" stroke-linecap="round" />`,
    `<ellipse cx="22" cy="45" rx="6" ry="3.2" transform="rotate(-32 22 45)" fill="${c.secondary}" fill-opacity="0.45" stroke="${c.primary}" stroke-width="1.2" />`,
    `<ellipse cx="45" cy="21" rx="6" ry="3.2" transform="rotate(24 45 21)" fill="${c.secondary}" fill-opacity="0.45" stroke="${c.primary}" stroke-width="1.2" />`,
    `<circle cx="15" cy="25" r="4.5" fill="${c.secondary}" stroke="${c.primary}" stroke-width="1.3" />`,
    `<circle cx="22" cy="21" r="3.8" fill="${c.berry}" stroke="${c.primary}" stroke-width="1.2" />`,
    `<circle cx="34" cy="11" r="4.4" fill="${c.secondary}" stroke="${c.primary}" stroke-width="1.3" />`,
    `<circle cx="52" cy="11" r="4.8" fill="${c.berry}" stroke="${c.primary}" stroke-width="1.3" />`,
    `<circle cx="51" cy="33" r="4.2" fill="${c.secondary}" stroke="${c.primary}" stroke-width="1.3" />`,
    `<polygon points="18,40 42,32 45,41 21,49" fill="${c.ribbon}" fill-opacity="0.82" stroke="${c.primary}" stroke-width="1" stroke-dasharray="2 1.5" />`,
  ].join('');
  return wrapStickerSvg('sticker-branch', '0 0 68 64', size, Math.round(size * 0.94), body);
}

/**
 * 4. Cozy Mittens / Seasonal Charm Pair
 */
export function buildSidePairStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M20 15 Q34 3 48 15" fill="none" stroke="${c.ribbon}" stroke-width="1.8" stroke-dasharray="2.5 2" stroke-linecap="round" />`,
    `<g transform="rotate(-14 22 34)">`,
    `<rect x="13" y="16" width="16" height="6" rx="2.5" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.3" />`,
    `<path d="M14 22 H28 V38 A7 7 0 0 1 14 38 V32 L10 29 A2.8 2.8 0 0 1 13 24 L14 25 Z" fill="${c.secondary}" fill-opacity="0.55" stroke="${c.primary}" stroke-width="1.4" stroke-linejoin="round" />`,
    `<path d="M21 28 V38 M16 33 H26" stroke="${c.tint}" stroke-width="1.5" stroke-linecap="round" />`,
    `</g>`,
    `<g transform="rotate(14 46 34)">`,
    `<rect x="39" y="16" width="16" height="6" rx="2.5" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.3" />`,
    `<path d="M40 22 H54 V32 L55 25 A2.8 2.8 0 0 1 58 29 L54 32 V38 A7 7 0 0 1 40 38 Z" fill="${c.berry}" fill-opacity="0.65" stroke="${c.primary}" stroke-width="1.4" stroke-linejoin="round" />`,
    `<path d="M47 28 V38 M42 33 H52" stroke="${c.tint}" stroke-width="1.5" stroke-linecap="round" />`,
    `</g>`,
  ].join('');
  return wrapStickerSvg('sticker-pair', '0 0 68 60', size, Math.round(size * 0.88), body);
}

/**
 * 5. Snowflake / Botanical Crystal Cluster
 */
export function buildSparkleFlakeSvg(preset: XiumiPresetKey, size = 22): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<g stroke="${c.secondary}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" fill="none">`,
    `<line x1="18" y1="5" x2="18" y2="31" />`,
    `<line x1="6.7" y1="11.5" x2="29.3" y2="24.5" />`,
    `<line x1="29.3" y1="11.5" x2="6.7" y2="24.5" />`,
    `<polyline points="15,8 18,11 21,8" />`,
    `<polyline points="15,28 18,25 21,28" />`,
    `</g>`,
    `<circle cx="18" cy="18" r="2.6" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.1" />`,
    `<path d="M33 6 L34.2 9.8 L38 11 L34.2 12.2 L33 16 L31.8 12.2 L28 11 L31.8 9.8 Z" fill="${c.ribbon}" fill-opacity="0.88" />`,
    `<circle cx="32" cy="28" r="1.8" fill="${c.secondary}" fill-opacity="0.7" />`,
  ].join('');
  return wrapStickerSvg('sticker-flake', '0 0 40 40', size, size, body);
}

/**
 * 6. Open Book with Ribbon Bookmark (Academic / Reading)
 */
export function buildBookStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M10 18 Q21 13 32 19 Q43 13 54 18 V46 Q43 41 32 47 Q21 41 10 46 Z" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.6" stroke-linejoin="round" />`,
    `<line x1="32" y1="19" x2="32" y2="47" stroke="${c.primary}" stroke-width="1.5" />`,
    `<path d="M15 25 Q22 22 28 26 M15 32 Q22 29 28 33 M36 26 Q42 22 49 25 M36 33 Q42 29 49 32" fill="none" stroke="${c.secondary}" stroke-width="1.4" stroke-linecap="round" />`,
    `<path d="M32 44 L28 55 L32 52 L36 55 Z" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.2" stroke-linejoin="round" />`,
    `<circle cx="32" cy="11" r="2.4" fill="${c.ribbon}" />`,
  ].join('');
  return wrapStickerSvg('sticker-book', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 7. Fountain Pen Nib & Sparkle Trail (Writing / Column)
 */
export function buildPenStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M14 50 Q28 48 44 38" fill="none" stroke="${c.secondary}" stroke-width="1.6" stroke-dasharray="3 2" stroke-linecap="round" />`,
    `<polygon points="48,10 56,18 36,38 22,42 26,28" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.6" stroke-linejoin="round" />`,
    `<polygon points="44,14 52,22 47,27 39,19" fill="${c.ribbon}" fill-opacity="0.75" stroke="${c.primary}" stroke-width="1.2" />`,
    `<line x1="22" y1="42" x2="31" y2="33" stroke="${c.primary}" stroke-width="1.4" stroke-linecap="round" />`,
    `<circle cx="31" cy="33" r="2.2" fill="${c.primary}" />`,
    `<circle cx="14" cy="50" r="2.2" fill="${c.ribbon}" />`,
  ].join('');
  return wrapStickerSvg('sticker-pen', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 8. Academic Laurel Wreath & Star Crest (Honor / Forum / Defense)
 */
export function buildLaurelStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<circle cx="32" cy="30" r="18" fill="${c.tint}" stroke="${c.secondary}" stroke-width="1.3" stroke-dasharray="3 2" />`,
    `<path d="M26 48 C14 42 12 24 22 14" fill="none" stroke="${c.primary}" stroke-width="1.7" stroke-linecap="round" />`,
    `<path d="M38 48 C50 42 52 24 42 14" fill="none" stroke="${c.primary}" stroke-width="1.7" stroke-linecap="round" />`,
    `<ellipse cx="15" cy="34" rx="4.5" ry="2.2" transform="rotate(-35 15 34)" fill="${c.secondary}" fill-opacity="0.65" />`,
    `<ellipse cx="16" cy="24" rx="4.5" ry="2.2" transform="rotate(-20 16 24)" fill="${c.secondary}" fill-opacity="0.65" />`,
    `<ellipse cx="49" cy="34" rx="4.5" ry="2.2" transform="rotate(35 49 34)" fill="${c.secondary}" fill-opacity="0.65" />`,
    `<ellipse cx="48" cy="24" rx="4.5" ry="2.2" transform="rotate(20 48 24)" fill="${c.secondary}" fill-opacity="0.65" />`,
    `<polygon points="32,18 34.8,25.5 42.5,26 36.5,31 38.5,38.5 32,34.2 25.5,38.5 27.5,31 21.5,26 29.2,25.5" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.2" stroke-linejoin="round" />`,
  ].join('');
  return wrapStickerSvg('sticker-laurel', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 9. Wax-Sealed Envelope Letter (Tribute / Alumni / Invitation)
 */
export function buildEnvelopeStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<rect x="10" y="16" width="44" height="30" rx="4" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.6" />`,
    `<path d="M11 45 L26 31 M53 45 L38 31" stroke="${c.secondary}" stroke-width="1.3" stroke-linecap="round" />`,
    `<path d="M10 17 L32 34 L54 17" fill="${c.secondary}" fill-opacity="0.22" stroke="${c.primary}" stroke-width="1.5" stroke-linejoin="round" />`,
    `<circle cx="32" cy="33" r="5.5" fill="${c.berry}" stroke="${c.primary}" stroke-width="1.3" />`,
    `<circle cx="32" cy="33" r="2.2" fill="${c.ribbon}" />`,
  ].join('');
  return wrapStickerSvg('sticker-envelope', '0 0 64 58', size, Math.round(size * 0.9), body);
}

/**
 * 10. Warm Study Desk Lamp (Night Study / Campus Guardians)
 */
export function buildLampStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<polygon points="18,26 46,26 52,48 12,48" fill="${c.ribbon}" fill-opacity="0.24" />`,
    `<path d="M22 12 H42 L48 26 H16 Z" fill="${c.secondary}" fill-opacity="0.55" stroke="${c.primary}" stroke-width="1.6" stroke-linejoin="round" />`,
    `<line x1="32" y1="26" x2="32" y2="48" stroke="${c.primary}" stroke-width="2" stroke-linecap="round" />`,
    `<ellipse cx="32" cy="49" rx="13" ry="3.8" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.5" />`,
    `<circle cx="32" cy="27" r="3.2" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.1" />`,
  ].join('');
  return wrapStickerSvg('sticker-lamp', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 11. Ginkgo Leaf Pair (Autumn Campus / Humanities)
 */
export function buildGinkgoStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M30 50 Q28 38 26 28" fill="none" stroke="${c.primary}" stroke-width="1.6" stroke-linecap="round" />`,
    `<path d="M26 30 C12 26 10 12 22 10 C25 14 27 14 29 9 C40 11 40 25 26 30 Z" fill="${c.ribbon}" fill-opacity="0.82" stroke="${c.primary}" stroke-width="1.4" stroke-linejoin="round" />`,
    `<path d="M34 50 Q38 40 42 32" fill="none" stroke="${c.primary}" stroke-width="1.5" stroke-linecap="round" />`,
    `<path d="M41 34 C31 30 31 19 40 17 C42 20 44 20 46 17 C54 19 53 31 41 34 Z" fill="${c.secondary}" fill-opacity="0.55" stroke="${c.primary}" stroke-width="1.3" stroke-linejoin="round" />`,
  ].join('');
  return wrapStickerSvg('sticker-ginkgo', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 12. Spring Magnolia Blossom Branch (Spring / Renewal / Aesthetic)
 */
export function buildMagnoliaStickerSvg(preset: XiumiPresetKey, size = 42): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M12 48 Q28 38 52 20" fill="none" stroke="${c.primary}" stroke-width="2" stroke-linecap="round" />`,
    `<path d="M28 36 C20 26 23 12 31 10 C35 14 36 24 28 36 Z" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.4" />`,
    `<path d="M28 36 C28 22 38 12 44 16 C44 25 37 33 28 36 Z" fill="${c.secondary}" fill-opacity="0.38" stroke="${c.primary}" stroke-width="1.4" />`,
    `<path d="M28 36 C18 32 15 22 21 18 C25 22 27 29 28 36 Z" fill="${c.berry}" fill-opacity="0.45" stroke="${c.primary}" stroke-width="1.3" />`,
    `<ellipse cx="46" cy="17" rx="5" ry="2.8" transform="rotate(-35 46 17)" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.2" />`,
  ].join('');
  return wrapStickerSvg('sticker-magnolia', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 13. Bamboo Stalk & Leaves (Minimal / Solar Term / Tranquility)
 */
export function buildBambooStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M24 52 L28 10 M22 32 H29 M24 20 H31" fill="none" stroke="${c.primary}" stroke-width="2" stroke-linecap="round" />`,
    `<path d="M27 22 Q42 15 50 22 Q38 27 27 22 Z" fill="${c.secondary}" fill-opacity="0.65" stroke="${c.primary}" stroke-width="1.3" stroke-linejoin="round" />`,
    `<path d="M26 33 Q40 29 46 37 Q35 39 26 33 Z" fill="${c.ribbon}" fill-opacity="0.65" stroke="${c.primary}" stroke-width="1.3" stroke-linejoin="round" />`,
    `<path d="M25 27 Q13 21 10 28 Q18 32 25 27 Z" fill="${c.secondary}" fill-opacity="0.5" stroke="${c.primary}" stroke-width="1.3" stroke-linejoin="round" />`,
  ].join('');
  return wrapStickerSvg('sticker-bamboo', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 14. Paper Airplane with Dashed Flight Arc (Youth / Future / Graduation)
 */
export function buildPlaneStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M10 48 Q22 52 32 38" fill="none" stroke="${c.ribbon}" stroke-width="1.6" stroke-dasharray="3 2" stroke-linecap="round" />`,
    `<polygon points="54,12 14,28 28,34 34,48 40,36" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.5" stroke-linejoin="round" />`,
    `<polygon points="54,12 28,34 34,48 38,35" fill="${c.secondary}" fill-opacity="0.45" stroke="${c.primary}" stroke-width="1.3" stroke-linejoin="round" />`,
  ].join('');
  return wrapStickerSvg('sticker-plane', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * 15. Festive Ribbon Bow & Star Rosette (Ceremony / Welcome / Celebration)
 */
export function buildRibbonStickerSvg(preset: XiumiPresetKey, size = 40): string {
  const c = getXiumiStickerPalette(preset);
  const body = [
    `<path d="M26 32 L18 50 L25 46 L29 52 L32 34" fill="${c.berry}" fill-opacity="0.65" stroke="${c.primary}" stroke-width="1.3" stroke-linejoin="round" />`,
    `<path d="M38 32 L46 50 L39 46 L35 52 L32 34" fill="${c.berry}" fill-opacity="0.65" stroke="${c.primary}" stroke-width="1.3" stroke-linejoin="round" />`,
    `<path d="M32 26 C18 12 10 24 20 33 C25 36 29 31 32 28 Z" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.4" stroke-linejoin="round" />`,
    `<path d="M32 26 C46 12 54 24 44 33 C39 36 35 31 32 28 Z" fill="${c.ribbon}" stroke="${c.primary}" stroke-width="1.4" stroke-linejoin="round" />`,
    `<circle cx="32" cy="27" r="4.5" fill="${c.tint}" stroke="${c.primary}" stroke-width="1.4" />`,
  ].join('');
  return wrapStickerSvg('sticker-ribbon', '0 0 64 60', size, Math.round(size * 0.94), body);
}

/**
 * Large Poetic Double Quotes
 */
export function buildQuoteMarkSvg(kind: 'open' | 'close', preset: XiumiPresetKey, size = 26): string {
  const c = getXiumiStickerPalette(preset);
  const paths = kind === 'open'
    ? `<path d="M13 22 C8 22 5 18.5 5 14 C5 8.5 9.5 4.5 15.5 3.5 L16.5 6 C12.5 7 10.2 9.2 10 12.2 C10.8 11.8 11.8 11.6 13 11.6 C16 11.6 18.2 13.8 18.2 16.8 C18.2 19.8 15.8 22 13 22 Z M28 22 C23 22 20 18.5 20 14 C20 8.5 24.5 4.5 30.5 3.5 L31.5 6 C27.5 7 25.2 9.2 25 12.2 C25.8 11.8 26.8 11.6 28 11.6 C31 11.6 33.2 13.8 33.2 16.8 C33.2 19.8 30.8 22 28 22 Z" fill="${c.secondary}" fill-opacity="0.42" stroke="${c.primary}" stroke-width="1" stroke-opacity="0.45" />`
    : `<path d="M10 4 C15 4 18 7.5 18 12 C18 17.5 13.5 21.5 7.5 22.5 L6.5 20 C10.5 19 12.8 16.8 13 13.8 C12.2 14.2 11.2 14.4 10 14.4 C7 14.4 4.8 12.2 4.8 9.2 C4.8 6.2 7.2 4 10 4 Z M25 4 C30 4 33 7.5 33 12 C33 17.5 28.5 21.5 22.5 22.5 L21.5 20 C25.5 19 27.8 16.8 28 13.8 C27.2 14.2 26.2 14.4 25 14.4 C22 14.4 19.8 12.2 19.8 9.2 C19.8 6.2 22.2 4 25 4 Z" fill="${c.secondary}" fill-opacity="0.42" stroke="${c.primary}" stroke-width="1" stroke-opacity="0.45" />`;
  return wrapStickerSvg(`quote-${kind}`, '0 0 38 26', size, Math.round(size * 0.68), paths);
}

const DIGIT_PATH_BUILDERS: Record<string, (dx: number) => string> = {
  '0': dx => `M ${dx + 5} 3 A 4 4 0 0 1 ${dx + 9} 7 V 15 A 4 4 0 0 1 ${dx + 1} 15 V 7 A 4 4 0 0 1 ${dx + 5} 3 Z`,
  '1': dx => `M ${dx + 2.5} 6 L ${dx + 5.5} 3 V 19 M ${dx + 2.5} 19 H ${dx + 8.5}`,
  '2': dx => `M ${dx + 1} 7 A 4 4 0 0 1 ${dx + 9} 7 C ${dx + 9} 11 ${dx + 1} 14 ${dx + 1} 19 H ${dx + 9}`,
  '3': dx => `M ${dx + 1} 5 A 4 3.5 0 0 1 ${dx + 9} 7 C ${dx + 9} 9.5 ${dx + 6.5} 11 ${dx + 4} 11 C ${dx + 7} 11 ${dx + 9} 12.5 ${dx + 9} 15.5 A 4 3.5 0 0 1 ${dx + 1} 17`,
  '4': dx => `M ${dx + 7} 19 V 3 L ${dx + 1} 14 H ${dx + 9}`,
  '5': dx => `M ${dx + 9} 3 H ${dx + 2} V 10 C ${dx + 4} 9 ${dx + 9} 9.5 ${dx + 9} 14.5 A 4 4 0 0 1 ${dx + 1} 16`,
  '6': dx => `M ${dx + 8} 5 A 4 4 0 0 0 ${dx + 1} 8 V 15 A 4 4 0 0 0 ${dx + 9} 15 A 4 3.5 0 0 0 ${dx + 1} 13`,
  '7': dx => `M ${dx + 1} 3 H ${dx + 9} L ${dx + 4} 19`,
  '8': dx => `M ${dx + 5} 3 A 3.5 3.5 0 1 1 ${dx + 5} 10.5 A 4 4 0 1 1 ${dx + 5} 19 A 4 4 0 1 1 ${dx + 5} 10.5 A 3.5 3.5 0 1 1 ${dx + 5} 3 Z`,
  '9': dx => `M ${dx + 1} 17 A 4 4 0 0 0 ${dx + 9} 14 V 7 A 4 4 0 0 0 ${dx + 1} 7 A 4 3.5 0 0 0 ${dx + 9} 9`,
};

function digitVectorPath(digit: string, dx: number): string {
  return DIGIT_PATH_BUILDERS[digit]?.(dx) ?? '';
}

/**
 * Vector PART.01 / PART.02 Watermark SVG
 */
export function buildPartWatermarkSvg(index: number, preset: XiumiPresetKey, height = 22): string {
  const c = getXiumiStickerPalette(preset);
  const clamped = Math.max(1, Math.min(99, Math.floor(index) || 1));
  const padded = String(clamped).padStart(2, '0');
  const d1 = digitVectorPath(padded[0], 64);
  const d2 = digitVectorPath(padded[1], 78);
  const partPath = [
    'M2 19 V3 H7 A4 4 0 0 1 7 11 H2',
    'M14 19 L19 3 L24 19 M15.8 14 H22.2',
    'M29 19 V3 H34 A4 4 0 0 1 34 11 H29 M33 11 L38 19',
    'M43 3 H53 M48 3 V19',
    d1,
    d2,
  ].join(' ');
  const width = Math.round((height / 22) * 94);
  const inner = [
    `<path d="${partPath}" fill="none" stroke="${c.secondary}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.42" />`,
    `<circle cx="58" cy="18" r="1.7" fill="${c.ribbon}" fill-opacity="0.85" />`,
  ].join('');
  return wrapStickerSvg('part-watermark', '0 0 94 22', width, height, inner);
}

const STICKER_BUILDERS: Record<XiumiStickerId, (preset: XiumiPresetKey, size?: number) => string> = {
  book: buildBookStickerSvg,
  pen: buildPenStickerSvg,
  laurel: buildLaurelStickerSvg,
  envelope: buildEnvelopeStickerSvg,
  lamp: buildLampStickerSvg,
  ginkgo: buildGinkgoStickerSvg,
  magnolia: buildMagnoliaStickerSvg,
  bamboo: buildBambooStickerSvg,
  teacup: buildTeacupStickerSvg,
  bauble: buildHangingOrnamentSvg,
  mitten: buildSidePairStickerSvg,
  branch: buildTapedBranchStickerSvg,
  plane: buildPlaneStickerSvg,
  ribbon: buildRibbonStickerSvg,
  sparkle: buildSparkleFlakeSvg,
};

const STICKER_ALIAS_RULES: Array<[RegExp, XiumiStickerId]> = [
  [/^(?:book|books|read|reading)$|书|书卷|书本|读书|典籍/i, 'book'],
  [/^(?:pen|nib|write|writing|ink)$|钢笔|笔尖|纸笔|书写/i, 'pen'],
  [/^(?:laurel|medal|award|badge|crest|wreath)$|月桂|桂冠|徽章|奖章|荣誉/i, 'laurel'],
  [/^(?:envelope|letter|mail|seal)$|信封|书信|来信|火漆/i, 'envelope'],
  [/^(?:lamp|light|lantern|desk)$|台灯|暖灯|灯光|微光/i, 'lamp'],
  [/^(?:ginkgo|leaf|leaves|autumn|fall)$|银杏|落叶|秋叶|金秋/i, 'ginkgo'],
  [/^(?:magnolia|flower|blossom|bloom|spring)$|玉兰|花朵|春花|繁花/i, 'magnolia'],
  [/^(?:bamboo|reed|zen|green)$|竹|翠竹|竹叶|清风/i, 'bamboo'],
  [/^(?:teacup|tea|coffee|cup|drink|mug)$|茶杯|热茶|茶|咖啡|热饮/i, 'teacup'],
  [/^(?:bauble|ornament|ball|sphere|snowball)$|挂球|挂饰|雪花球|彩球/i, 'bauble'],
  [/^(?:mitten|mittens|glove|gloves|pair)$|手套|连指手套/i, 'mitten'],
  [/^(?:branch|berry|berries|bough|twig)$|花枝|浆果|胶带花枝|枝条/i, 'branch'],
  [/^(?:plane|airplane|flight|paperplane)$|纸飞机|飞机|启航|远航/i, 'plane'],
  [/^(?:ribbon|bow|rosette|festive)$|丝带|蝴蝶结|礼花/i, 'ribbon'],
  [/^(?:sparkle|star|flake|crystal|snow)$|星芒|星星|雪花|晶/i, 'sparkle'],
];

export function resolveStickerId(raw?: string): XiumiStickerId | undefined {
  const token = raw?.trim().toLowerCase();
  if (!token) return undefined;
  if (token in STICKER_BUILDERS) return token as XiumiStickerId;
  for (const [pattern, id] of STICKER_ALIAS_RULES) {
    if (pattern.test(token)) return id;
  }
  return undefined;
}

export function renderXiumiSticker(idOrAlias: string, preset: XiumiPresetKey, size = 38): string {
  const resolved = resolveStickerId(idOrAlias) ?? 'book';
  return STICKER_BUILDERS[resolved](preset, size);
}

const PRESET_DEFAULT_STICKERS: Record<XiumiPresetKey, XiumiStickerId[]> = {
  academic: ['book', 'laurel', 'pen', 'bamboo'],
  editorial: ['envelope', 'lamp', 'ginkgo', 'book'],
  minimal: ['magnolia', 'bamboo', 'ginkgo', 'teacup'],
  youth: ['plane', 'ribbon', 'lamp', 'pen'],
};

const TOPIC_STICKER_RULES: Array<[RegExp, XiumiStickerId[]]> = [
  [/小雪|大雪|冬至|小寒|大寒|立冬|初雪|冰雪|寒冬|取暖/, ['bauble', 'teacup', 'branch', 'mitten']],
  [/感恩|致敬|守护|宿管|食堂|保洁|微光|陪伴|温情|夜读/, ['lamp', 'teacup', 'envelope', 'ginkgo']],
  [/秋|银杏|落叶|白露|秋分|寒露|霜降|重阳|中秋/, ['ginkgo', 'envelope', 'teacup', 'book']],
  [/春|立春|雨水|惊蛰|春分|清明|谷雨|玉兰|踏青|植树/, ['magnolia', 'bamboo', 'plane', 'ribbon']],
  [/讲坛|讲座|论坛|学术|答辩|结项|团校|研讨|读书|书单/, ['book', 'laurel', 'pen', 'lamp']],
  [/招新|晚会|社团|毕业|启航|实践|影子校长|青春/, ['plane', 'laurel', 'ribbon', 'book']],
];

export function selectContextualStickers(contextText: string, preset: XiumiPresetKey): XiumiStickerId[] {
  const text = contextText.trim();
  for (const [pattern, list] of TOPIC_STICKER_RULES) {
    if (pattern.test(text)) return [...list];
  }
  return [...(PRESET_DEFAULT_STICKERS[preset] ?? PRESET_DEFAULT_STICKERS.editorial)];
}
