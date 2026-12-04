import type { ContentBlock, PublicDocument } from '@/lib/editorialTypes';
import type { ArtSlotAction, LayoutArtBundle, LayoutArtPrompts } from '@/lib/layoutArtGen';
import type { XiumiHeroMode, XiumiPresetKey, XiumiSectionMode } from '@/lib/xiumiHtml';

export type LayoutArchetypeId =
  | 'editorial_essay'
  | 'journal_academic'
  | 'solar_poetic'
  | 'modern_brief'
  | 'campus_zine';

export type LayoutRhythm = 'airy' | 'balanced' | 'compact';
export type LayoutTypography = 'serif_editorial' | 'sans_modern' | 'mixed_magazine';
export type LayoutMastheadVariant =
  | 'magazine_rule'
  | 'editorial_eyebrow'
  | 'poetic_center'
  | 'minimal_clean'
  | 'poster_frame';
export type LayoutSectionStyle =
  | 'watermark_serif'
  | 'editorial_line'
  | 'left_marker'
  | 'centered_rule'
  | 'pill_badge'
  | 'minimal_serif';
export type LayoutColophonStyle = 'magazine_box' | 'hairline_right' | 'seal_card';
export type LayoutGroupKind = 'lead_note' | 'info_box' | 'timeline' | 'card' | 'pull_quote' | 'colophon';
export type CanvasThemeMode = 'soft' | 'bold' | 'clean';
export type BodyRhythm = 'prose_indent' | 'poetic_center';
export type SectionHeaderMode = 'art_above_capsule' | 'brush_overlay' | 'capsule';

export type SectionHeaderLayout =
  | 'inline_left'
  | 'stacked_left'
  | 'stacked_center'
  | 'split_rule'
  | 'boxed_minimal'
  | 'editorial_underline';

export type SectionNumberingMode = 'none' | 'decimal' | 'roman' | 'chinese';

export interface BlueprintSectionHeader {
  layout?: SectionHeaderLayout;
  numbering?: SectionNumberingMode;
  ornamentSvg?: string;
  kickerPrefix?: string;
  customStyle?: string;
}

export interface LayoutBlockGroup {
  kind: LayoutGroupKind;
  blockIds: string[];
  label?: string;
  tone?: 'paper' | 'tinted' | 'framed';
}

export interface LayoutPaletteInput {
  primary?: string;
  accent?: string;
  paperBg?: string;
  surfaceBg?: string;
}

export interface ResolvedLayoutPalette {
  primary: string;
  accent: string;
  paperBg: string;
  surfaceBg: string;
  cardBg: string;
  cardBorder: string;
  ruleColor: string;
  ink: string;
  mutedInk: string;
  canvasTitleColor: string;
  canvasMutedInk: string;
  capsuleBg: string;
  capsuleInk: string;
  highlightBg: string;
  presetKey: XiumiPresetKey;
}

export interface EditorialLayoutBlueprint {
  rationale?: string;
  archetype: LayoutArchetypeId;
  canvasMode?: CanvasThemeMode;
  bodyRhythm?: BodyRhythm;
  chapterCards?: boolean;
  sectionHeaderMode?: SectionHeaderMode;
  rhythm?: LayoutRhythm;
  typography?: LayoutTypography;
  palette?: LayoutPaletteInput;
  masthead?: LayoutMastheadVariant;
  mastheadCustomStyle?: string;
  eyebrow?: string;
  heroArtSvg?: string;
  sectionStyle?: LayoutSectionStyle;
  sectionHeader?: BlueprintSectionHeader;
  dividerSvg?: string;
  colophonStyle?: LayoutColophonStyle;
  colophonOrnamentSvg?: string;
  artPrompts?: LayoutArtPrompts;
  artAssets?: LayoutArtBundle;
  decor?: {
    heroMode?: XiumiHeroMode;
    sectionMode?: XiumiSectionMode;
    stickers?: string[];
    quoteDecor?: boolean;
  };
  groups?: LayoutBlockGroup[];
}

export interface ResolvedLayoutGroup {
  kind: LayoutGroupKind;
  blockIds: string[];
  startIndex: number;
  endIndex: number;
  label?: string;
  tone: 'paper' | 'tinted' | 'framed';
}

export interface ResolvedBlueprintSectionHeader {
  layout: SectionHeaderLayout;
  numbering: SectionNumberingMode;
  ornamentSvg?: string;
  kickerPrefix?: string;
  customStyle?: string;
}

export interface ResolvedLayoutBlueprint {
  rationale?: string;
  archetype: LayoutArchetypeId;
  canvasMode: CanvasThemeMode;
  bodyRhythm: BodyRhythm;
  chapterCards: boolean;
  sectionHeaderMode: SectionHeaderMode;
  rhythm: LayoutRhythm;
  typography: LayoutTypography;
  palette: ResolvedLayoutPalette;
  masthead: LayoutMastheadVariant;
  mastheadCustomStyle?: string;
  eyebrow?: string;
  heroArtSvg?: string;
  sectionStyle: LayoutSectionStyle;
  sectionHeader: ResolvedBlueprintSectionHeader;
  dividerSvg?: string;
  colophonStyle: LayoutColophonStyle;
  colophonOrnamentSvg?: string;
  artPrompts?: LayoutArtPrompts;
  artAssets?: LayoutArtBundle;
  decor: {
    heroMode: XiumiHeroMode;
    sectionMode: XiumiSectionMode;
    stickers?: string[];
    quoteDecor: boolean;
  };
  groups: ResolvedLayoutGroup[];
}

export interface LayoutAestheticAudit {
  score: number;
  contrastRatio: number;
  contrastOk: boolean;
  hierarchyOk: boolean;
  restraintOk: boolean;
  hasColophon: boolean;
  notes: string[];
}

interface ArchetypePreset {
  id: LayoutArchetypeId;
  label: string;
  paperBg: string;
  surfaceBg: string;
  primary: string;
  accent: string;
  coolInk: boolean;
  canvasMode: CanvasThemeMode;
  bodyRhythm: BodyRhythm;
  chapterCards: boolean;
  sectionHeaderMode: SectionHeaderMode;
  rhythm: LayoutRhythm;
  typography: LayoutTypography;
  masthead: LayoutMastheadVariant;
  sectionStyle: LayoutSectionStyle;
  sectionHeader: {
    layout: SectionHeaderLayout;
    numbering: SectionNumberingMode;
  };
  colophonStyle: LayoutColophonStyle;
  decor: {
    heroMode: XiumiHeroMode;
    sectionMode: XiumiSectionMode;
    quoteDecor: boolean;
  };
  presetKey: XiumiPresetKey;
}

export const LAYOUT_ARCHETYPES: Record<LayoutArchetypeId, ArchetypePreset> = {
  editorial_essay: {
    id: 'editorial_essay',
    label: '单读·温润散文风',
    paperBg: '#faf6ef',
    surfaceBg: '#fdfaf4',
    primary: '#8c1515',
    accent: '#c8923e',
    coolInk: false,
    canvasMode: 'soft',
    bodyRhythm: 'prose_indent',
    chapterCards: true,
    sectionHeaderMode: 'art_above_capsule',
    rhythm: 'airy',
    typography: 'serif_editorial',
    masthead: 'editorial_eyebrow',
    sectionStyle: 'editorial_line',
    sectionHeader: { layout: 'editorial_underline', numbering: 'none' },
    colophonStyle: 'hairline_right',
    decor: { heroMode: 'none', sectionMode: 'none', quoteDecor: false },
    presetKey: 'editorial',
  },
  journal_academic: {
    id: 'journal_academic',
    label: '三联·学院刊物风',
    paperBg: '#f3f6fa',
    surfaceBg: '#f8fafc',
    primary: '#173b6c',
    accent: '#9f7a3d',
    coolInk: true,
    canvasMode: 'soft',
    bodyRhythm: 'prose_indent',
    chapterCards: true,
    sectionHeaderMode: 'art_above_capsule',
    rhythm: 'balanced',
    typography: 'mixed_magazine',
    masthead: 'magazine_rule',
    sectionStyle: 'watermark_serif',
    sectionHeader: { layout: 'stacked_left', numbering: 'decimal' },
    colophonStyle: 'magazine_box',
    decor: { heroMode: 'none', sectionMode: 'none', quoteDecor: false },
    presetKey: 'academic',
  },
  solar_poetic: {
    id: 'solar_poetic',
    label: '东方节气·雅韵画报风',
    paperBg: '#f1f8f3',
    surfaceBg: '#f7fbf8',
    primary: '#235c45',
    accent: '#b88b4a',
    coolInk: true,
    canvasMode: 'soft',
    bodyRhythm: 'poetic_center',
    chapterCards: true,
    sectionHeaderMode: 'art_above_capsule',
    rhythm: 'airy',
    typography: 'serif_editorial',
    masthead: 'poetic_center',
    sectionStyle: 'centered_rule',
    sectionHeader: { layout: 'stacked_center', numbering: 'none' },
    colophonStyle: 'seal_card',
    decor: { heroMode: 'none', sectionMode: 'none', quoteDecor: false },
    presetKey: 'minimal',
  },
  modern_brief: {
    id: 'modern_brief',
    label: '现代编辑部·清爽通知风',
    paperBg: '#f5f5f0',
    surfaceBg: '#fafaf7',
    primary: '#264b6e',
    accent: '#d4882a',
    coolInk: true,
    canvasMode: 'soft',
    bodyRhythm: 'prose_indent',
    chapterCards: true,
    sectionHeaderMode: 'art_above_capsule',
    rhythm: 'compact',
    typography: 'sans_modern',
    masthead: 'minimal_clean',
    sectionStyle: 'left_marker',
    sectionHeader: { layout: 'inline_left', numbering: 'decimal' },
    colophonStyle: 'hairline_right',
    decor: { heroMode: 'none', sectionMode: 'none', quoteDecor: false },
    presetKey: 'academic',
  },
  campus_zine: {
    id: 'campus_zine',
    label: '校园志·青年特刊风',
    paperBg: '#e8f4fc',
    surfaceBg: '#f4f9fd',
    primary: '#1f6fb2',
    accent: '#e8932c',
    coolInk: false,
    canvasMode: 'soft',
    bodyRhythm: 'prose_indent',
    chapterCards: true,
    sectionHeaderMode: 'art_above_capsule',
    rhythm: 'balanced',
    typography: 'mixed_magazine',
    masthead: 'poster_frame',
    sectionStyle: 'pill_badge',
    sectionHeader: { layout: 'boxed_minimal', numbering: 'decimal' },
    colophonStyle: 'magazine_box',
    decor: { heroMode: 'none', sectionMode: 'none', quoteDecor: false },
    presetKey: 'youth',
  },
};

const VALID_ARCHETYPES = new Set<LayoutArchetypeId>(['editorial_essay', 'journal_academic', 'solar_poetic', 'modern_brief', 'campus_zine']);
const VALID_RHYTHMS = new Set<LayoutRhythm>(['airy', 'balanced', 'compact']);
const VALID_TYPOGRAPHY = new Set<LayoutTypography>(['serif_editorial', 'sans_modern', 'mixed_magazine']);
const VALID_MASTHEADS = new Set<LayoutMastheadVariant>(['magazine_rule', 'editorial_eyebrow', 'poetic_center', 'minimal_clean', 'poster_frame']);
const VALID_SECTIONS = new Set<LayoutSectionStyle>(['watermark_serif', 'editorial_line', 'left_marker', 'centered_rule', 'pill_badge', 'minimal_serif']);
const VALID_COLOPHONS = new Set<LayoutColophonStyle>(['magazine_box', 'hairline_right', 'seal_card']);
const VALID_GROUPS = new Set<LayoutGroupKind>(['lead_note', 'info_box', 'timeline', 'card', 'pull_quote', 'colophon']);
const VALID_TONES = new Set<'paper' | 'tinted' | 'framed'>(['paper', 'tinted', 'framed']);
const VALID_HERO_MODES = new Set<XiumiHeroMode>(['none', 'single', 'duo', 'trio']);
const VALID_SECTION_MODES = new Set<XiumiSectionMode>(['none', 'watermark_only', 'badge_left', 'badge_split']);
const VALID_SECTION_LAYOUTS = new Set<SectionHeaderLayout>([
  'inline_left',
  'stacked_left',
  'stacked_center',
  'split_rule',
  'boxed_minimal',
  'editorial_underline',
]);
const VALID_NUMBERING_MODES = new Set<SectionNumberingMode>(['none', 'decimal', 'roman', 'chinese']);
const VALID_CANVAS_MODES = new Set<CanvasThemeMode>(['soft', 'bold', 'clean']);
const VALID_BODY_RHYTHMS = new Set<BodyRhythm>(['prose_indent', 'poetic_center']);
const VALID_SECTION_HEADER_MODES = new Set<SectionHeaderMode>(['art_above_capsule', 'brush_overlay', 'capsule']);
const VALID_ART_ACTIONS = new Set<ArtSlotAction>(['generate', 'keep', 'remove']);

const ALLOWED_CUSTOM_SVG_TAGS = new Set([
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
]);
const ALLOWED_CUSTOM_SVG_ATTRS = new Set([
  'viewbox', 'xmlns', 'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-opacity',
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'opacity', 'transform',
  'width', 'height',
]);

export function sanitizeCustomDecorSvg(
  rawSvg: string | undefined,
  opts: { maxWidth: number; maxHeight: number; role: string; display?: 'block' | 'inline-block' },
): string | null {
  if (!rawSvg || typeof rawSvg !== 'string' || !rawSvg.includes('<svg') || typeof DOMParser === 'undefined') {
    return null;
  }
  const parsed = new DOMParser().parseFromString(rawSvg.trim(), 'text/html');
  const svgEl = parsed.querySelector('svg');
  if (!svgEl) return null;

  // Prune disallowed tags (script, style, text, tspan, image, foreignObject, defs, linearGradient, use) and raw text nodes.
  for (const child of [...svgEl.querySelectorAll('*')]) {
    const tag = child.tagName.toLowerCase();
    if (!ALLOWED_CUSTOM_SVG_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    for (const attr of [...child.attributes]) {
      const name = attr.name.toLowerCase();
      const val = attr.value;
      if (
        !ALLOWED_CUSTOM_SVG_ATTRS.has(name) ||
        /^on/i.test(name) ||
        /\b(?:url|image-set|image|cross-fade|element)\s*\(/i.test(val) ||
        /(?:javascript|vbscript)\s*:/i.test(val)
      ) {
        child.removeAttribute(attr.name);
      }
    }
  }

  const walkRemoveText = (node: Node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3 || child.nodeType === 8) {
        child.parentNode?.removeChild(child);
      } else if (child.nodeType === 1) {
        walkRemoveText(child);
      }
    }
  };
  walkRemoveText(svgEl);

  const hasGeometry = svgEl.querySelector('path, circle, ellipse, rect, line, polyline, polygon') !== null;
  if (!hasGeometry) return null;

  // Clean attributes on the <svg> root itself
  let vbW = opts.maxWidth;
  let vbH = opts.maxHeight;
  let viewBoxStr = '';
  const rawVb = svgEl.getAttribute('viewBox') ?? svgEl.getAttribute('viewbox');
  if (rawVb) {
    const parts = rawVb.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      vbW = parts[2];
      vbH = parts[3];
      viewBoxStr = `${parts[0]} ${parts[1]} ${vbW} ${vbH}`;
    }
  }
  if (!viewBoxStr) {
    const numW = parseFloat(svgEl.getAttribute('width') ?? '');
    const numH = parseFloat(svgEl.getAttribute('height') ?? '');
    if (Number.isFinite(numW) && numW > 0 && Number.isFinite(numH) && numH > 0) {
      vbW = numW;
      vbH = numH;
    }
    viewBoxStr = `0 0 ${vbW} ${vbH}`;
  }

  const scale = Math.min(opts.maxWidth / vbW, opts.maxHeight / vbH, 1);
  const outW = Math.max(12, Math.round(vbW * scale));
  const outH = Math.max(12, Math.round(vbH * scale));

  for (const attr of [...svgEl.attributes]) {
    svgEl.removeAttribute(attr.name);
  }
  const disp = opts.display ?? 'block';
  const marginCss = disp === 'inline-block' ? '0' : '0 auto';
  svgEl.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svgEl.setAttribute('viewBox', viewBoxStr);
  svgEl.setAttribute('width', String(outW));
  svgEl.setAttribute('height', String(outH));
  svgEl.setAttribute('data-xiumi-decor', 'true');
  svgEl.setAttribute('data-xiumi-role', opts.role);
  svgEl.setAttribute('aria-hidden', 'true');
  svgEl.setAttribute('contenteditable', 'false');
  svgEl.setAttribute(
    'style',
    `display: ${disp}; margin: ${marginCss}; max-width: 100%; vertical-align: middle; flex-shrink: 0; overflow: visible; pointer-events: none; user-select: none;`,
  );

  return svgEl.outerHTML;
}

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
const CHINESE_NUMERALS = ['壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖', '拾'];

export function formatSectionNumber(
  index: number,
  mode: SectionNumberingMode,
  headingText: string,
): string | null {
  if (mode === 'none' || index < 1) return null;
  const cleaned = headingText.replace(/^#{1,6}\s+/, '').trim();
  if (
    /^(?:[0-9]{1,2}|[一二三四五六七八九十壹贰叁肆伍陆柒捌玖拾]+|[IVX]+)\s*[·.、：:|\-\s]/.test(cleaned) ||
    /^第[一二三四五六七八九十0-9]+/.test(cleaned)
  ) {
    return null;
  }
  if (mode === 'decimal') return index < 10 ? `0${index}` : String(index);
  if (mode === 'roman') return ROMAN_NUMERALS[index - 1] ?? String(index);
  return CHINESE_NUMERALS[index - 1] ?? String(index);
}

export const SERIF_STACK = "'Songti SC', 'STSong', 'Noto Serif SC', 'Source Han Serif SC', 'SimSun', Georgia, serif";
export const SANS_STACK = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif";

// --- WCAG Contrast & Color Harmony Helpers ---

export function normalizeHex(input?: string): string | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim().replace(/^#/, '');
  if (/^[0-9a-f]{3}$/i.test(raw)) {
    return `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`.toLowerCase();
  }
  if (/^[0-9a-f]{6}$/i.test(raw)) {
    return `#${raw.toLowerCase()}`;
  }
  return null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex) ?? '#000000';
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return '#' + [clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}

export function rgbRelativeLuminance(r: number, g: number, b: number): number {
  const [lr, lg, lb] = [r, g, b].map(c => {
    const srgb = c / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return rgbRelativeLuminance(r, g, b);
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  return rgbToHex(r1 * (1 - w) + r2 * w, g1 * (1 - w) + g2 * w, b1 * (1 - w) + b2 * w);
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha)).toFixed(2)})`;
}

export function darkenUntilContrast(fgHex: string, bgHexA: string, bgHexB: string, minContrast = 4.5): string {
  let candidate = normalizeHex(fgHex) ?? '#1f1c1a';
  if (contrastRatio(candidate, bgHexA) >= minContrast && contrastRatio(candidate, bgHexB) >= minContrast) {
    return candidate;
  }
  const [r, g, b] = hexToRgb(candidate);
  for (let step = 1; step <= 24; step++) {
    const factor = 1 - step / 26;
    candidate = rgbToHex(r * factor, g * factor, b * factor);
    if (contrastRatio(candidate, bgHexA) >= minContrast && contrastRatio(candidate, bgHexB) >= minContrast) {
      return candidate;
    }
  }
  return '#1f1c1a';
}

function inferPresetKeyFromHex(hex: string, fallback: XiumiPresetKey): XiumiPresetKey {
  const [r, g, b] = hexToRgb(hex);
  if (b > r + 20 && b >= g) return 'academic';
  if (g > r + 10 && g >= b) return 'minimal';
  if (r > b + 40 && g > 48 && g < 160) return 'youth';
  if (r > g + 35 && r > b + 35) return 'editorial';
  return fallback;
}

export function resolveBlueprintPalette(
  archetypeId: LayoutArchetypeId,
  input?: LayoutPaletteInput,
  canvasMode: CanvasThemeMode = 'soft',
): ResolvedLayoutPalette {
  const base = LAYOUT_ARCHETYPES[archetypeId];
  const cardBg = '#ffffff';
  const rawPrimary = normalizeHex(input?.primary) ?? base.primary;
  const accent = normalizeHex(input?.accent) ?? base.accent;
  const rawPaper = normalizeHex(input?.paperBg);

  let paperBg = base.paperBg;
  if (canvasMode === 'clean') {
    paperBg = '#ffffff';
  } else if (canvasMode === 'bold') {
    paperBg = rawPaper ?? base.primary;
  } else if (rawPaper && relativeLuminance(rawPaper) >= 0.72) {
    paperBg = rawPaper;
  }

  const isDarkCanvas = relativeLuminance(paperBg) < 0.35;
  const rawSurface = normalizeHex(input?.surfaceBg);
  const derivedSurface = isDarkCanvas ? mixHex('#ffffff', rawPrimary, 0.05) : mixHex(paperBg, rawPrimary, 0.06);
  const surfaceBg = rawSurface && relativeLuminance(rawSurface) >= 0.84 ? rawSurface : (input?.surfaceBg ? derivedSurface : base.surfaceBg);

  const primary = isDarkCanvas
    ? darkenUntilContrast(rawPrimary, cardBg, surfaceBg, 4.5)
    : darkenUntilContrast(rawPrimary, paperBg, cardBg, 4.5);
  const ink = base.coolInk ? '#1c222b' : '#1f1c1a';
  const baseMuted = base.coolInk ? '#525e6d' : '#5a5651';
  const mutedInk = darkenUntilContrast(baseMuted, cardBg, surfaceBg, 4.6);

  const cardBorder = isDarkCanvas ? mixHex('#ffffff', accent, 0.35) : mixHex(paperBg, primary, 0.28);
  const canvasTitleColor = isDarkCanvas ? '#ffffff' : darkenUntilContrast(primary, paperBg, cardBg, 4.5);
  const canvasMutedInk = isDarkCanvas
    ? 'rgba(255, 255, 255, 0.88)'
    : darkenUntilContrast(baseMuted, paperBg, cardBg, 4.5);

  const capsuleBg = isDarkCanvas ? mixHex('#ffffff', accent, 0.38) : primary;
  const capsuleInk = isDarkCanvas ? darkenUntilContrast(primary, capsuleBg, cardBg, 4.5) : '#ffffff';

  const ruleColor = isDarkCanvas ? mixHex('#ffffff', primary, 0.16) : mixHex(paperBg, primary, 0.18);
  const highlightBg = hexToRgba(accent, 0.22);
  const presetKey = input?.primary ? inferPresetKeyFromHex(primary, base.presetKey) : base.presetKey;

  return {
    primary,
    accent,
    paperBg,
    surfaceBg,
    cardBg,
    cardBorder,
    ruleColor,
    ink,
    mutedInk,
    canvasTitleColor,
    canvasMutedInk,
    capsuleBg,
    capsuleInk,
    highlightBg,
    presetKey,
  };
}

// --- Blueprint Parsing, Inference, Sanitization & DOM Extraction ---

export function inferArchetypeFromContext(title: string, instruction = '', styleHint = ''): LayoutArchetypeId {
  const combined = `${title} ${instruction} ${styleHint}`.trim();
  if (/单读|散文|随笔|留白|书信|感悟|致敬/.test(combined)) return 'editorial_essay';
  if (/三联|学术|刊物|讲坛|纪实|团校|开幕|研讨|论坛|学院/.test(combined)) return 'journal_academic';
  if (/节气|大雪|小雪|冬至|立冬|小寒|大寒|立春|雨水|惊蛰|春分|清明|谷雨|立夏|小满|芒种|夏至|小暑|大暑|立秋|处暑|白露|秋分|寒露|霜降|画报|雅韵|诗意/.test(combined)) {
    return 'solar_poetic';
  }
  if (/通知|公告|公示|招募|报名|攻略|清单|安排|极简|清爽|日程/.test(combined)) return 'modern_brief';
  if (/校园志|特刊|活力|社团|青春|暖心|感恩|志愿|集市/.test(combined)) return 'campus_zine';
  if (styleHint === 'academic') return 'journal_academic';
  if (styleHint === 'minimal') return 'solar_poetic';
  if (styleHint === 'youth') return 'campus_zine';
  return 'editorial_essay';
}

export function inferDefaultBlueprint(
  document: PublicDocument,
  instruction = '',
  styleHint = '',
): EditorialLayoutBlueprint {
  const archetype = inferArchetypeFromContext(document.title, instruction, styleHint);
  const base = LAYOUT_ARCHETYPES[archetype];
  return {
    archetype,
    rhythm: base.rhythm,
    typography: base.typography,
    masthead: base.masthead,
    sectionStyle: base.sectionStyle,
    colophonStyle: base.colophonStyle,
    decor: { ...base.decor },
    groups: [],
  };
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

export function parseLayoutBlueprintJson(raw: string): EditorialLayoutBlueprint | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = stripJsonCodeFence(raw);
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  let obj: unknown;
  try {
    obj = JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = obj as Record<string, unknown>;

  const hasBlueprintSignal =
    typeof rec.archetype === 'string' ||
    typeof rec.masthead === 'string' ||
    typeof rec.sectionStyle === 'string' ||
    typeof rec.colophonStyle === 'string' ||
    typeof rec.rhythm === 'string' ||
    typeof rec.canvasMode === 'string' ||
    typeof rec.bodyRhythm === 'string' ||
    typeof rec.heroArtSvg === 'string' ||
    Boolean(rec.artPrompts && typeof rec.artPrompts === 'object') ||
    Boolean(rec.sectionHeader && typeof rec.sectionHeader === 'object') ||
    Array.isArray(rec.groups) ||
    Boolean(rec.palette && typeof rec.palette === 'object');
  if (!hasBlueprintSignal) return null;

  const archetype: LayoutArchetypeId = VALID_ARCHETYPES.has(rec.archetype as LayoutArchetypeId)
    ? (rec.archetype as LayoutArchetypeId)
    : 'editorial_essay';

  const blueprint: EditorialLayoutBlueprint = { archetype };
  if (typeof rec.rationale === 'string' && rec.rationale.trim()) blueprint.rationale = rec.rationale.trim().slice(0, 300);
  if (VALID_CANVAS_MODES.has(rec.canvasMode as CanvasThemeMode)) blueprint.canvasMode = rec.canvasMode as CanvasThemeMode;
  if (VALID_BODY_RHYTHMS.has(rec.bodyRhythm as BodyRhythm)) blueprint.bodyRhythm = rec.bodyRhythm as BodyRhythm;
  if (typeof rec.chapterCards === 'boolean') blueprint.chapterCards = rec.chapterCards;
  if (VALID_SECTION_HEADER_MODES.has(rec.sectionHeaderMode as SectionHeaderMode)) {
    blueprint.sectionHeaderMode = rec.sectionHeaderMode as SectionHeaderMode;
  }
  if (VALID_RHYTHMS.has(rec.rhythm as LayoutRhythm)) blueprint.rhythm = rec.rhythm as LayoutRhythm;
  if (VALID_TYPOGRAPHY.has(rec.typography as LayoutTypography)) blueprint.typography = rec.typography as LayoutTypography;
  if (VALID_MASTHEADS.has(rec.masthead as LayoutMastheadVariant)) blueprint.masthead = rec.masthead as LayoutMastheadVariant;
  if (typeof rec.mastheadCustomStyle === 'string' && rec.mastheadCustomStyle.trim()) {
    blueprint.mastheadCustomStyle = rec.mastheadCustomStyle.trim().slice(0, 400);
  }
  if (typeof rec.eyebrow === 'string' && rec.eyebrow.trim()) blueprint.eyebrow = rec.eyebrow.trim().slice(0, 40);
  if (typeof rec.heroArtSvg === 'string' && rec.heroArtSvg.includes('<svg')) {
    blueprint.heroArtSvg = rec.heroArtSvg.trim().slice(0, 6000);
  }
  if (VALID_SECTIONS.has(rec.sectionStyle as LayoutSectionStyle)) blueprint.sectionStyle = rec.sectionStyle as LayoutSectionStyle;
  if (rec.sectionHeader && typeof rec.sectionHeader === 'object' && !Array.isArray(rec.sectionHeader)) {
    const sh = rec.sectionHeader as Record<string, unknown>;
    blueprint.sectionHeader = {
      ...(VALID_SECTION_LAYOUTS.has(sh.layout as SectionHeaderLayout) ? { layout: sh.layout as SectionHeaderLayout } : {}),
      ...(VALID_NUMBERING_MODES.has(sh.numbering as SectionNumberingMode) ? { numbering: sh.numbering as SectionNumberingMode } : {}),
      ...(typeof sh.ornamentSvg === 'string' && sh.ornamentSvg.includes('<svg') ? { ornamentSvg: sh.ornamentSvg.trim().slice(0, 4000) } : {}),
      ...(typeof sh.kickerPrefix === 'string' && sh.kickerPrefix.trim() ? { kickerPrefix: sh.kickerPrefix.trim().slice(0, 12) } : {}),
      ...(typeof sh.customStyle === 'string' && sh.customStyle.trim() ? { customStyle: sh.customStyle.trim().slice(0, 400) } : {}),
    };
  }
  if (typeof rec.dividerSvg === 'string' && rec.dividerSvg.includes('<svg')) {
    blueprint.dividerSvg = rec.dividerSvg.trim().slice(0, 4000);
  }
  if (VALID_COLOPHONS.has(rec.colophonStyle as LayoutColophonStyle)) blueprint.colophonStyle = rec.colophonStyle as LayoutColophonStyle;
  if (typeof rec.colophonOrnamentSvg === 'string' && rec.colophonOrnamentSvg.includes('<svg')) {
    blueprint.colophonOrnamentSvg = rec.colophonOrnamentSvg.trim().slice(0, 4000);
  }

  if (rec.palette && typeof rec.palette === 'object' && !Array.isArray(rec.palette)) {
    const p = rec.palette as Record<string, unknown>;
    blueprint.palette = {
      ...(typeof p.primary === 'string' ? { primary: p.primary } : {}),
      ...(typeof p.accent === 'string' ? { accent: p.accent } : {}),
      ...(typeof p.paperBg === 'string' ? { paperBg: p.paperBg } : {}),
      ...(typeof p.surfaceBg === 'string' ? { surfaceBg: p.surfaceBg } : {}),
    };
  }

  if (rec.artPrompts && typeof rec.artPrompts === 'object' && !Array.isArray(rec.artPrompts)) {
    const ap = rec.artPrompts as Record<string, unknown>;
    const rawActions = ap.artActions && typeof ap.artActions === 'object' && !Array.isArray(ap.artActions)
      ? (ap.artActions as Record<string, unknown>)
      : undefined;
    blueprint.artPrompts = {
      ...(typeof ap.heroPrompt === 'string' && ap.heroPrompt.trim() ? { heroPrompt: ap.heroPrompt.trim().slice(0, 600) } : {}),
      ...(typeof ap.sectionPrompt === 'string' && ap.sectionPrompt.trim() ? { sectionPrompt: ap.sectionPrompt.trim().slice(0, 600) } : {}),
      ...(typeof ap.transitionPrompt === 'string' && ap.transitionPrompt.trim() ? { transitionPrompt: ap.transitionPrompt.trim().slice(0, 600) } : {}),
      ...(rawActions
        ? {
            artActions: {
              ...(VALID_ART_ACTIONS.has(rawActions.hero as ArtSlotAction) ? { hero: rawActions.hero as ArtSlotAction } : {}),
              ...(VALID_ART_ACTIONS.has(rawActions.section as ArtSlotAction) ? { section: rawActions.section as ArtSlotAction } : {}),
              ...(VALID_ART_ACTIONS.has(rawActions.transition as ArtSlotAction) ? { transition: rawActions.transition as ArtSlotAction } : {}),
            },
          }
        : {}),
    };
  }

  if (rec.decor && typeof rec.decor === 'object' && !Array.isArray(rec.decor)) {
    const d = rec.decor as Record<string, unknown>;
    blueprint.decor = {
      ...(VALID_HERO_MODES.has(d.heroMode as XiumiHeroMode) ? { heroMode: d.heroMode as XiumiHeroMode } : {}),
      ...(VALID_SECTION_MODES.has(d.sectionMode as XiumiSectionMode) ? { sectionMode: d.sectionMode as XiumiSectionMode } : {}),
      ...(Array.isArray(d.stickers) ? { stickers: d.stickers.map(String).map(s => s.trim()).filter(Boolean).slice(0, 4) } : {}),
      ...(typeof d.quoteDecor === 'boolean' ? { quoteDecor: d.quoteDecor } : {}),
    };
  }

  if (Array.isArray(rec.groups)) {
    blueprint.groups = rec.groups
      .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === 'object' && !Array.isArray(g)))
      .map(g => ({
        kind: VALID_GROUPS.has(g.kind as LayoutGroupKind) ? (g.kind as LayoutGroupKind) : 'card',
        blockIds: Array.isArray(g.blockIds) ? g.blockIds.map(String).filter(Boolean) : [],
        ...(typeof g.label === 'string' && g.label.trim() ? { label: g.label.trim().slice(0, 28) } : {}),
        ...(VALID_TONES.has(g.tone as 'paper' | 'tinted' | 'framed') ? { tone: g.tone as 'paper' | 'tinted' | 'framed' } : {}),
      }))
      .filter(g => g.blockIds.length > 0);
  }

  return blueprint;
}

export const COLOPHON_LINE_RE = /^(?:教育学部团委宣传媒体部|未来教育引领者(?:新媒体中心)?)$|^(?:文案|排版|指导教师|指导老师|图|文|图文|撰稿|文字|编辑|美编|审核|审稿|审校|责编|出品|统筹|摄影|图片|配图|来源|供稿|初审|复审|终审|指导|署名)\s*[｜|丨：:]/;

export function detectTrailingColophonRange(blocks: ContentBlock[]): { startIndex: number; endIndex: number } | null {
  if (!blocks.length) return null;
  let start = blocks.length;
  const lowerBound = Math.max(0, blocks.length - 6);
  for (let i = blocks.length - 1; i >= lowerBound; i--) {
    const b = blocks[i];
    if (b.kind !== 'paragraph') break;
    const text = b.text.trim();
    if (!text || !COLOPHON_LINE_RE.test(text)) break;
    start = i;
  }
  if (start >= blocks.length) return null;
  return { startIndex: start, endIndex: blocks.length - 1 };
}

function applyInstructionToBlueprintOverrides(
  resolved: ResolvedLayoutBlueprint,
  instruction = '',
): ResolvedLayoutBlueprint {
  const instr = instruction.trim();
  if (!instr) return resolved;
  const next: ResolvedLayoutBlueprint = {
    ...resolved,
    decor: { ...resolved.decor },
  };
  if (/宽松|空气感|大留白|散文风/.test(instr)) next.rhythm = 'airy';
  else if (/紧凑|精简排版/.test(instr)) next.rhythm = 'compact';

  if (/居中短句|短句分行|诗意排版|诗歌排版/.test(instr)) next.bodyRhythm = 'poetic_center';
  else if (/左对齐|首行缩进|新闻体|公文体/.test(instr)) next.bodyRhythm = 'prose_indent';

  if (/无卡片|不要白色卡片|去掉白色大卡片/.test(instr)) next.chapterCards = false;

  if (/无贴纸|不要贴纸|去掉贴纸|不加贴纸|无装饰|不要装饰|去掉装饰|极简纯文字|不要挂件|去掉挂件/.test(instr)) {
    next.decor.heroMode = 'none';
    next.decor.sectionMode = 'none';
    next.decor.quoteDecor = false;
  } else {
    if (/不要顶部(?:贴纸|装饰|挂件|横幅)|去掉顶部(?:贴纸|装饰|挂件|横幅)|无顶部装饰/.test(instr)) next.decor.heroMode = 'none';
    if (/小标题[^\n。；，]*(?:无编号|不要编号|纯胶囊|不要装饰)/.test(instr)) next.decor.sectionMode = 'none';
  }
  return next;
}

function sectionHeaderFromLegacyStyle(
  style: LayoutSectionStyle | undefined,
  fallback: { layout: SectionHeaderLayout; numbering: SectionNumberingMode },
): { layout: SectionHeaderLayout; numbering: SectionNumberingMode } {
  switch (style) {
    case 'watermark_serif':
      return { layout: 'stacked_left', numbering: 'decimal' };
    case 'editorial_line':
      return { layout: 'editorial_underline', numbering: 'none' };
    case 'left_marker':
      return { layout: 'inline_left', numbering: 'decimal' };
    case 'centered_rule':
      return { layout: 'stacked_center', numbering: 'none' };
    case 'pill_badge':
      return { layout: 'boxed_minimal', numbering: 'none' };
    case 'minimal_serif':
      return { layout: 'editorial_underline', numbering: 'none' };
    default:
      return fallback;
  }
}

export function resolveAndSanitizeBlueprint(
  raw: EditorialLayoutBlueprint,
  document: PublicDocument,
  instruction = '',
): ResolvedLayoutBlueprint {
  const archetypeId: LayoutArchetypeId = VALID_ARCHETYPES.has(raw.archetype) ? raw.archetype : 'editorial_essay';
  const base = LAYOUT_ARCHETYPES[archetypeId];
  const canvasMode: CanvasThemeMode = VALID_CANVAS_MODES.has(raw.canvasMode as CanvasThemeMode)
    ? (raw.canvasMode as CanvasThemeMode)
    : base.canvasMode;
  const palette = resolveBlueprintPalette(archetypeId, raw.palette, canvasMode);

  const idToIndex = new Map<string, number>();
  document.blocks.forEach((b, idx) => idToIndex.set(b.id, idx));

  const colophonRange = detectTrailingColophonRange(document.blocks);
  const colophonLimit = colophonRange ? colophonRange.startIndex : document.blocks.length;
  const chapterCards = typeof raw.chapterCards === 'boolean' ? raw.chapterCards : base.chapterCards;

  const nonHeadingCount = document.blocks.filter((b, i) => i < colophonLimit && b.kind !== 'heading').length;
  const maxBodyGrouped = Math.max(4, Math.ceil(nonHeadingCount * 0.58));

  const usedIndices = new Set<number>();
  const sanitizedGroups: ResolvedLayoutGroup[] = [];
  let bodyGroupedCount = 0;

  for (const g of raw.groups ?? []) {
    if (g.kind === 'colophon') continue;
    if (sanitizedGroups.length >= 3) break;
    const indices = [...new Set(g.blockIds.map(id => idToIndex.get(id)).filter((n): n is number => n !== undefined))]
      .sort((a, b) => a - b);
    if (!indices.length) continue;

    // Split into contiguous valid runs that do not cross headings, colophon, or already grouped blocks.
    const startIndex = indices[0];
    const endIndex = indices[indices.length - 1];
    if (endIndex >= colophonLimit) continue;
    let contiguousValid = true;
    for (let i = startIndex; i <= endIndex; i++) {
      if (!indices.includes(i) || usedIndices.has(i) || document.blocks[i]?.kind === 'heading') {
        contiguousValid = false;
        break;
      }
    }
    if (!contiguousValid) continue;

    // Skip wrapping an entire chapter in a nested `card` when `chapterCards: true` already renders a pure-white chapter card.
    const prevBlockIsHeading = startIndex > 0 && document.blocks[startIndex - 1]?.kind === 'heading';
    const endsAtChapterBoundary = endIndex + 1 >= colophonLimit || document.blocks[endIndex + 1]?.kind === 'heading';
    if (chapterCards && g.kind === 'card' && prevBlockIsHeading && endsAtChapterBoundary) {
      continue;
    }

    const runSize = endIndex - startIndex + 1;
    if (bodyGroupedCount + runSize > maxBodyGrouped && sanitizedGroups.length > 0) continue;

    for (let i = startIndex; i <= endIndex; i++) usedIndices.add(i);
    bodyGroupedCount += runSize;

    let nearestHeadingText = '';
    for (let h = startIndex - 1; h >= 0; h--) {
      if (document.blocks[h]?.kind === 'heading') {
        nearestHeadingText = document.blocks[h].text;
        break;
      }
    }
    const cleanLabel =
      g.label && !isDuplicateHeadingLabel(g.label, nearestHeadingText) ? g.label : undefined;

    sanitizedGroups.push({
      kind: VALID_GROUPS.has(g.kind) ? g.kind : 'card',
      blockIds: document.blocks.slice(startIndex, endIndex + 1).map(b => b.id),
      startIndex,
      endIndex,
      ...(cleanLabel ? { label: cleanLabel } : {}),
      tone: VALID_TONES.has(g.tone ?? 'tinted') ? (g.tone ?? 'tinted') : 'tinted',
    });
  }

  const colophonStyle: LayoutColophonStyle = VALID_COLOPHONS.has(raw.colophonStyle as LayoutColophonStyle)
    ? (raw.colophonStyle as LayoutColophonStyle)
    : base.colophonStyle;

  if (colophonRange) {
    sanitizedGroups.push({
      kind: 'colophon',
      blockIds: document.blocks.slice(colophonRange.startIndex, colophonRange.endIndex + 1).map(b => b.id),
      startIndex: colophonRange.startIndex,
      endIndex: colophonRange.endIndex,
      tone: 'tinted',
    });
  }

  sanitizedGroups.sort((a, b) => a.startIndex - b.startIndex);

  const sectionStyle = VALID_SECTIONS.has(raw.sectionStyle as LayoutSectionStyle)
    ? (raw.sectionStyle as LayoutSectionStyle)
    : base.sectionStyle;
  const fallbackSectionHeader = raw.sectionStyle
    ? sectionHeaderFromLegacyStyle(sectionStyle, base.sectionHeader)
    : base.sectionHeader;

  const sectionLayout: SectionHeaderLayout = VALID_SECTION_LAYOUTS.has(raw.sectionHeader?.layout as SectionHeaderLayout)
    ? (raw.sectionHeader!.layout as SectionHeaderLayout)
    : fallbackSectionHeader.layout;
  const sectionNumbering: SectionNumberingMode = VALID_NUMBERING_MODES.has(raw.sectionHeader?.numbering as SectionNumberingMode)
    ? (raw.sectionHeader!.numbering as SectionNumberingMode)
    : fallbackSectionHeader.numbering;

  const sanitizedHeroSvg = sanitizeCustomDecorSvg(raw.heroArtSvg, {
    maxWidth: 340,
    maxHeight: 76,
    role: 'blueprint-hero-svg',
    display: 'block',
  });
  const sanitizedSectionSvg = sanitizeCustomDecorSvg(raw.sectionHeader?.ornamentSvg, {
    maxWidth: 140,
    maxHeight: 32,
    role: 'blueprint-h2-ornament',
    display: sectionLayout === 'inline_left' || sectionLayout === 'boxed_minimal' ? 'inline-block' : 'block',
  });
  const sanitizedDividerSvg = sanitizeCustomDecorSvg(raw.dividerSvg, {
    maxWidth: 220,
    maxHeight: 28,
    role: 'blueprint-divider-svg',
    display: 'block',
  });
  const sanitizedColophonSvg = sanitizeCustomDecorSvg(raw.colophonOrnamentSvg, {
    maxWidth: 120,
    maxHeight: 28,
    role: 'blueprint-colophon-svg',
    display: 'block',
  });

  const initial: ResolvedLayoutBlueprint = {
    ...(raw.rationale ? { rationale: raw.rationale } : {}),
    archetype: archetypeId,
    canvasMode,
    bodyRhythm: VALID_BODY_RHYTHMS.has(raw.bodyRhythm as BodyRhythm) ? (raw.bodyRhythm as BodyRhythm) : base.bodyRhythm,
    chapterCards: typeof raw.chapterCards === 'boolean' ? raw.chapterCards : base.chapterCards,
    sectionHeaderMode: VALID_SECTION_HEADER_MODES.has(raw.sectionHeaderMode as SectionHeaderMode)
      ? (raw.sectionHeaderMode as SectionHeaderMode)
      : base.sectionHeaderMode,
    rhythm: VALID_RHYTHMS.has(raw.rhythm as LayoutRhythm) ? (raw.rhythm as LayoutRhythm) : base.rhythm,
    typography: VALID_TYPOGRAPHY.has(raw.typography as LayoutTypography) ? (raw.typography as LayoutTypography) : base.typography,
    palette,
    masthead: VALID_MASTHEADS.has(raw.masthead as LayoutMastheadVariant) ? (raw.masthead as LayoutMastheadVariant) : base.masthead,
    ...(raw.mastheadCustomStyle ? { mastheadCustomStyle: raw.mastheadCustomStyle } : {}),
    ...(raw.eyebrow ? { eyebrow: raw.eyebrow } : {}),
    ...(sanitizedHeroSvg ? { heroArtSvg: sanitizedHeroSvg } : {}),
    sectionStyle,
    sectionHeader: {
      layout: sectionLayout,
      numbering: sectionNumbering,
      ...(sanitizedSectionSvg ? { ornamentSvg: sanitizedSectionSvg } : {}),
      ...(raw.sectionHeader?.kickerPrefix ? { kickerPrefix: raw.sectionHeader.kickerPrefix } : {}),
      ...(raw.sectionHeader?.customStyle ? { customStyle: raw.sectionHeader.customStyle } : {}),
    },
    ...(sanitizedDividerSvg ? { dividerSvg: sanitizedDividerSvg } : {}),
    colophonStyle,
    ...(sanitizedColophonSvg ? { colophonOrnamentSvg: sanitizedColophonSvg } : {}),
    ...(raw.artPrompts ? { artPrompts: raw.artPrompts } : {}),
    ...(raw.artAssets ? { artAssets: raw.artAssets } : {}),
    decor: {
      heroMode: VALID_HERO_MODES.has(raw.decor?.heroMode as XiumiHeroMode) ? (raw.decor!.heroMode as XiumiHeroMode) : base.decor.heroMode,
      sectionMode: VALID_SECTION_MODES.has(raw.decor?.sectionMode as XiumiSectionMode) ? (raw.decor!.sectionMode as XiumiSectionMode) : base.decor.sectionMode,
      ...(raw.decor?.stickers?.length ? { stickers: raw.decor.stickers } : {}),
      quoteDecor: typeof raw.decor?.quoteDecor === 'boolean' ? raw.decor.quoteDecor : base.decor.quoteDecor,
    },
    groups: sanitizedGroups,
  };

  return applyInstructionToBlueprintOverrides(initial, instruction);
}

export function extractBlueprintFromDom(
  articleEl: Element | undefined,
  document: PublicDocument,
): EditorialLayoutBlueprint | null {
  if (!articleEl) return null;
  const rawArchetype = articleEl.getAttribute('data-archetype') as LayoutArchetypeId | null;
  if (!rawArchetype || !VALID_ARCHETYPES.has(rawArchetype)) return null;

  const bp: EditorialLayoutBlueprint = { archetype: rawArchetype };
  const canvasMode = articleEl.getAttribute('data-canvas-mode') as CanvasThemeMode | null;
  if (canvasMode && VALID_CANVAS_MODES.has(canvasMode)) bp.canvasMode = canvasMode;

  const bodyRhythm = articleEl.getAttribute('data-body-rhythm') as BodyRhythm | null;
  if (bodyRhythm && VALID_BODY_RHYTHMS.has(bodyRhythm)) bp.bodyRhythm = bodyRhythm;

  const chapterCardsAttr = articleEl.getAttribute('data-chapter-cards');
  if (chapterCardsAttr === 'true') bp.chapterCards = true;
  else if (chapterCardsAttr === 'false') bp.chapterCards = false;

  const sectionHeaderMode = articleEl.getAttribute('data-section-header-mode') as SectionHeaderMode | null;
  if (sectionHeaderMode && VALID_SECTION_HEADER_MODES.has(sectionHeaderMode)) bp.sectionHeaderMode = sectionHeaderMode;

  const heroImgEl = articleEl.querySelector<HTMLImageElement>('img[data-xiumi-role="blueprint-hero-img"]');
  const sectionImgEl = articleEl.querySelector<HTMLImageElement>('img[data-xiumi-role="blueprint-section-img"]');
  const transitionImgEl = articleEl.querySelector<HTMLImageElement>('img[data-xiumi-role="blueprint-transition-img"]');
  if (heroImgEl?.getAttribute('src') || sectionImgEl?.getAttribute('src') || transitionImgEl?.getAttribute('src')) {
    bp.artAssets = {
      ...(heroImgEl?.getAttribute('src') ? { hero: { src: heroImgEl.getAttribute('src')! } } : {}),
      ...(sectionImgEl?.getAttribute('src') ? { section: { src: sectionImgEl.getAttribute('src')! } } : {}),
      ...(transitionImgEl?.getAttribute('src') ? { transition: { src: transitionImgEl.getAttribute('src')! } } : {}),
    };
  }

  const rhythm = articleEl.getAttribute('data-rhythm') as LayoutRhythm | null;
  if (rhythm && VALID_RHYTHMS.has(rhythm)) bp.rhythm = rhythm;

  const masthead = articleEl.getAttribute('data-masthead') as LayoutMastheadVariant | null;
  if (masthead && VALID_MASTHEADS.has(masthead)) bp.masthead = masthead;

  const eyebrow = articleEl.getAttribute('data-eyebrow')?.trim();
  if (eyebrow) bp.eyebrow = eyebrow;

  const sectionStyle = articleEl.getAttribute('data-section-style') as LayoutSectionStyle | null;
  if (sectionStyle && VALID_SECTIONS.has(sectionStyle)) bp.sectionStyle = sectionStyle;

  const sectionLayout = articleEl.getAttribute('data-section-layout') as SectionHeaderLayout | null;
  const sectionNumbering = articleEl.getAttribute('data-section-numbering') as SectionNumberingMode | null;
  const h2Ornament = articleEl.querySelector('svg[data-xiumi-role="blueprint-h2-ornament"]')?.outerHTML;
  if (sectionLayout || sectionNumbering || h2Ornament) {
    bp.sectionHeader = {
      ...(sectionLayout && VALID_SECTION_LAYOUTS.has(sectionLayout) ? { layout: sectionLayout } : {}),
      ...(sectionNumbering && VALID_NUMBERING_MODES.has(sectionNumbering) ? { numbering: sectionNumbering } : {}),
      ...(h2Ornament ? { ornamentSvg: h2Ornament } : {}),
    };
  }

  const heroArtSvg = articleEl.querySelector('svg[data-xiumi-role="blueprint-hero-svg"]')?.outerHTML;
  if (heroArtSvg) bp.heroArtSvg = heroArtSvg;
  const dividerSvg = articleEl.querySelector('svg[data-xiumi-role="blueprint-divider-svg"]')?.outerHTML;
  if (dividerSvg) bp.dividerSvg = dividerSvg;
  const colophonOrnamentSvg = articleEl.querySelector('svg[data-xiumi-role="blueprint-colophon-svg"]')?.outerHTML;
  if (colophonOrnamentSvg) bp.colophonOrnamentSvg = colophonOrnamentSvg;

  const colophonStyle = articleEl.getAttribute('data-colophon-style') as LayoutColophonStyle | null;
  if (colophonStyle && VALID_COLOPHONS.has(colophonStyle)) bp.colophonStyle = colophonStyle;

  const paletteAttr = articleEl.getAttribute('data-palette');
  if (paletteAttr) {
    const [primary, accent, paperBg, surfaceBg] = paletteAttr.split(',').map(s => s.trim());
    bp.palette = {
      ...(primary ? { primary } : {}),
      ...(accent ? { accent } : {}),
      ...(paperBg ? { paperBg } : {}),
      ...(surfaceBg ? { surfaceBg } : {}),
    };
  }

  const heroMode = articleEl.getAttribute('data-hero-mode') as XiumiHeroMode | null;
  const sectionMode = articleEl.getAttribute('data-section-mode') as XiumiSectionMode | null;
  const stickers = (articleEl.getAttribute('data-stickers') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const quoteDecorAttr = articleEl.getAttribute('data-quote-decor');
  bp.decor = {
    ...(heroMode && VALID_HERO_MODES.has(heroMode) ? { heroMode } : {}),
    ...(sectionMode && VALID_SECTION_MODES.has(sectionMode) ? { sectionMode } : {}),
    ...(stickers.length ? { stickers } : {}),
    ...(quoteDecorAttr === 'false' ? { quoteDecor: false } : quoteDecorAttr === 'true' ? { quoteDecor: true } : {}),
  };

  const validIds = new Set(document.blocks.map(b => b.id));
  const groups: LayoutBlockGroup[] = [];
  for (const sec of articleEl.querySelectorAll('section[data-xiumi-group]')) {
    const kind = sec.getAttribute('data-xiumi-group') as LayoutGroupKind | null;
    if (!kind || !VALID_GROUPS.has(kind) || kind === 'colophon') continue;
    const blockIds = [...sec.querySelectorAll('[data-editorial-block]')]
      .map(el => el.getAttribute('data-editorial-block') ?? '')
      .filter(id => validIds.has(id));
    if (!blockIds.length) continue;
    const label = sec.getAttribute('data-group-label') ?? undefined;
    const tone = sec.getAttribute('data-group-tone') as 'paper' | 'tinted' | 'framed' | null;
    groups.push({
      kind,
      blockIds,
      ...(label ? { label } : {}),
      ...(tone && VALID_TONES.has(tone) ? { tone } : {}),
    });
  }
  bp.groups = groups;
  return bp;
}

// --- Aesthetic Quality Audit & Strict Typography Engine ---

export const FORBIDDEN_CENTER_END_PUNCT_RE = /[，。、,.;；:：]+(?=[”’"'\)\）\]」』》\s]*$)/;
const LABEL_PREFIX_RE = /^(?:第[一二三四五六七八九十0-9]+[步站项篇章]?|[\d一二三四五六七八九十]+[、.．]|[^，。；！？]{1,8}[：:])/;
export const DIVIDER_LINE_RE = /^(?:[-*_]\s*){3,}$/;

export function stripMarkdownForMeasure(text: string): string {
  return text
    .replace(/^#{1,6}\s+|^>\s+|^(?:[-*]|\d+\.)\s+/, '')
    .replace(/\*\*([^*\n]+?)\*\*|\*([^*\n]+?)\*|`([^`\n]+?)`/g, '$1$2$3')
    .trim();
}

export function estimateLineVisualUnits(text: string): number {
  const clean = stripMarkdownForMeasure(text);
  let units = 0;
  for (const ch of clean) {
    if (ch === '\n' || ch === '\r') continue;
    if (/[\u0020-\u007e]/.test(ch)) units += 0.55;
    else units += 1;
  }
  return units;
}

export function fitsSingleCenteredLine(
  text: string,
  opts?: { fontSizePx?: number; letterSpacingPx?: number; containerWidthPx?: number },
): boolean {
  const clean = stripMarkdownForMeasure(text);
  if (!clean || /[\r\n]/.test(clean)) return false;
  const fontSize = opts?.fontSizePx ?? 15.5;
  const letterSpacing = opts?.letterSpacingPx ?? 0.75;
  const containerWidth = opts?.containerWidthPx ?? 285;
  const maxUnits = Math.max(8, Math.floor(containerWidth / Math.max(10, fontSize + letterSpacing)));
  return estimateLineVisualUnits(clean) <= maxUnits;
}

export function hasForbiddenCenteredEndPunctuation(text: string): boolean {
  const clean = stripMarkdownForMeasure(text);
  if (!clean) return false;
  return FORBIDDEN_CENTER_END_PUNCT_RE.test(clean);
}

export function canCenterSingleLine(
  text: string,
  opts?: { fontSizePx?: number; letterSpacingPx?: number; containerWidthPx?: number },
): boolean {
  return fitsSingleCenteredLine(text, opts) && !hasForbiddenCenteredEndPunctuation(text);
}

export function stripTrailingCenterPunctuation(text: string): string {
  const trimmed = text.trim();
  if (!trimmed) return text;
  const match = /^([\s\S]*?)([，。、,.;；:：]+)((?:\*{1,2}|`|[”’"'\)\）\]」』》\s])*)$/.exec(trimmed);
  if (!match) return text;
  const next = `${match[1]}${match[3]}`.trimEnd();
  return next || text;
}

export function isLabelPrefixedLine(text: string): boolean {
  return LABEL_PREFIX_RE.test(text.trim());
}

function normalizeTitleCompare(text: string): string {
  return stripMarkdownForMeasure(text)
    .replace(/^(?:第[一二三四五六七八九十0-9]+[章节篇]?|[0-9]{1,2}|[一二三四五六七八九十壹贰叁肆伍陆柒捌玖拾]+|[IVX]+)\s*[·.、：:|\-\s]*/, '')
    .replace(/[\s，。、,.;；:：！!？?·|｜\-—_()（）【】「」『』]/g, '');
}

function isDuplicateHeadingLabel(label: string, headingText: string): boolean {
  const normLabel = normalizeTitleCompare(label);
  const normHeading = normalizeTitleCompare(headingText);
  if (!normLabel || !normHeading) return false;
  return (
    normLabel === normHeading ||
    (normLabel.length >= 4 && normHeading.length >= 4 && (normHeading.includes(normLabel) || normLabel.includes(normHeading)))
  );
}

function findDuplicateGroupLabelElement(sec: Element, headingText: string): { el: HTMLElement; text: string } | null {
  if (!headingText || sec.getAttribute('data-xiumi-group') === 'colophon') return null;
  for (const child of sec.children) {
    if (child.tagName !== 'P' || !child.hasAttribute('data-xiumi-decor')) continue;
    const text = (child.textContent ?? '').trim();
    if (!text || text === '“' || text === '· 编 辑 部 落 款 ·') continue;
    if (isDuplicateHeadingLabel(text, headingText)) {
      return { el: child as HTMLElement, text };
    }
  }
  return null;
}

export interface LayoutSelfCheckIssue {
  rule:
    | 'adjacent_decor_images'
    | 'duplicate_group_label'
    | 'paragraph_not_justified'
    | 'paragraph_missing_indent'
    | 'centered_line_wrap'
    | 'centered_trailing_punct'
    | 'low_contrast'
    | 'excess_groups'
    | 'missing_colophon';
  severity: 'error' | 'warning';
  message: string;
  blockId?: string;
}

export interface LayoutDomSelfCheckResult {
  passed: boolean;
  score: number;
  issues: LayoutSelfCheckIssue[];
}

function isDecorVisualNode(el: Element): boolean {
  if (el.hasAttribute('data-xiumi-decor')) {
    return Boolean(el.querySelector('img, svg') || el.tagName === 'IMG' || el.tagName === 'SVG');
  }
  if (el.tagName === 'P' && el.hasAttribute('data-editorial-block')) {
    return DIVIDER_LINE_RE.test((el.textContent ?? '').trim());
  }
  return false;
}

function isBlueprintBylineElement(el: Element): boolean {
  if (el.closest('section[data-xiumi-group="colophon"]')) return true;
  const txt = (el.textContent ?? '').trim();
  return COLOPHON_LINE_RE.test(txt);
}

function parsePxNumber(val: string, fallback: number): number {
  const n = parseFloat(val);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function auditLayoutAesthetics(
  resolved: ResolvedLayoutBlueprint,
  document: PublicDocument,
): LayoutAestheticAudit {
  const ratio = contrastRatio(resolved.palette.primary, resolved.palette.paperBg);
  const surfaceRatio = contrastRatio(resolved.palette.primary, resolved.palette.surfaceBg);
  const minRatio = Math.min(ratio, surfaceRatio);
  const contrastOk = minRatio >= 4.5;

  const h1Px = resolved.rhythm === 'compact' ? 22 : resolved.rhythm === 'airy' ? 24 : 23;
  const bodyPx = resolved.rhythm === 'airy' ? 15.5 : 15;
  const hierarchyOk = h1Px / bodyPx >= 1.35;

  const nonColophon = resolved.groups.filter(g => g.kind !== 'colophon');
  const restraintOk = nonColophon.length <= 3;

  const needsColophon = detectTrailingColophonRange(document.blocks) !== null;
  const hasColophon = !needsColophon || resolved.groups.some(g => g.kind === 'colophon');

  const notes: string[] = [];
  if (!contrastOk) notes.push(`主色对比度偏低 (${minRatio.toFixed(2)}:1)`);
  if (!restraintOk) notes.push('正文分组过多，建议保持克制');
  if (!hasColophon) notes.push('文末署名可套用杂志尾签盒');

  let score = 100;
  if (!contrastOk) score -= 25;
  if (!hierarchyOk) score -= 15;
  if (!restraintOk) score -= 20;
  if (!hasColophon) score -= 10;

  return {
    score: Math.max(0, score),
    contrastRatio: Number(minRatio.toFixed(2)),
    contrastOk,
    hierarchyOk,
    restraintOk,
    hasColophon,
    notes,
  };
}

export function auditRenderedLayoutDom(
  html: string,
  document: PublicDocument,
  resolved?: ResolvedLayoutBlueprint,
): LayoutDomSelfCheckResult {
  const issues: LayoutSelfCheckIssue[] = [];
  let score = 100;

  if (resolved) {
    const aesthetic = auditLayoutAesthetics(resolved, document);
    if (!aesthetic.contrastOk) {
      issues.push({ rule: 'low_contrast', severity: 'warning', message: `主色对比度偏低 (${aesthetic.contrastRatio}:1)` });
      score -= 15;
    }
    if (!aesthetic.restraintOk) {
      issues.push({ rule: 'excess_groups', severity: 'warning', message: '正文分组过多，建议保持克制' });
      score -= 10;
    }
    if (!aesthetic.hasColophon) {
      issues.push({ rule: 'missing_colophon', severity: 'warning', message: '文末标准落款未识别完整' });
      score -= 10;
    }
  }

  if (typeof DOMParser === 'undefined') {
    return {
      passed: !issues.some(i => i.severity === 'error'),
      score: Math.max(0, score),
      issues,
    };
  }

  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const article = parsed.querySelector('article');
  if (!article) {
    return { passed: false, score: 0, issues };
  }

  const containers: Element[] = [
    article,
    ...article.querySelectorAll('section[data-xiumi-chapter-card], section[data-xiumi-group]'),
  ];
  for (const container of containers) {
    const children = [...container.children];
    for (let i = 1; i < children.length; i++) {
      if (isDecorVisualNode(children[i - 1]) && isDecorVisualNode(children[i])) {
        issues.push({
          rule: 'adjacent_decor_images',
          severity: 'error',
          message: '检测到相邻两张装饰/分割线图片紧贴堆叠，中间缺少文字阻隔',
        });
        score -= 25;
      }
    }
  }

  let lastH2Text = '';
  for (const el of article.querySelectorAll('h2, section[data-xiumi-group]')) {
    if (el.tagName === 'H2') {
      lastH2Text = (el.textContent ?? '').trim();
      continue;
    }
    const dup = findDuplicateGroupLabelElement(el, lastH2Text);
    if (dup) {
      issues.push({
        rule: 'duplicate_group_label',
        severity: 'error',
        message: `卡片小标签与章节标题重复：「${dup.text.slice(0, 18)}」`,
      });
      score -= 15;
    }
  }

  for (const el of article.querySelectorAll<HTMLElement>('[data-editorial-block]')) {
    const tag = el.tagName;
    if (tag === 'TR' || tag === 'TH' || tag === 'TD') continue;
    const text = (el.textContent ?? '').trim();
    if (!text) continue;
    if (DIVIDER_LINE_RE.test(text) || isBlueprintBylineElement(el)) continue;

    const blockId = el.getAttribute('data-editorial-block') ?? undefined;
    const align = el.style.getPropertyValue('text-align').trim().toLowerCase();
    const isTimelineItem = Boolean(el.closest('section[data-xiumi-group="timeline"]'));

    if (align === 'center') {
      const fontSizePx = parsePxNumber(el.style.getPropertyValue('font-size'), tag === 'H2' ? 16 : 15.5);
      const letterSpacingPx = parsePxNumber(el.style.getPropertyValue('letter-spacing'), tag === 'H2' ? 1 : 0.75);
      const containerWidthPx = tag === 'H2' ? 276 : el.closest('section[data-xiumi-group="pull_quote"]') ? 265 : 285;
      if (!fitsSingleCenteredLine(text, { fontSizePx, letterSpacingPx, containerWidthPx })) {
        issues.push({
          rule: 'centered_line_wrap',
          severity: 'error',
          message: `居中文本过长可能折行：「${text.slice(0, 18)}…」`,
          blockId,
        });
        score -= 20;
      }
      if (hasForbiddenCenteredEndPunctuation(text)) {
        issues.push({
          rule: 'centered_trailing_punct',
          severity: 'error',
          message: `居中文本末尾不应使用逗号/句号/顿号：「${text.slice(0, 18)}」`,
          blockId,
        });
        score -= 15;
      }
      continue;
    }

    if (tag === 'P') {
      if (align !== 'justify') {
        issues.push({
          rule: 'paragraph_not_justified',
          severity: 'error',
          message: `正文段落未两端对齐：「${text.slice(0, 16)}…」`,
          blockId,
        });
        score -= 15;
      }
      const indent = el.style.getPropertyValue('text-indent').trim().toLowerCase();
      if (!isTimelineItem && !isLabelPrefixedLine(text) && indent !== '2em') {
        issues.push({
          rule: 'paragraph_missing_indent',
          severity: 'error',
          message: `正文段落缺少首行 2em 缩进：「${text.slice(0, 16)}…」`,
          blockId,
        });
        score -= 15;
      }
    }
  }

  return {
    passed: !issues.some(i => i.severity === 'error'),
    score: Math.max(0, score),
    issues,
  };
}

export function repairRenderedLayoutDom(
  html: string,
  _document: PublicDocument,
): { html: string; autoFixed: string[] } {
  const autoFixed: string[] = [];
  if (typeof DOMParser === 'undefined') {
    return { html, autoFixed };
  }
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const article = parsed.querySelector<HTMLElement>('article');
  if (!article) return { html, autoFixed };

  const containers: Element[] = [
    article,
    ...article.querySelectorAll('section[data-xiumi-chapter-card], section[data-xiumi-group]'),
  ];
  for (const container of containers) {
    const children = [...container.children];
    for (let i = 1; i < children.length; i++) {
      const prev = children[i - 1];
      const curr = children[i];
      if (!prev.parentElement || !curr.parentElement) continue;
      if (isDecorVisualNode(prev) && isDecorVisualNode(curr)) {
        if (curr.hasAttribute('data-xiumi-decor') && !curr.hasAttribute('data-editorial-block')) {
          curr.remove();
          autoFixed.push('移除相邻重复装饰插画');
        } else if (prev.hasAttribute('data-xiumi-decor') && !prev.hasAttribute('data-editorial-block')) {
          prev.remove();
          autoFixed.push('移除相邻重复装饰插画');
        }
      }
    }
  }

  let lastH2Text = '';
  for (const el of article.querySelectorAll('h2, section[data-xiumi-group]')) {
    if (el.tagName === 'H2') {
      lastH2Text = (el.textContent ?? '').trim();
      continue;
    }
    const dup = findDuplicateGroupLabelElement(el, lastH2Text);
    if (dup) {
      dup.el.remove();
      el.removeAttribute('data-group-label');
      autoFixed.push(`移除与章节标题重复的卡片标签：「${dup.text.slice(0, 14)}」`);
    }
  }

  for (const el of article.querySelectorAll<HTMLElement>('[data-editorial-block]')) {
    const tag = el.tagName;
    if (tag === 'TR' || tag === 'TH' || tag === 'TD') continue;
    const text = (el.textContent ?? '').trim();
    if (!text || DIVIDER_LINE_RE.test(text) || isBlueprintBylineElement(el)) continue;

    const align = el.style.getPropertyValue('text-align').trim().toLowerCase();
    const isTimelineItem = Boolean(el.closest('section[data-xiumi-group="timeline"]'));

    if (align === 'center') {
      const fontSizePx = parsePxNumber(el.style.getPropertyValue('font-size'), tag === 'H2' ? 16 : 15.5);
      const letterSpacingPx = parsePxNumber(el.style.getPropertyValue('letter-spacing'), tag === 'H2' ? 1 : 0.75);
      const containerWidthPx = tag === 'H2' ? 276 : el.closest('section[data-xiumi-group="pull_quote"]') ? 265 : 285;
      if (!canCenterSingleLine(text, { fontSizePx, letterSpacingPx, containerWidthPx })) {
        if (tag === 'H2') {
          el.style.setProperty('text-align', 'start');
          autoFixed.push(`长标题改为左对齐防止居中折行（${text.slice(0, 12)}…）`);
        } else if (tag === 'P' || tag === 'BLOCKQUOTE') {
          el.style.setProperty('text-align', 'justify');
          if (!isTimelineItem && !isLabelPrefixedLine(text)) {
            el.style.setProperty('text-indent', '2em');
          } else {
            el.style.setProperty('text-indent', '0');
          }
          autoFixed.push(`段落转为两端对齐+首行缩进（${text.slice(0, 12)}…）`);
        }
      }
      continue;
    }

    if (tag === 'P') {
      if (align !== 'justify') {
        el.style.setProperty('text-align', 'justify');
        autoFixed.push(`补全段落两端对齐（${text.slice(0, 12)}…）`);
      }
      const indent = el.style.getPropertyValue('text-indent').trim().toLowerCase();
      if (!isTimelineItem && !isLabelPrefixedLine(text) && indent !== '2em') {
        el.style.setProperty('text-indent', '2em');
        autoFixed.push(`补全段落首行 2em 缩进（${text.slice(0, 12)}…）`);
      }
    }
  }

  return { html: article.outerHTML, autoFixed };
}

// --- Xiumi-Compatible Inline Style Generators (Whitelist-Safe) ---

export function buildBlueprintStyles(resolved: ResolvedLayoutBlueprint) {
  const { palette, rhythm, typography, masthead, sectionHeader, bodyRhythm, chapterCards } = resolved;
  const fontBody = typography === 'sans_modern' || typography === 'mixed_magazine' ? SANS_STACK : SERIF_STACK;
  const fontHeading = typography === 'sans_modern' ? SANS_STACK : SERIF_STACK;

  const hasHeroImage = Boolean(resolved.artAssets?.hero?.src);
  const articlePadding = chapterCards
    ? `${hasHeroImage ? '0' : '24px'} 0 32px 0`
    : rhythm === 'airy'
      ? '32px 24px 44px 24px'
      : rhythm === 'compact'
        ? '22px 18px 28px 18px'
        : '28px 20px 38px 20px';
  const bodySize = rhythm === 'airy' ? '15.5px' : '15px';
  const bodyLineHeight = bodyRhythm === 'poetic_center' ? '2.0' : rhythm === 'airy' ? '1.92' : rhythm === 'compact' ? '1.78' : '1.86';
  const paraMargin = bodyRhythm === 'poetic_center' ? '6px 0' : rhythm === 'airy' ? '14px 0' : rhythm === 'compact' ? '11px 0' : '13px 0';
  const h1Size = rhythm === 'airy' ? '23px' : rhythm === 'compact' ? '21px' : '22px';

  const titleSideMargin = chapterCards ? '18px 20px 18px 20px' : '0 0 26px 0';
  let h1Style = `font-family: ${fontHeading}; font-size: ${h1Size}; font-weight: 700; line-height: 1.42; letter-spacing: 1px; color: ${palette.canvasTitleColor}; margin: ${titleSideMargin}; padding: 0 0 14px 0; border-bottom: 1px solid ${palette.ruleColor}; text-align: center; text-wrap: balance;`;
  if (masthead === 'magazine_rule') {
    h1Style = `font-family: ${fontHeading}; font-size: ${h1Size}; font-weight: 700; line-height: 1.38; letter-spacing: 1.1px; color: ${palette.canvasTitleColor}; margin: ${titleSideMargin}; padding: 12px 0 14px 0; border-top: 2px solid ${palette.capsuleBg}; border-bottom: 1px solid ${palette.ruleColor}; text-align: center; text-wrap: balance;`;
  } else if (masthead === 'poetic_center') {
    h1Style = `font-family: ${SERIF_STACK}; font-size: ${h1Size}; font-weight: 700; line-height: 1.44; letter-spacing: 1.4px; color: ${palette.canvasTitleColor}; margin: ${titleSideMargin}; padding: 4px 10px 14px 10px; border-bottom: 1px solid ${palette.ruleColor}; text-align: center; text-wrap: balance;`;
  } else if (masthead === 'minimal_clean') {
    h1Style = `font-family: ${fontHeading}; font-size: ${h1Size}; font-weight: 700; line-height: 1.38; letter-spacing: 0.6px; color: ${palette.canvasTitleColor}; margin: ${titleSideMargin}; padding: 0 0 12px 0; text-align: center; text-wrap: balance;`;
  } else if (masthead === 'poster_frame') {
    h1Style = `font-family: ${fontHeading}; font-size: ${h1Size}; font-weight: 700; line-height: 1.4; letter-spacing: 1px; color: ${palette.canvasTitleColor}; margin: ${titleSideMargin}; padding: 8px 14px 14px 14px; text-align: center; text-wrap: balance;`;
  }

  const h2Layout = sectionHeader.layout;
  const h2Align = chapterCards || h2Layout === 'stacked_center' || h2Layout === 'split_rule' || h2Layout === 'boxed_minimal' ? 'center' : 'start';
  const h2FontSize = rhythm === 'compact' ? '16.5px' : '17.5px';
  const h2Margin = chapterCards ? '22px 14px 12px 14px' : '30px 0 14px 0';
  const h2DecorationCss =
    !chapterCards && h2Layout === 'editorial_underline'
      ? `padding-bottom: 8px; border-bottom: 1px solid ${palette.ruleColor};`
      : !chapterCards && h2Layout === 'inline_left'
        ? `padding-left: 12px; border-left: 3px solid ${palette.primary};`
        : 'padding: 0;';

  const h2 = `font-family: ${fontHeading}; font-size: ${h2FontSize}; font-weight: 700; line-height: 1.42; color: ${palette.canvasTitleColor}; margin: ${h2Margin}; ${h2DecorationCss} letter-spacing: 0.8px; text-align: ${h2Align}; text-wrap: balance;`;

  const eyebrowStyle = chapterCards
    ? `margin: 16px 20px -8px 20px; text-align: center; font-size: 11.5px; letter-spacing: 2px; color: ${palette.accent}; font-weight: 600;`
    : masthead === 'poetic_center' || masthead === 'poster_frame'
      ? `margin: 0 0 8px 0; text-align: center; font-size: 11.5px; letter-spacing: 2px; color: ${palette.accent}; font-weight: 600;`
      : `margin: 0 0 8px 0; text-align: start; font-size: 11.5px; letter-spacing: 1.8px; color: ${palette.accent}; font-weight: 600;`;

  const pAlign = 'justify';

  return {
    key: palette.presetKey,
    primary: palette.primary,
    accent: palette.accent,
    paperBg: palette.paperBg,
    cardBg: palette.cardBg,
    cardBorder: palette.cardBorder,
    ruleColor: palette.ruleColor,
    surfaceBg: palette.surfaceBg,
    highlightBg: palette.highlightBg,
    mutedInk: palette.mutedInk,
    canvasMutedInk: palette.canvasMutedInk,
    canvasTitleColor: palette.canvasTitleColor,
    capsuleBg: palette.capsuleBg,
    capsuleInk: palette.capsuleInk,
    ink: palette.ink,
    article: `max-width: 680px; margin: 0 auto; padding: ${articlePadding}; background-color: ${palette.paperBg}; font-family: ${fontBody}; color: ${palette.ink}; line-height: ${bodyLineHeight}; letter-spacing: 0.75px; overflow-wrap: break-word; word-break: break-word; box-sizing: border-box;`,
    eyebrow: eyebrowStyle,
    h1: h1Style,
    h2,
    h3: `font-family: ${fontHeading}; font-size: 16px; font-weight: 700; line-height: 1.5; color: ${palette.primary}; margin: 18px 0 8px 0; padding: 0; letter-spacing: 0.5px; text-align: start;`,
    p: `margin: ${paraMargin}; font-size: ${bodySize}; line-height: ${bodyLineHeight}; letter-spacing: 0.75px; color: ${palette.ink}; text-align: ${pAlign}; text-wrap: pretty; overflow-wrap: break-word;`,
    chapterCard: `margin: 0 14px 22px 14px; padding: 20px 18px; background-color: #ffffff; border: 1px solid ${palette.cardBorder}; border-radius: 12px; box-shadow: 0 2px 10px rgba(0, 0, 0, 0.03); box-sizing: border-box;`,
    colophonCanvas: `margin: 26px 18px 4px 18px; padding: 0; text-align: right; box-sizing: border-box;`,
    colophonLine: `margin: 3px 0; font-size: 12.5px; line-height: 1.7; letter-spacing: 0.6px; color: ${palette.canvasMutedInk}; text-align: right;`,
    colophonOrg: `margin: 4px 0 5px 0; font-size: 12.5px; font-weight: 600; line-height: 1.7; letter-spacing: 0.8px; color: ${palette.canvasMutedInk}; text-align: right;`,
    table: `width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13.5px; line-height: 1.55; color: ${palette.ink}; background-color: #ffffff;`,
    th: `padding: 8px 6px; border: 1px solid ${palette.cardBorder}; background-color: ${palette.surfaceBg}; color: ${palette.primary}; font-weight: 700; text-align: center;`,
    td: `padding: 7px 6px; border: 1px solid ${palette.cardBorder}; text-align: center;`,
    divider: `margin: 24px auto; font-size: 12px; line-height: 1; letter-spacing: 8px; color: ${palette.mutedInk}; text-align: center; border-top: 1px solid ${palette.ruleColor}; padding-top: 12px; width: 32%;`,
    byline: `margin: 4px 0; font-size: 12.5px; line-height: 1.65; letter-spacing: 0.6px; color: ${palette.canvasMutedInk}; text-align: right;`,
    strongBody: `font-weight: 700; color: ${palette.primary};`,
    strongClean: `font-weight: 700; color: ${palette.primary};`,
    em: `font-style: italic; color: ${palette.mutedInk};`,
    code: `font-family: Consolas, monospace; font-size: 14px; background-color: ${palette.surfaceBg}; color: ${palette.primary}; padding: 2px 5px; border-radius: 4px;`,
  };
}

export function buildGroupWrapperStyle(
  group: ResolvedLayoutGroup,
  resolved: ResolvedLayoutBlueprint,
): string {
  const { palette, colophonStyle } = resolved;
  const bg = group.tone === 'paper' ? palette.paperBg : palette.surfaceBg;

  switch (group.kind) {
    case 'lead_note':
      return `margin: 18px 0 24px 0; padding: 16px 20px; background-color: ${bg}; border-top: 1px solid ${palette.ruleColor}; border-bottom: 1px solid ${palette.ruleColor}; border-radius: 8px; box-sizing: border-box;`;
    case 'info_box':
      return `margin: 22px 0; padding: 16px 20px; background-color: ${bg}; border: 1px solid ${palette.ruleColor}; border-top: 2px solid ${palette.primary}; border-radius: 8px; box-sizing: border-box;`;
    case 'timeline':
      return `margin: 22px 0 22px 6px; padding: 6px 0 6px 18px; border-left: 1px solid ${palette.ruleColor}; box-sizing: border-box;`;
    case 'card':
      return `margin: 22px 0; padding: 18px 20px; background-color: ${bg}; border: 1px solid ${palette.ruleColor}; border-radius: 10px; box-sizing: border-box;`;
    case 'pull_quote':
      return `margin: 26px 8px; padding: 18px 18px; border-top: 1px solid ${palette.ruleColor}; border-bottom: 1px solid ${palette.ruleColor}; text-align: center; box-sizing: border-box;`;
    case 'colophon':
      if (resolved.chapterCards) {
        return `margin: 26px 18px 4px 18px; padding: 0; text-align: right; box-sizing: border-box;`;
      }
      if (colophonStyle === 'seal_card') {
        return `margin: 34px 0 8px 0; padding: 16px 18px; background-color: ${palette.surfaceBg}; border: 1px solid ${palette.ruleColor}; border-radius: 10px; box-sizing: border-box;`;
      }
      if (colophonStyle === 'hairline_right') {
        return `margin: 34px 0 8px 0; padding: 14px 0 4px 0; border-top: 1px solid ${palette.ruleColor}; text-align: right; box-sizing: border-box;`;
      }
      return `margin: 34px 0 8px 0; padding: 16px 20px; background-color: ${palette.surfaceBg}; border-top: 2px solid ${palette.primary}; border-bottom: 1px solid ${palette.ruleColor}; border-radius: 6px; box-sizing: border-box;`;
  }
}

export function buildGroupLabelStyle(palette: ResolvedLayoutPalette): string {
  return `margin: 0 0 10px 0; font-size: 11.5px; font-weight: 700; letter-spacing: 1.5px; color: ${palette.primary}; pointer-events: none; user-select: none;`;
}

export function buildGroupChildStyle(
  group: ResolvedLayoutGroup,
  resolved: ResolvedLayoutBlueprint,
  indexInGroup: number,
): string | null {
  const { palette, colophonStyle } = resolved;
  const isFirst = indexInGroup === 0;
  const isLast = indexInGroup === group.blockIds.length - 1;

  if (group.kind === 'lead_note') {
    const margin = isFirst && isLast ? '0' : isFirst ? '0 0 10px 0' : isLast ? '10px 0 0 0' : '10px 0';
    return `margin: ${margin}; font-size: 14.5px; line-height: 1.85; letter-spacing: 0.65px; color: ${palette.mutedInk}; text-align: justify;`;
  }
  if (group.kind === 'info_box' || group.kind === 'card') {
    const margin = isFirst && isLast ? '0' : isFirst ? '0 0 8px 0' : isLast ? '8px 0 0 0' : '8px 0';
    return `margin: ${margin}; font-size: 14.5px; line-height: 1.8; letter-spacing: 0.55px; color: ${palette.ink}; text-align: justify;`;
  }
  if (group.kind === 'timeline') {
    const margin = isFirst && isLast ? '2px 0' : isFirst ? '2px 0 12px 0' : isLast ? '12px 0 2px 0' : '12px 0';
    return `margin: ${margin}; font-size: 15px; line-height: 1.8; letter-spacing: 0.6px; color: ${palette.ink}; text-align: justify;`;
  }
  if (group.kind === 'pull_quote') {
    return `margin: 4px 0; font-family: ${SERIF_STACK}; font-size: 16.5px; line-height: 1.85; letter-spacing: 0.8px; color: ${palette.primary};`;
  }
  if (group.kind === 'colophon') {
    if (resolved.chapterCards) {
      return isFirst
        ? `margin: 0 0 5px 0; font-size: 12.5px; font-weight: 600; line-height: 1.7; letter-spacing: 0.8px; color: ${palette.canvasMutedInk}; text-align: right;`
        : `margin: 3px 0; font-size: 12.5px; line-height: 1.7; letter-spacing: 0.6px; color: ${palette.canvasMutedInk}; text-align: right;`;
    }
    const align = colophonStyle === 'seal_card' ? 'center' : 'right';
    if (isFirst) {
      return `margin: 0 0 6px 0; font-size: 12.5px; font-weight: 700; line-height: 1.6; letter-spacing: 1px; color: ${palette.primary}; text-align: ${align};`;
    }
    return `margin: 3px 0; font-size: 12.5px; line-height: 1.65; letter-spacing: 0.6px; color: ${palette.mutedInk}; text-align: ${align};`;
  }
  return null;
}
