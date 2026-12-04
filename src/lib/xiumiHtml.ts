import { safeArticleHtml } from '@/lib/safeArticleHtml';
import {
  buildBlueprintStyles,
  buildGroupChildStyle,
  buildGroupLabelStyle,
  buildGroupWrapperStyle,
  canCenterSingleLine,
  COLOPHON_LINE_RE,
  DIVIDER_LINE_RE,
  extractBlueprintFromDom,
  fitsSingleCenteredLine,
  formatSectionNumber,
  isLabelPrefixedLine,
  resolveAndSanitizeBlueprint,
  SANS_STACK,
  SERIF_STACK,
  type EditorialLayoutBlueprint,
  type ResolvedLayoutBlueprint,
} from '@/lib/layoutBlueprint';
import { generateXiumiIllustrationDataUrl } from '@/lib/xiumiImage';
import {
  buildPartWatermarkSvg,
  buildQuoteMarkSvg,
  buildSparkleFlakeSvg,
  getXiumiStickerPalette,
  renderXiumiSticker,
  resolveStickerId,
  selectContextualStickers,
  type XiumiStickerId,
} from '@/lib/xiumiStickers';
import type { ContentBlock, PublicDocument } from '@/lib/editorialTypes';

const TAGS = new Set([
  'ARTICLE', 'SECTION', 'DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'SPAN', 'STRONG', 'EM', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION',
  'IMG', 'BR', 'HR', 'A', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'CODE', 'PRE',
  'SVG', 'G', 'PATH', 'CIRCLE', 'ELLIPSE', 'RECT', 'LINE', 'POLYLINE', 'POLYGON',
  'DEFS', 'LINEARGRADIENT', 'STOP',
]);
const ATTRS = new Set([
  'style', 'class', 'data-editorial-block', 'data-layout', 'data-xiumi-figure', 'data-xiumi-caption',
  'data-after-block', 'data-image-id', 'data-xiumi-decor', 'data-xiumi-role', 'data-xiumi-comp',
  'data-hero-mode', 'data-section-mode', 'data-stickers', 'data-quote-decor',
  'data-archetype', 'data-rhythm', 'data-masthead', 'data-section-style',
  'data-section-layout', 'data-section-numbering',
  'data-canvas-mode', 'data-body-rhythm', 'data-chapter-cards', 'data-section-header-mode', 'data-xiumi-chapter-card',
  'data-colophon-style', 'data-palette', 'data-eyebrow',
  'data-xiumi-group', 'data-group-label', 'data-group-tone',
  'aria-hidden', 'contenteditable', 'src', 'alt', 'width', 'height', 'loading', 'href', 'title',
  'target', 'rel', 'colspan', 'rowspan', 'viewbox', 'xmlns', 'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-opacity',
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'opacity',
  'transform', 'offset', 'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform',
]);
const STYLES = new Set([
  'color', 'background', 'background-color', 'background-image', 'background-position', 'background-position-x',
  'background-position-y', 'background-size', 'background-repeat', 'background-origin', 'background-clip',
  'background-attachment', 'font-size', 'font-weight', 'font-style', 'font-family', 'line-height',
  'letter-spacing', 'text-align', 'text-decoration', 'text-decoration-line', 'text-decoration-style',
  'text-decoration-color', 'text-indent', 'text-wrap', 'text-wrap-mode', 'text-wrap-style', 'margin',
  'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding', 'padding-top', 'padding-right',
  'padding-bottom', 'padding-left', 'border', 'border-width', 'border-style', 'border-color', 'border-image',
  'border-top', 'border-top-width', 'border-top-style', 'border-top-color', 'border-right', 'border-right-width',
  'border-right-style', 'border-right-color', 'border-bottom', 'border-bottom-width', 'border-bottom-style',
  'border-bottom-color', 'border-left', 'border-left-width', 'border-left-style', 'border-left-color',
  'border-radius', 'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius',
  'border-bottom-left-radius', 'width', 'max-width', 'min-width', 'height', 'min-height', 'display',
  'box-sizing', 'vertical-align', 'white-space', 'word-break', 'overflow-wrap', 'flex', 'flex-direction',
  'flex-wrap', 'flex-shrink', 'flex-grow', 'align-self', 'justify-content', 'align-items', 'gap', 'row-gap',
  'column-gap', 'border-collapse', 'overflow', 'overflow-x', 'overflow-y', 'list-style', 'list-style-type',
  'list-style-position', 'list-style-image', 'box-shadow', 'pointer-events', 'user-select',
]);
const IMAGE_HOSTS = new Set(['mmbiz.qpic.cn', 'chat.ecnu.edu.cn']);
const RESOURCE = /\b(?:url|image-set|image|cross-fade|element)\s*\(/i;
const visible = (value: string) =>
  value
    .replace(/^\|(?:\s*:?-+:?\s*\|)+\s*$/gm, '')
    .replace(/^\|(.*)\|$/gm, (_, row: string) => row.replace(/\|/g, ' '))
    .replace(/^#{1,6}\s+|^>\s+|^(?:[-*]|\d+\.)\s+/gm, '')
    .replace(/\*\*(.*?)\*\*|\*(.*?)\*|`(.*?)`/g, '$1$2$3');
const normalized = (value: string) => visible(value).normalize('NFKC').replace(/\s+/g, '');

export type XiumiPresetKey = 'editorial' | 'academic' | 'minimal' | 'youth';

interface XiumiPresetPalette {
  primary: string;
  ruleColor: string;
  surfaceBg: string;
  highlightBg: string;
  mutedInk: string;
}

const XIUMI_PALETTES: Record<XiumiPresetKey, XiumiPresetPalette> = {
  editorial: { primary: '#8c1515', ruleColor: '#e6e4dd', surfaceBg: '#f7f6f2', highlightBg: 'rgba(217, 169, 78, 0.26)', mutedInk: '#66615b' },
  academic: { primary: '#173b6c', ruleColor: '#dfe3e8', surfaceBg: '#f5f7fa', highlightBg: 'rgba(56, 139, 201, 0.20)', mutedInk: '#5a6577' },
  minimal: { primary: '#1b4d3e', ruleColor: '#e2e6e1', surfaceBg: '#f5f7f4', highlightBg: 'rgba(132, 169, 105, 0.24)', mutedInk: '#5c645d' },
  youth: { primary: '#b83b1b', ruleColor: '#e8e2dc', surfaceBg: '#f8f5f1', highlightBg: 'rgba(234, 138, 64, 0.24)', mutedInk: '#695f56' },
};

export function resolveXiumiPreset(styleHint?: string, instructionText?: string): XiumiPresetKey {
  if (styleHint === 'editorial' || styleHint === 'academic' || styleHint === 'minimal' || styleHint === 'youth') return styleHint;
  const text = `${styleHint ?? ''} ${instructionText ?? ''}`;
  if (/学术|学院|科研|严谨|专业|正式|蓝|冬|雪|冰|晴/.test(text)) return 'academic';
  if (/简约|极简|清新|节气|素雅|绿|文艺|草木|自然|春/.test(text)) return 'minimal';
  if (/活力|青春|社团|活动|招新|热|橙|暖/.test(text)) return 'youth';
  return 'editorial';
}

function presetStyles(key: XiumiPresetKey) {
  const { primary, ruleColor, surfaceBg, highlightBg, mutedInk } = XIUMI_PALETTES[key];
  return {
    key,
    primary,
    ruleColor,
    surfaceBg,
    highlightBg,
    mutedInk,
    article: `max-width: 680px; margin: 0 auto; padding: 28px 20px 36px 20px; background-color: #ffffff; font-family: ${SANS_STACK}; color: #1f1e1b; line-height: 1.85; letter-spacing: 0.8px; overflow-wrap: break-word; word-break: break-word;`,
    h1: `font-family: ${SERIF_STACK}; font-size: 23px; font-weight: 700; line-height: 1.38; letter-spacing: 1px; color: #141413; margin: 0 0 28px 0; padding: 0 0 18px 0; border-bottom: 1px solid ${ruleColor}; text-align: start; text-wrap: balance;`,
    h2: `font-family: ${SERIF_STACK}; font-size: 18.5px; font-weight: 700; line-height: 1.42; color: ${primary}; margin: 30px 0 12px 0; padding: 0; letter-spacing: 0.8px; text-wrap: balance;`,
    h3: 'font-size: 16px; font-weight: 700; line-height: 1.5; color: #141413; margin: 22px 0 6px 0; padding: 0; letter-spacing: 0.5px;',
    p: 'margin: 15px 0; font-size: 15.5px; line-height: 1.85; letter-spacing: 0.8px; color: #292524; text-align: start; text-wrap: pretty; overflow-wrap: break-word;',
    divider: `margin: 28px auto; font-size: 12px; line-height: 1; letter-spacing: 8px; color: ${mutedInk}; text-align: center; border-top: 1px solid ${ruleColor}; padding-top: 12px; width: 32%;`,
    byline: `margin: 8px 0; font-size: 13px; line-height: 1.6; letter-spacing: 0.6px; color: ${mutedInk}; text-align: right;`,
    strongBody: `font-weight: 700; color: #141413; background-image: linear-gradient(to top, ${highlightBg} 38%, transparent 38%); padding: 0 2px;`,
    strongClean: `font-weight: 700; color: ${primary};`,
    em: 'font-style: italic; color: #57534e;',
    code: `font-family: Consolas, monospace; font-size: 14px; background-color: #f5f5f4; color: ${primary}; padding: 2px 5px; border-radius: 4px;`,
  };
}

const cleanBlockLine = (text: string) => text.replace(/^#{1,6}\s+|^>\s+|^(?:[-*]|\d+\.)\s+/, '');

function appendInlineMarkdown(
  root: Document,
  target: HTMLElement,
  text: string,
  inlineStyles?: { strong: string; em: string; code: string }
): void {
  const cleaned = cleanBlockLine(text);
  const tokenRe = /\*\*([^*\n]+?)\*\*|\*([^*\n]+?)\*|`([^`\n]+?)`/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(cleaned)) !== null) {
    if (match.index > lastIndex) {
      target.append(root.createTextNode(cleaned.slice(lastIndex, match.index)));
    }
    let tag: 'strong' | 'em' | 'code' = 'code';
    if (match[1] !== undefined) tag = 'strong';
    else if (match[2] !== undefined) tag = 'em';
    const content = match[1] ?? match[2] ?? match[3] ?? '';
    const el = root.createElement(tag);
    if (inlineStyles) el.setAttribute('style', inlineStyles[tag]);
    el.textContent = content;
    target.append(el);
    lastIndex = tokenRe.lastIndex;
  }
  if (lastIndex < cleaned.length) {
    target.append(root.createTextNode(cleaned.slice(lastIndex)));
  }
}

function safeImageSource(value: string): boolean {
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && IMAGE_HOSTS.has(url.hostname); }
  catch { return false; }
}
function unsafeStyle(property: string, value: string): boolean { return !STYLES.has(property) || RESOURCE.test(value) || /expression\s*\(|javascript\s*:/i.test(value); }
const LEFT_BORDER_PROPS = new Set(['border-left', 'border-left-width', 'border-left-style', 'border-left-color']);
function copyStyle(source: Element | undefined, target: HTMLElement, stripLeftStripe = false): void {
  if (!(source instanceof HTMLElement)) return;
  const isBoxWithRightBorder = hasVisibleBorder(source, 'right');
  for (const property of [...source.style]) {
    if (stripLeftStripe && !isBoxWithRightBorder && LEFT_BORDER_PROPS.has(property)) continue;
    const value = source.style.getPropertyValue(property);
    if (!unsafeStyle(property, value)) target.style.setProperty(property, value);
  }
  if (source.style.getPropertyValue('border-bottom-style') === 'none') {
    target.style.removeProperty('border-bottom');
  }
  if (source.style.getPropertyValue('border-top-style') === 'none') {
    target.style.removeProperty('border-top');
  }
}
function cleanAttributes(root: Document): number {
  let repairs = 0;
  for (const element of root.querySelectorAll<HTMLElement | SVGElement>('*')) {
    for (const attr of [...element.attributes]) {
      const name = attr.name.toLowerCase();
      let badUrl = false;
      if (name === 'src') badUrl = !safeImageSource(attr.value);
      else if (name === 'href') badUrl = !/^https:\/\//i.test(attr.value);
      if (!ATTRS.has(name) || badUrl || name === 'target' && attr.value !== '_blank' || name === 'loading' && attr.value !== 'lazy') { element.removeAttribute(attr.name); repairs++; }
    }
    for (const property of [...element.style]) if (unsafeStyle(property, element.style.getPropertyValue(property))) { element.style.removeProperty(property); repairs++; }
    if (element.getAttribute('target') === '_blank') element.setAttribute('rel', 'noopener noreferrer');
  }
  return repairs;
}

export function xssCount(html: string): number {
  const root = new DOMParser().parseFromString(html, 'text/html');
  let count = root.querySelectorAll('script,iframe,object,embed,link,meta,foreignObject').length;
  for (const element of root.querySelectorAll('*')) for (const attr of [...element.attributes]) {
    if (/^on/i.test(attr.name) || /(?:javascript|vbscript)\s*:/i.test(attr.value)) count++;
  }
  return count;
}

function checkElementViolations(element: HTMLElement | SVGElement, issues: string[]): void {
  const upperTag = element.tagName.toUpperCase();
  if (['HTML', 'HEAD', 'BODY'].includes(upperTag)) return;
  if (!TAGS.has(upperTag)) issues.push('tag:' + element.tagName);
  for (const attr of [...element.attributes]) {
    const name = attr.name.toLowerCase();
    if (/^on/i.test(name) || !ATTRS.has(name)) issues.push('attr:' + name);
    const badSrc = name === 'src' && !safeImageSource(attr.value);
    const badHref = name === 'href' && !/^https:\/\//i.test(attr.value);
    if (badSrc || badHref) issues.push('url');
  }
  for (const property of [...element.style]) {
    if (unsafeStyle(property, element.style.getPropertyValue(property))) {
      issues.push('style:' + property);
    }
  }
}

export function xiumiViolations(html: string): string[] {
  const root = new DOMParser().parseFromString(html, 'text/html');
  const issues: string[] = [];
  if (RESOURCE.test(html)) issues.push('style:resource');
  if (root.body.children.length !== 1 || root.body.firstElementChild?.tagName !== 'ARTICLE') issues.push('root');
  if (root.querySelector('script,style,iframe,object,embed,form,input,button,link,meta,foreignObject')) issues.push('active-content');
  for (const element of root.querySelectorAll<HTMLElement | SVGElement>('*')) {
    checkElementViolations(element, issues);
  }
  return issues;
}

function retention(expected: string, actual: string): number {
  const left = normalized(expected).slice(0, 4000), right = normalized(actual).slice(0, 4000);
  if (!left.length) return 1;
  const table = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) table[i][j] = left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  return table[0][0] / left.length;
}
const originalText = (document: PublicDocument) => document.title + '\n' + document.blocks.map(block => block.text).join('\n');
export function measureXiumiHtml(html: string, document: PublicDocument) {
  const root = new DOMParser().parseFromString(html, 'text/html');
  const bodyClone = root.body.cloneNode(true) as HTMLElement;
  for (const decor of bodyClone.querySelectorAll('figure[data-xiumi-figure="true"], [data-xiumi-decor="true"]')) decor.remove();
  return { rawHtmlValid: Boolean(root.querySelector('article')), rawWhitelistPassed: xiumiViolations(html).length === 0, rawContentRetention: retention(originalText(document), bodyClone.textContent ?? '') };
}

export interface XiumiLayoutResult {
  html: string; repairCount: number; xssBlocked: number; htmlValid: boolean; whitelistPassed: boolean; contentRetention: number;
  rawHtmlValid: boolean; rawWhitelistPassed: boolean; rawContentRetention: number;
}
function blockTag(block: ContentBlock): string {
  if (block.kind === 'heading') {
    return /^#{3,6}\s/.test(block.text) ? 'h3' : 'h2';
  }
  if (block.kind === 'list') return 'li';
  if (block.kind === 'quote') return 'blockquote';
  if (block.kind === 'asset_slot') return 'figure';
  return 'p';
}

function isBylineText(text: string, isTrailing = false): boolean {
  const cleaned = cleanBlockLine(text).trim();
  if (COLOPHON_LINE_RE.test(cleaned)) return true;
  if (isTrailing && cleaned.length <= 80 && (/(?:图|文|文案|排版|指导教师|编辑|审核|撰稿|摄影|出品|来源|供稿)\s*[|｜丨：:]/.test(cleaned) || /^[-—─\s]*(?:华东师范大学|教育学部|未来教育引领者|出品|供稿)/.test(cleaned))) {
    return true;
  }
  return false;
}

function applyStyleText(target: HTMLElement, styleText: string): void {
  for (const decl of styleText.split(';')) {
    const idx = decl.indexOf(':');
    if (idx <= 0) continue;
    const prop = decl.slice(0, idx).trim().toLowerCase();
    const val = decl.slice(idx + 1).trim();
    if (prop && val && !unsafeStyle(prop, val)) {
      target.style.setProperty(prop, val);
    }
  }
}

function hasVisibleBorder(el: HTMLElement, side: 'top' | 'right' | 'bottom' | 'left'): boolean {
  const s = el.style.getPropertyValue(`border-${side}-style`);
  return Boolean(s) && s !== 'none';
}

function hasNonWhiteBg(el: HTMLElement): boolean {
  const bg = el.style.getPropertyValue('background-color').replace(/\s+/g, '').toLowerCase();
  return Boolean(bg) && bg !== 'transparent' && bg !== 'rgba(0,0,0,0)' && bg !== '#fff' && bg !== '#ffffff' && bg !== 'rgb(255,255,255)';
}

function isDarkNeutralColor(val: string): boolean {
  const c = val.replace(/\s+/g, '').toLowerCase();
  return !c || ['#141413', '#1f1e1b', '#292524', '#333', '#333333', '#000', '#000000', 'rgb(20,20,19)', 'rgb(31,30,27)', 'rgb(41,37,36)', 'rgb(51,51,51)', 'rgb(0,0,0)'].includes(c);
}

const BORDER_SIDES: ('top' | 'right' | 'bottom' | 'left')[] = ['top', 'right', 'bottom', 'left'];

function recolorAllBorders(el: HTMLElement, color: string): void {
  for (const side of BORDER_SIDES) {
    if (hasVisibleBorder(el, side)) el.style.setProperty(`border-${side}-color`, color);
  }
}

function recolorH2Element(el: HTMLElement, preset: ReturnType<typeof presetStyles>): void {
  const isCardBox = hasVisibleBorder(el, 'right');
  el.style.setProperty('color', preset.primary);
  for (const side of BORDER_SIDES) {
    if (hasVisibleBorder(el, side)) {
      const usePrimary = !isCardBox && (side === 'bottom' || side === 'left');
      el.style.setProperty(`border-${side}-color`, usePrimary ? preset.primary : preset.ruleColor);
    }
  }
  if (hasNonWhiteBg(el)) el.style.setProperty('background-color', preset.surfaceBg);
}

function recolorHeadingElement(el: HTMLElement, tag: string, preset: ReturnType<typeof presetStyles>): void {
  if (tag === 'h2') {
    recolorH2Element(el, preset);
    return;
  }
  if (tag === 'h1') {
    if (hasVisibleBorder(el, 'bottom')) el.style.setProperty('border-bottom-color', preset.ruleColor);
    if (hasVisibleBorder(el, 'top')) el.style.setProperty('border-top-color', preset.ruleColor);
  } else {
    recolorAllBorders(el, preset.ruleColor);
  }
  if (hasNonWhiteBg(el)) el.style.setProperty('background-color', preset.surfaceBg);
  if (!isDarkNeutralColor(el.style.getPropertyValue('color'))) el.style.setProperty('color', preset.primary);
}

function recolorElement(el: HTMLElement, tag: string, blockText: string, preset: ReturnType<typeof presetStyles>): void {
  if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
    recolorHeadingElement(el, tag, preset);
    return;
  }
  if (tag === 'blockquote') {
    el.style.setProperty('background-color', preset.surfaceBg);
    el.style.setProperty('color', preset.mutedInk);
    recolorAllBorders(el, preset.ruleColor);
    return;
  }
  if (tag === 'p' && DIVIDER_LINE_RE.test(blockText.trim())) {
    el.style.setProperty('color', preset.mutedInk);
    recolorAllBorders(el, preset.ruleColor);
    return;
  }
  if (tag === 'p' && isBylineText(blockText)) {
    el.style.setProperty('color', preset.mutedInk);
    return;
  }
  if (tag === 'p' || tag === 'li') {
    if (hasNonWhiteBg(el)) el.style.setProperty('background-color', preset.surfaceBg);
    recolorAllBorders(el, preset.ruleColor);
  }
}

export type XiumiHeroMode = 'none' | 'single' | 'duo' | 'trio';
export type XiumiSectionMode = 'none' | 'watermark_only' | 'badge_left' | 'badge_split';

export interface XiumiDecorConfig {
  heroMode?: XiumiHeroMode;
  sectionMode?: XiumiSectionMode;
  stickers?: string[];
  quoteDecor?: boolean;
}

export interface XiumiFigurePlacement {
  afterBlockId: string;
  src: string;
  caption: string;
  imageId?: string;
}

export interface NormalizeXiumiOptions {
  preset?: string | boolean;
  forcePreset?: boolean;
  includeImages?: boolean | 'keep' | 'remove';
  imageCaptions?: string[];
  customImages?: { src: string; caption: string }[];
  figurePlacements?: XiumiFigurePlacement[];
  instruction?: string;
  previousHtml?: string;
  decor?: XiumiDecorConfig;
  blueprint?: EditorialLayoutBlueprint;
}

function styleCardGroupNode(node: HTMLElement, isFirst: boolean, isLast: boolean, surfaceBg: string, ruleColor: string): void {
  node.style.setProperty('background-color', surfaceBg);
  node.style.setProperty('border-left', `1px solid ${ruleColor}`);
  node.style.setProperty('border-right', `1px solid ${ruleColor}`);
  node.style.setProperty('padding-left', '20px');
  node.style.setProperty('padding-right', '20px');
  node.style.setProperty('margin-left', '0');
  node.style.setProperty('margin-right', '0');
  node.style.setProperty('box-sizing', 'border-box');
  if (!isFirst) {
    for (const p of ['border-top', 'border-top-width', 'border-top-style', 'border-top-color']) node.style.removeProperty(p);
  }
  if (!isLast) {
    for (const p of ['border-bottom', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color']) node.style.removeProperty(p);
  }
  if (isFirst) {
    node.style.setProperty('border-top', `1px solid ${ruleColor}`);
    node.style.setProperty('border-top-left-radius', '12px');
    node.style.setProperty('border-top-right-radius', '12px');
    node.style.setProperty('padding-top', '18px');
    node.style.setProperty('margin-top', '20px');
  } else {
    node.style.setProperty('border-top-left-radius', '0');
    node.style.setProperty('border-top-right-radius', '0');
    node.style.setProperty('padding-top', '6px');
    node.style.setProperty('margin-top', '0');
  }
  if (isLast) {
    node.style.setProperty('border-bottom', `1px solid ${ruleColor}`);
    node.style.setProperty('border-bottom-left-radius', '12px');
    node.style.setProperty('border-bottom-right-radius', '12px');
    node.style.setProperty('padding-bottom', '18px');
    node.style.setProperty('margin-bottom', '20px');
  } else {
    node.style.setProperty('border-bottom-left-radius', '0');
    node.style.setProperty('border-bottom-right-radius', '0');
    node.style.setProperty('padding-bottom', isFirst ? '8px' : '6px');
    node.style.setProperty('margin-bottom', '0');
  }
}

function applySectionCards(
  renderedNodes: HTMLElement[],
  blocks: ContentBlock[],
  figureSlots: { afterIndex: number }[],
  surfaceBg: string,
  ruleColor: string,
): void {
  const groups: HTMLElement[][] = [];
  let currentGroup: HTMLElement[] = [];
  const flushGroup = () => {
    if (currentGroup.length > 0) {
      groups.push(currentGroup);
      currentGroup = [];
    }
  };
  for (let idx = 0; idx < renderedNodes.length; idx++) {
    const node = renderedNodes[idx];
    const text = blocks[idx]?.text ?? '';
    const isTrailing = idx >= renderedNodes.length - 2;
    if (DIVIDER_LINE_RE.test(text.trim()) || isBylineText(text, isTrailing)) {
      flushGroup();
      continue;
    }
    if (node.tagName === 'H2') flushGroup();
    currentGroup.push(node);
    if (figureSlots.some(f => f.afterIndex === idx)) flushGroup();
  }
  flushGroup();
  for (const group of groups) {
    for (let gIdx = 0; gIdx < group.length; gIdx++) {
      styleCardGroupNode(group[gIdx], gIdx === 0, gIdx === group.length - 1, surfaceBg, ruleColor);
    }
  }
}

function applyHeadingAlignmentInstruction(instr: string, title: HTMLElement, renderedNodes: HTMLElement[]): void {
  if (/小标题[^\n。；，]*居中|章节标题[^\n。；，]*居中|二级标题[^\n。；，]*居中|所有标题[^\n。；，]*居中|(?:^|[，。；\s])标题[^\n。；，]*居中|(?:^|[，。；\s])居中(?:对齐)?(?:[，。；\s]|$)/.test(instr)) {
    for (const node of renderedNodes) {
      if (node.tagName === 'H2' || node.tagName === 'H3') node.style.setProperty('text-align', 'center');
    }
    if (/大标题[^\n。；，]*居中|主标题[^\n。；，]*居中|所有标题[^\n。；，]*居中|标题都居中/.test(instr)) {
      title.style.setProperty('text-align', 'center');
    }
  } else if (/小标题[^\n。；，]*左对齐/.test(instr)) {
    for (const node of renderedNodes) {
      if (node.tagName === 'H2' || node.tagName === 'H3') node.style.setProperty('text-align', 'start');
    }
  }
}

function resolveBylineAlignmentInstruction(instr: string): string | undefined {
  if (/(?:署名|落款|文末)[^\n。；，]*(?:右对齐|向右对齐|靠右|居右)/.test(instr)) return 'right';
  if (/(?:署名|落款|文末)[^\n。；，]*居中/.test(instr)) return 'center';
  if (/(?:署名|落款|文末)[^\n。；，]*(?:左对齐|向左对齐|靠左|居左)/.test(instr)) return 'start';
  return undefined;
}

function applyBylineAlignmentInstruction(instr: string, renderedNodes: HTMLElement[], blocks: ContentBlock[]): void {
  const alignVal = resolveBylineAlignmentInstruction(instr);
  if (!alignVal) return;
  let matchedAny = false;
  for (let idx = 0; idx < renderedNodes.length; idx++) {
    if (isBylineText(blocks[idx]?.text ?? '', idx >= renderedNodes.length - 4)) {
      renderedNodes[idx].style.setProperty('text-align', alignVal);
      matchedAny = true;
    }
  }
  if (!matchedAny && renderedNodes.length > 0) {
    const lastIdx = renderedNodes.length - 1;
    if (cleanBlockLine(blocks[lastIdx]?.text ?? '').trim().length <= 60 && renderedNodes[lastIdx].tagName === 'P') {
      renderedNodes[lastIdx].style.setProperty('text-align', alignVal);
    }
  }
}

function stripDividerRulesInstruction(title: HTMLElement, renderedNodes: HTMLElement[]): void {
  for (const p of ['border-bottom', 'border-bottom-width', 'border-bottom-color']) title.style.removeProperty(p);
  title.style.setProperty('border-bottom-style', 'none');
  const ruleProps = [
    'border-top', 'border-top-width', 'border-top-style', 'border-top-color',
    'border-bottom', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color',
  ];
  for (const node of renderedNodes) {
    if (!hasVisibleBorder(node, 'right')) {
      for (const p of ruleProps) node.style.removeProperty(p);
    }
  }
}

function resolveTargetFontSize(instr: string): string | undefined {
  const m = /字号[^\d\n。；，]*(\d{2})\s*(?:px|像素)?/i.exec(instr);
  if (m) return `${m[1]}px`;
  if (/字号[^\n。；，]*(?:调大|放大|大一点|偏大)/.test(instr)) return '16.5px';
  if (/字号[^\n。；，]*(?:调小|缩小|小一点|偏小)/.test(instr)) return '14px';
  return undefined;
}

function resolveTargetLineHeight(instr: string): string | undefined {
  const m = /行距[^\d\n。；，]*(\d(?:\.\d+)?)\s*(?:倍|em)?/i.exec(instr);
  if (m) return m[1];
  if (/行距[^\n。；，]*(?:调宽|调大|拉大|宽松|宽一点)/.test(instr)) return '2';
  if (/行距[^\n。；，]*(?:调紧|调小|紧凑|窄一点)/.test(instr)) return '1.65';
  return undefined;
}

function applyTypographyScaleInstruction(instr: string, renderedNodes: HTMLElement[], blocks: ContentBlock[]): void {
  const targetFontSize = resolveTargetFontSize(instr);
  const targetLineHeight = resolveTargetLineHeight(instr);
  if (!targetFontSize && !targetLineHeight) return;
  for (let idx = 0; idx < renderedNodes.length; idx++) {
    const node = renderedNodes[idx];
    const text = blocks[idx]?.text ?? '';
    const isBodyNode = (node.tagName === 'P' || node.tagName === 'LI') && !DIVIDER_LINE_RE.test(text.trim()) && !isBylineText(text, idx >= renderedNodes.length - 4);
    if (isBodyNode) {
      if (targetFontSize) node.style.setProperty('font-size', targetFontSize);
      if (targetLineHeight) node.style.setProperty('line-height', targetLineHeight);
    }
  }
}

function applyLayoutInstruction(
  output: HTMLElement,
  title: HTMLElement,
  renderedNodes: HTMLElement[],
  blocks: ContentBlock[],
  figureSlots: { afterIndex: number }[],
  preset: ReturnType<typeof presetStyles> | undefined,
  instruction?: string,
  opts?: { skipCards?: boolean },
): void {
  const instr = instruction?.trim() ?? '';
  if (!instr) return;
  if (/左右留白|两边留白|两侧留白|留白宽|宽留白|边距/.test(instr)) {
    output.style.setProperty('padding', '32px 28px 40px 28px');
  }
  if (!opts?.skipCards && /卡片|框住|分块框/.test(instr) && renderedNodes.length > 0) {
    applySectionCards(renderedNodes, blocks, figureSlots, preset?.surfaceBg ?? '#f7f6f2', preset?.ruleColor ?? '#e6e4dd');
  }
  applyHeadingAlignmentInstruction(instr, title, renderedNodes);
  applyBylineAlignmentInstruction(instr, renderedNodes, blocks);
  if (/去掉[^\n。；，]*(?:分割线|分隔线|横线)|不要[^\n。；，]*(?:分割线|分隔线|横线)|删除[^\n。；，]*(?:分割线|分隔线|横线)|无(?:分割线|分隔线)/.test(instr)) {
    stripDividerRulesInstruction(title, renderedNodes);
  }
  applyTypographyScaleInstruction(instr, renderedNodes, blocks);
}

function importSvgFragment(root: Document, wrapperTag: 'section' | 'span', attrs: Record<string, string>, innerSvgHtml: string): HTMLElement {
  const parsed = new DOMParser().parseFromString(`<${wrapperTag}>${innerSvgHtml}</${wrapperTag}>`, 'text/html');
  const sourceEl = parsed.body.firstElementChild ?? parsed.createElement(wrapperTag);
  const el = root.importNode(sourceEl, true) as HTMLElement;
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  return el;
}

interface ResolvedXiumiDecor {
  heroMode: XiumiHeroMode;
  sectionMode: XiumiSectionMode;
  stickers: XiumiStickerId[];
  quoteDecor: boolean;
}

const VALID_HERO_MODES = new Set<XiumiHeroMode>(['none', 'single', 'duo', 'trio']);
const VALID_SECTION_MODES = new Set<XiumiSectionMode>(['none', 'watermark_only', 'badge_left', 'badge_split']);

function extractStickersFromInstruction(instr: string): XiumiStickerId[] {
  const candidates = ['书本', '钢笔', '月桂', '信封', '台灯', '银杏', '玉兰', '翠竹', '茶杯', '挂球', '手套', '花枝', '纸飞机', '丝带', '星芒'];
  const found: XiumiStickerId[] = [];
  for (const word of candidates) {
    if (instr.includes(word)) {
      const id = resolveStickerId(word);
      if (id && !found.includes(id)) found.push(id);
    }
  }
  return found;
}

function applyInstructionDecorOverrides(
  instr: string,
  base: ResolvedXiumiDecor,
): ResolvedXiumiDecor {
  if (!instr) return base;
  const next = { ...base };
  if (/无贴纸|不要贴纸|去掉贴纸|不加贴纸|无装饰|不要装饰|去掉装饰|极简纯文字|不要挂件|去掉挂件/.test(instr)) {
    next.heroMode = 'none';
    next.sectionMode = 'none';
    next.quoteDecor = false;
    return next;
  }
  if (/不要顶部(?:贴纸|装饰|挂件|横幅)|去掉顶部(?:贴纸|装饰|挂件|横幅)|无顶部装饰/.test(instr)) {
    next.heroMode = 'none';
  } else if (/顶部[^\n。；，]*(?:单枚|单个|居中单|单徽章)|单徽章刊头/.test(instr)) {
    next.heroMode = 'single';
  } else if (/顶部[^\n。；，]*(?:双|两个|左右对称)/.test(instr)) {
    next.heroMode = 'duo';
  } else if (/顶部[^\n。；，]*(?:三联|三个|画报框)/.test(instr)) {
    next.heroMode = 'trio';
  }
  if (/小标题[^\n。；，]*(?:只留.*编号|仅.*编号|仅.*水印|不要贴纸)/.test(instr)) {
    next.sectionMode = 'watermark_only';
  } else if (/小标题[^\n。；，]*(?:无编号|不要编号|纯胶囊|不要装饰)/.test(instr)) {
    next.sectionMode = 'none';
  } else if (/小标题[^\n。；，]*单侧贴纸/.test(instr)) {
    next.sectionMode = 'badge_left';
  }
  return next;
}

function resolveInitialQuoteDecor(
  decorOption: XiumiDecorConfig | undefined,
  source: Element,
  prevSource: Element | undefined,
): boolean {
  if (typeof decorOption?.quoteDecor === 'boolean') return decorOption.quoteDecor;
  if (source.getAttribute('data-quote-decor') === 'false') return false;
  if (prevSource?.getAttribute('data-quote-decor') === 'false') return false;
  return true;
}

function collectMergedStickerIds(
  decorOption: XiumiDecorConfig | undefined,
  source: Element,
  prevSource: Element | undefined,
  instr: string,
  contextual: XiumiStickerId[],
): XiumiStickerId[] {
  const fromAttr = (source.getAttribute('data-stickers') ?? prevSource?.getAttribute('data-stickers') ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  const explicitList = decorOption?.stickers?.length ? decorOption.stickers : fromAttr;
  const instrStickers = extractStickersFromInstruction(instr);
  const merged: XiumiStickerId[] = [];
  for (const token of [...explicitList, ...instrStickers, ...contextual]) {
    const id = resolveStickerId(token);
    if (id && !merged.includes(id)) merged.push(id);
  }
  while (merged.length < 4) {
    merged.push(contextual[merged.length % contextual.length] ?? 'book');
  }
  return merged;
}

function resolveEffectiveDecorConfig(
  options: NormalizeXiumiOptions | undefined,
  source: Element,
  prevSource: Element | undefined,
  documentTitle: string,
  presetKey: XiumiPresetKey,
): ResolvedXiumiDecor {
  const instr = options?.instruction?.trim() ?? '';
  const contextual = selectContextualStickers(`${documentTitle} ${instr}`.trim(), presetKey);
  const rawHero = (options?.decor?.heroMode ?? source.getAttribute('data-hero-mode') ?? prevSource?.getAttribute('data-hero-mode') ?? '') as XiumiHeroMode;
  const rawSection = (options?.decor?.sectionMode ?? source.getAttribute('data-section-mode') ?? prevSource?.getAttribute('data-section-mode') ?? '') as XiumiSectionMode;
  const defaultHero: XiumiHeroMode = /通知|公告|公示|制度|章程/.test(documentTitle) ? 'single' : 'trio';
  const heroMode: XiumiHeroMode = VALID_HERO_MODES.has(rawHero) ? rawHero : defaultHero;
  const sectionMode: XiumiSectionMode = VALID_SECTION_MODES.has(rawSection) ? rawSection : 'badge_split';
  const quoteDecor = resolveInitialQuoteDecor(options?.decor, source, prevSource);
  const stickers = collectMergedStickerIds(options?.decor, source, prevSource, instr, contextual);

  return applyInstructionDecorOverrides(instr, {
    heroMode,
    sectionMode,
    stickers,
    quoteDecor,
  });
}

function buildHeroPictorialStage(
  root: Document,
  presetKey: XiumiPresetKey,
  decor: ResolvedXiumiDecor,
): HTMLElement | null {
  if (decor.heroMode === 'none') return null;
  const palette = getXiumiStickerPalette(presetKey);
  const s0 = decor.stickers[0] ?? 'book';
  const s1 = decor.stickers[1] ?? 'lamp';
  const s2 = decor.stickers[2] ?? 'ginkgo';

  if (decor.heroMode === 'single') {
    const singleInner = [
      `<span data-xiumi-decor="true" aria-hidden="true" style="width: 48px; border-top: 1px dashed ${palette.secondary};"></span>`,
      buildSparkleFlakeSvg(presetKey, 15),
      renderXiumiSticker(s0, presetKey, 40),
      buildSparkleFlakeSvg(presetKey, 15),
      `<span data-xiumi-decor="true" aria-hidden="true" style="width: 48px; border-top: 1px dashed ${palette.secondary};"></span>`,
    ].join('');
    return importSvgFragment(
      root,
      'section',
      {
        'data-xiumi-decor': 'true',
        'data-xiumi-comp': 'hero-pictorial',
        'aria-hidden': 'true',
        contenteditable: 'false',
        style: 'margin: 0 0 14px 0; padding: 6px 12px; display: flex; align-items: center; justify-content: center; gap: 10px; pointer-events: none; user-select: none;',
      },
      singleInner,
    );
  }

  if (decor.heroMode === 'duo') {
    const duoInner = [
      `<span data-xiumi-decor="true" aria-hidden="true" style="display: inline-flex; align-items: center; gap: 6px;">`,
      renderXiumiSticker(s0, presetKey, 38),
      buildSparkleFlakeSvg(presetKey, 16),
      `</span>`,
      `<span data-xiumi-decor="true" aria-hidden="true" style="width: 64px; border-top: 1px dashed ${palette.secondary};"></span>`,
      `<span data-xiumi-decor="true" aria-hidden="true" style="display: inline-flex; align-items: center; gap: 6px;">`,
      buildSparkleFlakeSvg(presetKey, 16),
      renderXiumiSticker(s1, presetKey, 38),
      `</span>`,
    ].join('');
    return importSvgFragment(
      root,
      'section',
      {
        'data-xiumi-decor': 'true',
        'data-xiumi-comp': 'hero-pictorial',
        'aria-hidden': 'true',
        contenteditable: 'false',
        style: `margin: 0 0 14px 0; padding: 7px 14px; background-color: ${palette.tint}; border-radius: 10px; display: flex; align-items: center; justify-content: space-between; gap: 10px; pointer-events: none; user-select: none;`,
      },
      duoInner,
    );
  }

  const inner = [
    `<span data-xiumi-decor="true" aria-hidden="true" style="display: inline-flex; align-items: center; gap: 6px;">`,
    renderXiumiSticker(s0, presetKey, 40),
    buildSparkleFlakeSvg(presetKey, 18),
    `</span>`,
    `<span data-xiumi-decor="true" aria-hidden="true" style="display: inline-flex; align-items: center; gap: 8px;">`,
    renderXiumiSticker(s1, presetKey, 38),
    `</span>`,
    `<span data-xiumi-decor="true" aria-hidden="true" style="display: inline-flex; align-items: center; gap: 6px;">`,
    buildSparkleFlakeSvg(presetKey, 16),
    renderXiumiSticker(s2, presetKey, 40),
    `</span>`,
  ].join('');
  return importSvgFragment(
    root,
    'section',
    {
      'data-xiumi-decor': 'true',
      'data-xiumi-comp': 'hero-pictorial',
      'aria-hidden': 'true',
      contenteditable: 'false',
      style: `margin: 0 0 14px 0; padding: 8px 14px 6px 14px; background-color: ${palette.tint}; border-top: 1px dashed ${palette.secondary}; border-bottom: 1px dashed ${palette.secondary}; border-radius: 12px; display: flex; align-items: center; justify-content: space-between; pointer-events: none; user-select: none;`,
    },
    inner,
  );
}

function buildH2PictorialDecor(
  root: Document,
  presetKey: XiumiPresetKey,
  h2Index: number,
  decor: ResolvedXiumiDecor,
): HTMLElement | null {
  if (decor.sectionMode === 'none') return null;
  if (decor.sectionMode === 'watermark_only') {
    return importSvgFragment(
      root,
      'span',
      {
        'data-xiumi-decor': 'true',
        'data-xiumi-role': 'h2-pictorial',
        'aria-hidden': 'true',
        contenteditable: 'false',
        style: 'display: flex; align-items: center; justify-content: flex-start; gap: 6px; margin-bottom: 6px; pointer-events: none; user-select: none;',
      },
      buildPartWatermarkSvg(h2Index, presetKey, 20),
    );
  }
  const chosenId = decor.stickers[(h2Index - 1) % decor.stickers.length] ?? 'book';
  const badgeSvg = renderXiumiSticker(chosenId, presetKey, 34);
  const leftCluster = [
    `<span data-xiumi-decor="true" aria-hidden="true" style="display: inline-flex; align-items: center; gap: 6px;">`,
    badgeSvg,
    buildPartWatermarkSvg(h2Index, presetKey, 20),
    `</span>`,
  ].join('');
  const inner = decor.sectionMode === 'badge_left'
    ? leftCluster
    : `${leftCluster}${buildSparkleFlakeSvg(presetKey, 18)}`;
  return importSvgFragment(
    root,
    'span',
    {
      'data-xiumi-decor': 'true',
      'data-xiumi-role': 'h2-pictorial',
      'aria-hidden': 'true',
      contenteditable: 'false',
      style: 'display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 6px; pointer-events: none; user-select: none;',
    },
    inner,
  );
}

function buildQuotePictorialDecor(
  root: Document,
  presetKey: XiumiPresetKey,
  kind: 'open' | 'close',
  decor: ResolvedXiumiDecor,
): HTMLElement {
  const accentId = decor.stickers[1] ?? 'teacup';
  const inner = kind === 'open'
    ? `${buildQuoteMarkSvg('open', presetKey, 24)}${buildSparkleFlakeSvg(presetKey, 16)}`
    : `${renderXiumiSticker(accentId, presetKey, 26)}${buildQuoteMarkSvg('close', presetKey, 24)}`;
  return importSvgFragment(
    root,
    'span',
    {
      'data-xiumi-decor': 'true',
      'data-xiumi-role': `quote-${kind}`,
      'aria-hidden': 'true',
      contenteditable: 'false',
      style: `display: flex; align-items: center; justify-content: space-between; ${kind === 'open' ? 'margin-bottom: 4px;' : 'margin-top: 4px;'} pointer-events: none; user-select: none;`,
    },
    inner,
  );
}

function buildDividerPictorialDecor(
  root: Document,
  presetKey: XiumiPresetKey,
  decor: ResolvedXiumiDecor,
): HTMLElement {
  const centerId = decor.stickers[2] ?? 'teacup';
  const inner = [
    buildSparkleFlakeSvg(presetKey, 16),
    renderXiumiSticker(centerId, presetKey, 30),
    buildSparkleFlakeSvg(presetKey, 16),
  ].join('');
  return importSvgFragment(
    root,
    'span',
    {
      'data-xiumi-decor': 'true',
      'data-xiumi-role': 'divider-ornament',
      'aria-hidden': 'true',
      contenteditable: 'false',
      style: 'display: flex; align-items: center; justify-content: center; gap: 8px; margin-bottom: 6px; pointer-events: none; user-select: none;',
    },
    inner,
  );
}

interface PopulateBlockContext {
  root: Document;
  node: HTMLElement;
  tag: string;
  blockText: string;
  preset: ReturnType<typeof presetStyles> | undefined;
  h2Index: number;
  isFirstQuote: boolean;
  isLastQuote: boolean;
  decor: ResolvedXiumiDecor;
}

function populatePresetH2Node(
  ctx: PopulateBlockContext,
  preset: ReturnType<typeof presetStyles>,
  inlineStyles: { strong: string; em: string; code: string },
): void {
  const h2Decor = buildH2PictorialDecor(ctx.root, preset.key, ctx.h2Index, ctx.decor);
  if (h2Decor) ctx.node.append(h2Decor);
  const highlightSpan = ctx.root.createElement('span');
  highlightSpan.setAttribute(
    'style',
    `display: inline-flex; align-items: center; line-height: 1.4; padding: 4px 12px; border-radius: 999px; background-color: ${preset.highlightBg};`,
  );
  appendInlineMarkdown(ctx.root, highlightSpan, ctx.blockText, inlineStyles);
  ctx.node.append(highlightSpan);
}

function populatePresetQuoteNode(
  ctx: PopulateBlockContext,
  preset: ReturnType<typeof presetStyles>,
  inlineStyles: { strong: string; em: string; code: string },
): void {
  if (ctx.decor.quoteDecor && ctx.isFirstQuote) {
    ctx.node.append(buildQuotePictorialDecor(ctx.root, preset.key, 'open', ctx.decor));
  }
  appendInlineMarkdown(ctx.root, ctx.node, ctx.blockText, inlineStyles);
  if (ctx.decor.quoteDecor && ctx.isLastQuote) {
    ctx.node.append(buildQuotePictorialDecor(ctx.root, preset.key, 'close', ctx.decor));
  }
}

function populateBlockNode(ctx: PopulateBlockContext): void {
  const { root, node, tag, blockText, preset, decor } = ctx;
  if (!preset) {
    appendInlineMarkdown(root, node, blockText);
    return;
  }
  const strongStyle = tag === 'p' ? preset.strongBody : preset.strongClean;
  const inlineStyles = { strong: strongStyle, em: preset.em, code: preset.code };

  if (tag === 'h2') {
    populatePresetH2Node(ctx, preset, inlineStyles);
    return;
  }
  if (tag === 'blockquote') {
    populatePresetQuoteNode(ctx, preset, inlineStyles);
    return;
  }
  if (tag === 'p' && DIVIDER_LINE_RE.test(blockText.trim())) {
    if (decor.sectionMode !== 'none') node.append(buildDividerPictorialDecor(root, preset.key, decor));
    appendInlineMarkdown(root, node, blockText, inlineStyles);
    return;
  }
  if (tag === 'li') {
    const seal = root.createElement('span');
    seal.setAttribute('data-xiumi-decor', 'true');
    seal.setAttribute('aria-hidden', 'true');
    seal.setAttribute('contenteditable', 'false');
    seal.setAttribute('style', `display:inline-block;width:5px;height:5px;background-color:${preset.primary};margin-right:12px;vertical-align:middle;`);
    node.append(seal);
  }
  appendInlineMarkdown(root, node, blockText, inlineStyles);
}

const H2_CONFLICT_STYLE_PROPS = [
  'background', 'background-color', 'background-image',
  'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
  'border', 'border-width', 'border-style', 'border-color',
  'border-top', 'border-top-width', 'border-top-style', 'border-top-color',
  'border-right', 'border-right-width', 'border-right-style', 'border-right-color',
  'border-bottom', 'border-bottom-width', 'border-bottom-style', 'border-bottom-color',
  'border-left', 'border-left-width', 'border-left-style', 'border-left-color',
  'border-radius', 'border-top-left-radius', 'border-top-right-radius',
  'border-bottom-right-radius', 'border-bottom-left-radius',
  'height', 'min-height', 'width', 'max-width',
];

function sanitizePresetH2Container(node: HTMLElement): void {
  if (!hasVisibleBorder(node, 'right')) {
    for (const prop of H2_CONFLICT_STYLE_PROPS) {
      node.style.removeProperty(prop);
    }
  }
  node.style.setProperty('display', 'block');
  node.style.setProperty('line-height', '1.42');
}

function syncH2PictorialAlignment(renderedNodes: HTMLElement[]): void {
  for (const node of renderedNodes) {
    if (node.tagName !== 'H2') continue;
    const decor = node.querySelector<HTMLElement>('[data-xiumi-role="h2-pictorial"]');
    if (!decor) continue;
    const isCentered = node.style.getPropertyValue('text-align').trim() === 'center';
    decor.style.setProperty('justify-content', isCentered ? 'center' : 'space-between');
    decor.style.setProperty('gap', isCentered ? '10px' : '8px');
  }
}

function isContentCandidate(el: Element): boolean {
  return !el.hasAttribute('data-xiumi-decor') && !el.closest('[data-xiumi-decor="true"]') && !el.closest('figure[data-xiumi-figure="true"]');
}

function buildXiumiFigure(
  root: Document,
  src: string,
  caption: string,
  mutedInk: string,
  afterBlockId?: string,
  imageId?: string
): HTMLElement {
  const figure = root.createElement('figure');
  figure.setAttribute('data-xiumi-figure', 'true');
  if (afterBlockId) figure.setAttribute('data-after-block', afterBlockId);
  if (imageId) figure.setAttribute('data-image-id', imageId);
  figure.setAttribute('style', 'margin: 22px 0; text-align: center;');
  const img = root.createElement('img');
  img.setAttribute('src', src);
  img.setAttribute('alt', caption);
  img.setAttribute('loading', 'lazy');
  img.setAttribute('style', 'display: block; width: 100%; max-width: 100%; height: auto; border-radius: 8px; margin: 0 auto;');
  const figcaption = root.createElement('figcaption');
  figcaption.setAttribute('data-xiumi-caption', 'true');
  figcaption.setAttribute('style', `margin-top: 8px; font-size: 13px; line-height: 1.5; color: ${mutedInk}; text-align: center;`);
  figcaption.textContent = `▲ ${caption}`;
  figure.append(img, figcaption);
  return figure;
}

interface ResolvedFigureSlot {
  afterIndex: number;
  afterBlockId: string;
  src: string;
  caption: string;
  imageId?: string;
}

function extractStandaloneLlmImages(source: Element): { src: string; alt: string }[] {
  return [...source.querySelectorAll<HTMLElement>('figure:not([data-editorial-block]), img:not([data-editorial-block])')]
    .filter(el => !el.closest('[data-editorial-block]') && !el.closest('figure[data-xiumi-figure="true"]') && !el.closest('[data-xiumi-decor="true"]'))
    .map(el => {
      const img = el.tagName === 'IMG' ? el : el.querySelector('img');
      const src = img?.getAttribute('src') ?? '';
      const alt = img?.getAttribute('alt') ?? el.querySelector('figcaption')?.textContent ?? '';
      return { src, alt: alt.replace(/^▲\s*/, '').trim() };
    })
    .filter(item => Boolean(item.src) && safeImageSource(item.src));
}

function mapExistingFigureSlots(
  existingFigures: HTMLElement[],
  document: PublicDocument,
  effectivePresetKey: XiumiPresetKey,
  recolorOnly: boolean,
  firstSlotAfter: number,
  fallbackSecondSlot: number,
  blockIdForIndex: (idx: number) => string,
): ResolvedFigureSlot[] {
  return existingFigures.slice(0, 6).map((fig, idx) => {
    const img = fig.querySelector('img');
    const oldSrc = img?.getAttribute('src') ?? '';
    const cap = (fig.querySelector('figcaption')?.textContent ?? img?.getAttribute('alt') ?? document.title).replace(/^▲\s*/, '').trim();
    const storedAfterId = fig.getAttribute('data-after-block');
    const imageId = fig.getAttribute('data-image-id') ?? undefined;
    let afterIndex = idx === 0 ? firstSlotAfter : fallbackSecondSlot;
    if (storedAfterId === 'title') {
      afterIndex = -1;
    } else if (storedAfterId) {
      const foundIdx = document.blocks.findIndex(b => b.id === storedAfterId);
      if (foundIdx >= 0) afterIndex = foundIdx;
    }
    const isGenerated = !imageId && /^data:image\/png;base64,/i.test(oldSrc);
    let src = generateXiumiIllustrationDataUrl({ title: document.title, caption: cap, preset: effectivePresetKey, index: idx });
    if ((!recolorOnly || !isGenerated) && safeImageSource(oldSrc)) {
      src = oldSrc;
    }
    return { afterIndex, afterBlockId: blockIdForIndex(afterIndex), src, caption: cap, imageId };
  });
}

function pickFigureImageSrc(
  llmSrc: string | undefined,
  title: string,
  caption: string,
  preset: XiumiPresetKey,
  index: number,
): string {
  if (llmSrc && safeImageSource(llmSrc)) return llmSrc;
  return generateXiumiIllustrationDataUrl({ title, caption, preset, index });
}

function resolveDefaultFigureSlots(
  document: PublicDocument,
  options: NormalizeXiumiOptions | undefined,
  llmImages: { src: string; alt: string }[],
  defaultCaptions: string[],
  effectivePresetKey: XiumiPresetKey,
  firstSlotAfter: number,
  secondSlotAfter: number,
  blockIdForIndex: (idx: number) => string,
): ResolvedFigureSlot[] {
  const slots: ResolvedFigureSlot[] = [];
  const cap0 = options?.imageCaptions?.[0] || llmImages[0]?.alt || defaultCaptions[0] || document.title;
  const src0 = pickFigureImageSrc(llmImages[0]?.src, document.title, cap0, effectivePresetKey, 0);
  slots.push({ afterIndex: firstSlotAfter, afterBlockId: blockIdForIndex(firstSlotAfter), src: src0, caption: cap0 });
  const hasSecondSlot = Boolean(options?.imageCaptions?.[1] || defaultCaptions[1] || llmImages[1]);
  if (secondSlotAfter >= 0 && hasSecondSlot) {
    const cap1 = options?.imageCaptions?.[1] || llmImages[1]?.alt || defaultCaptions[1] || document.title;
    const src1 = pickFigureImageSrc(llmImages[1]?.src, document.title, cap1, effectivePresetKey, 1);
    slots.push({ afterIndex: secondSlotAfter, afterBlockId: blockIdForIndex(secondSlotAfter), src: src1, caption: cap1 });
  }
  return slots;
}

function shouldIncludeFigureSlots(
  options: NormalizeXiumiOptions | undefined,
  existingFigures: HTMLElement[],
  llmImages: { src: string; alt: string }[],
): boolean {
  if (options?.includeImages === 'remove') return false;
  return (
    options?.includeImages === true ||
    Boolean(options?.customImages?.length) ||
    Boolean(options?.figurePlacements?.length) ||
    existingFigures.length > 0 ||
    llmImages.length > 0
  );
}

function mapExplicitFigurePlacements(
  placements: XiumiFigurePlacement[],
  document: PublicDocument,
  firstSlotAfter: number,
  blockIdForIndex: (idx: number) => string,
): ResolvedFigureSlot[] {
  return placements
    .filter(p => safeImageSource(p.src))
    .map(placement => {
      const idx = placement.afterBlockId === 'title' ? -1 : document.blocks.findIndex(b => b.id === placement.afterBlockId);
      const afterIndex = placement.afterBlockId === 'title' || idx >= 0 ? idx : firstSlotAfter;
      return {
        afterIndex,
        afterBlockId: blockIdForIndex(afterIndex),
        src: placement.src,
        caption: placement.caption || document.title,
        imageId: placement.imageId,
      };
    });
}

function resolveAllFigureSlots(
  document: PublicDocument,
  options: NormalizeXiumiOptions | undefined,
  existingFigures: HTMLElement[],
  llmImages: { src: string; alt: string }[],
  effectivePresetKey: XiumiPresetKey,
  recolorOnly: boolean,
): ResolvedFigureSlot[] {
  if (!shouldIncludeFigureSlots(options, existingFigures, llmImages) || document.blocks.length === 0) return [];

  const firstSlotAfter = Math.min(Math.max(0, document.blocks.findIndex(b => b.kind === 'paragraph')), document.blocks.length - 1);
  const secondSlotAfter = document.blocks.length >= 6 ? Math.max(firstSlotAfter + 2, Math.floor(document.blocks.length / 2)) : -1;
  const fallbackSecondSlot = secondSlotAfter >= 0 ? secondSlotAfter : firstSlotAfter;
  const blockIdForIndex = (idx: number) => (idx < 0 ? 'title' : document.blocks[idx]?.id ?? 'title');

  if (options?.figurePlacements !== undefined) {
    return mapExplicitFigurePlacements(options.figurePlacements, document, firstSlotAfter, blockIdForIndex);
  }
  if (options?.customImages?.length) {
    return options.customImages
      .filter(c => safeImageSource(c.src))
      .map((custom, idx) => {
        const afterIndex = idx === 0 ? firstSlotAfter : fallbackSecondSlot;
        return { afterIndex, afterBlockId: blockIdForIndex(afterIndex), src: custom.src, caption: custom.caption || document.title };
      });
  }
  if (existingFigures.length > 0) {
    return mapExistingFigureSlots(existingFigures, document, effectivePresetKey, recolorOnly, firstSlotAfter, fallbackSecondSlot, blockIdForIndex);
  }
  const defaultCaptions = document.blocks.filter(b => b.kind === 'heading').map(b => cleanBlockLine(b.text).trim()).filter(Boolean);
  return resolveDefaultFigureSlots(document, options, llmImages, defaultCaptions, effectivePresetKey, firstSlotAfter, secondSlotAfter, blockIdForIndex);
}

function computeBlockquoteBaseStyle(
  preset: ReturnType<typeof presetStyles>,
  isFirstQuote: boolean,
  isLastQuote: boolean,
): string {
  let borderRadius = '0';
  let margin = '0';
  let padding = '6px 20px';
  if (isFirstQuote && isLastQuote) {
    borderRadius = '8px';
    margin = '20px 0';
    padding = '16px 20px';
  } else if (isFirstQuote) {
    borderRadius = '8px 8px 0 0';
    margin = '20px 0 0 0';
    padding = '16px 20px 6px 20px';
  } else if (isLastQuote) {
    borderRadius = '0 0 8px 8px';
    margin = '0 0 20px 0';
    padding = '6px 20px 16px 20px';
  }
  const topRule = isFirstQuote ? `border-top: 1px dashed ${preset.ruleColor}; ` : '';
  const bottomRule = isLastQuote ? `border-bottom: 1px dashed ${preset.ruleColor}; ` : '';
  return `font-family: ${SERIF_STACK}; margin: ${margin}; padding: ${padding}; background-color: ${preset.surfaceBg}; ${topRule}${bottomRule}border-radius: ${borderRadius}; color: ${preset.mutedInk}; font-size: 15px; line-height: 1.85; letter-spacing: 0.6px; text-wrap: pretty;`;
}

function computePresetBlockBaseStyle(
  preset: ReturnType<typeof presetStyles>,
  tag: string,
  blockText: string,
  prevKind: ContentBlock['kind'] | undefined,
  nextKind: ContentBlock['kind'] | undefined,
  isTrailing: boolean,
): string {
  if (tag === 'h2') return preset.h2;
  if (tag === 'h3') return preset.h3;
  if (tag === 'li') {
    const first = prevKind !== 'list';
    const last = nextKind !== 'list';
    let margin = '4px 0';
    if (first && last) margin = '12px 0';
    else if (first) margin = '12px 0 4px 0';
    else if (last) margin = '4px 0 12px 0';
    return `list-style: none; margin: ${margin}; padding: 2px 0; background-color: transparent; line-height: 1.85; font-size: 15px; letter-spacing: 0.6px; color: #292524; text-wrap: pretty;`;
  }
  if (tag === 'blockquote') {
    return computeBlockquoteBaseStyle(preset, prevKind !== 'quote', nextKind !== 'quote');
  }
  if (tag === 'p') {
    const trimmed = blockText.trim();
    if (DIVIDER_LINE_RE.test(trimmed)) return preset.divider;
    if (isBylineText(trimmed, isTrailing)) return preset.byline;
    return preset.p;
  }
  return '';
}

function copyBlockCandidateStyles(
  match: HTMLElement | undefined,
  prevMatch: HTMLElement | undefined,
  node: HTMLElement,
  tag: string,
  hasPreset: boolean,
  forcePreset: boolean,
  recolorOnly: boolean,
): void {
  if (forcePreset && !recolorOnly) return;
  const stripStripe = hasPreset && (tag === 'h1' || tag === 'h2' || tag === 'h3');
  if (prevMatch && (recolorOnly || !match?.hasAttribute('style'))) {
    copyStyle(prevMatch, node, stripStripe);
  }
  if (match && (match.tagName === 'SECTION' || match.tagName === 'DIV')) {
    const inner = match.querySelector('h1,h2,h3,p,blockquote,li');
    if (inner) copyStyle(inner, node, stripStripe);
  }
  copyStyle(match, node, stripStripe);
}

function buildNormalizedTitleNode(
  root: Document,
  documentTitle: string,
  candidates: HTMLElement[],
  prevCandidates: HTMLElement[],
  preset: ReturnType<typeof presetStyles> | undefined,
  forcePreset: boolean,
  recolorOnly: boolean,
): HTMLElement {
  const titleMatch =
    candidates.find(element => element.getAttribute('data-editorial-block') === 'title') ??
    candidates.find(element => /^H[1-6]$/.test(element.tagName) && normalized(element.textContent ?? '') === normalized(documentTitle)) ??
    candidates.find(element => element.tagName === 'H1');
  const prevTitleMatch =
    prevCandidates.find(element => element.getAttribute('data-editorial-block') === 'title') ??
    prevCandidates.find(element => element.tagName === 'H1');
  const title = root.createElement('h1');
  if (preset) applyStyleText(title, preset.h1);
  if (!forcePreset || recolorOnly) {
    const hasPreset = Boolean(preset);
    if (prevTitleMatch) copyStyle(prevTitleMatch, title, hasPreset);
    copyStyle(titleMatch, title, hasPreset);
  }
  if (recolorOnly && preset) recolorElement(title, 'h1', documentTitle, preset);
  title.textContent = documentTitle;
  return title;
}

function stripDisallowedTags(root: Document): number {
  let removed = 0;
  for (const element of [...root.querySelectorAll('*')]) {
    const upperTag = element.tagName.toUpperCase();
    if (['HTML', 'HEAD', 'BODY'].includes(upperTag)) continue;
    if (!TAGS.has(upperTag)) {
      element.replaceWith(...element.childNodes);
      removed++;
    }
  }
  return removed;
}

function resolveOptionPresetKey(options: NormalizeXiumiOptions | undefined, docTitle: string): XiumiPresetKey | undefined {
  if (!options?.preset) return undefined;
  return typeof options.preset === 'string'
    ? resolveXiumiPreset(options.preset, `${options.instruction ?? ''} ${docTitle}`)
    : 'editorial';
}

function findMatchingCandidate(candidates: HTMLElement[], block: ContentBlock): HTMLElement | undefined {
  return (
    candidates.find(element => element.getAttribute('data-editorial-block') === block.id) ??
    candidates.find(element => normalized(element.textContent ?? '') === normalized(block.text))
  );
}

function appendFiguresAfterIndex(
  root: Document,
  output: HTMLElement,
  figureSlots: ResolvedFigureSlot[],
  index: number,
  mutedInk: string,
): void {
  for (const slot of figureSlots) {
    if (slot.afterIndex === index) {
      output.append(buildXiumiFigure(root, slot.src, slot.caption, mutedInk, slot.afterBlockId, slot.imageId));
    }
  }
}

function renderNormalizedBlocks(
  root: Document,
  output: HTMLElement,
  document: PublicDocument,
  candidates: HTMLElement[],
  prevCandidates: HTMLElement[],
  figureSlots: ResolvedFigureSlot[],
  preset: ReturnType<typeof presetStyles> | undefined,
  forcePreset: boolean,
  recolorOnly: boolean,
  decor: ResolvedXiumiDecor,
): { renderedNodes: HTMLElement[]; blockRepairs: number } {
  const renderedNodes: HTMLElement[] = [];
  const hasPreset = Boolean(preset);
  const mutedInk = preset?.mutedInk ?? '#66615b';
  let blockRepairs = 0;
  let h2Count = 0;
  for (let i = 0; i < document.blocks.length; i++) {
    const block = document.blocks[i];
    const prevKind = document.blocks[i - 1]?.kind;
    const nextKind = document.blocks[i + 1]?.kind;
    const match = findMatchingCandidate(candidates, block);
    const prevMatch = prevCandidates.find(element => element.getAttribute('data-editorial-block') === block.id);
    const tag = blockTag(block);
    if (tag === 'h2') h2Count++;
    const node = root.createElement(tag);
    if (!match || match.tagName !== node.tagName) blockRepairs++;
    if (preset) {
      const baseStyle = computePresetBlockBaseStyle(preset, tag, block.text, prevKind, nextKind, i >= document.blocks.length - 2);
      if (baseStyle) applyStyleText(node, baseStyle);
    }
    copyBlockCandidateStyles(match, prevMatch, node, tag, hasPreset, forcePreset, recolorOnly);
    if (preset && tag === 'h2') sanitizePresetH2Container(node);
    if (recolorOnly && preset) recolorElement(node, tag, block.text, preset);
    populateBlockNode({
      root,
      node,
      tag,
      blockText: block.text,
      preset,
      h2Index: h2Count,
      isFirstQuote: prevKind !== 'quote',
      isLastQuote: nextKind !== 'quote',
      decor,
    });
    node.setAttribute('data-editorial-block', block.id);
    renderedNodes.push(node);
    output.append(node);
    appendFiguresAfterIndex(root, output, figureSlots, i, mutedInk);
  }
  return { renderedNodes, blockRepairs };
}

function collectExistingFigures(source: Element, prevSource: Element | undefined): HTMLElement[] {
  const sourceFigures = [...source.querySelectorAll<HTMLElement>('figure[data-xiumi-figure="true"]')];
  if (sourceFigures.length > 0) return sourceFigures;
  if (prevSource) return [...prevSource.querySelectorAll<HTMLElement>('figure[data-xiumi-figure="true"]')];
  return [];
}

function createNormalizedArticleShell(
  root: Document,
  presetKey: XiumiPresetKey | undefined,
  preset: ReturnType<typeof presetStyles> | undefined,
  source: Element,
  prevSource: Element | undefined,
  forcePreset: boolean,
  recolorOnly: boolean,
  decor: ResolvedXiumiDecor,
): HTMLElement {
  const output = root.createElement('article');
  output.setAttribute('data-layout', 'free-html');
  output.setAttribute('data-hero-mode', decor.heroMode);
  output.setAttribute('data-section-mode', decor.sectionMode);
  output.setAttribute('data-stickers', decor.stickers.join(','));
  if (!decor.quoteDecor) output.setAttribute('data-quote-decor', 'false');
  if (presetKey) output.setAttribute('class', `xiumi-preset-${presetKey}`);
  if (preset) applyStyleText(output, preset.article);
  const hasPreset = Boolean(preset);
  if ((!forcePreset || recolorOnly) && prevSource instanceof HTMLElement) copyStyle(prevSource, output, hasPreset);
  if ((!forcePreset || recolorOnly) && source instanceof HTMLElement) copyStyle(source, output, hasPreset);
  if (preset) {
    const heroStage = buildHeroPictorialStage(root, preset.key, decor);
    if (heroStage) output.append(heroStage);
  }
  return output;
}

function verifyNormalizedHtmlRetention(resultHtml: string, document: PublicDocument): number {
  const violations = xiumiViolations(resultHtml);
  if (violations.length) throw new Error('invalid_layout:' + violations.join(','));
  const checkDoc = new DOMParser().parseFromString(resultHtml, 'text/html');
  for (const fig of checkDoc.querySelectorAll('figure[data-xiumi-figure="true"], [data-xiumi-decor="true"]')) fig.remove();
  const contentRetention = retention(originalText(document), checkDoc.body.textContent ?? '');
  if (contentRetention !== 1) throw new Error('layout_content_mismatch');
  return contentRetention;
}

function extractSourceRootElement(doc: Document | undefined): Element | undefined {
  if (!doc) return undefined;
  return doc.querySelector('article') ?? doc.body.firstElementChild ?? doc.body;
}

function collectCandidateElements(source: Element | undefined): HTMLElement[] {
  if (!source) return [];
  return [...source.querySelectorAll<HTMLElement>('*')].filter(isContentCandidate);
}

function prepareNormalizationSources(html: string, options?: NormalizeXiumiOptions) {
  const root = new DOMParser().parseFromString(safeArticleHtml(html), 'text/html');
  const source = extractSourceRootElement(root) ?? root.body;
  const candidates = collectCandidateElements(source);
  const prevRoot = options?.previousHtml
    ? new DOMParser().parseFromString(safeArticleHtml(options.previousHtml), 'text/html')
    : undefined;
  const prevSource = extractSourceRootElement(prevRoot);
  const prevCandidates = collectCandidateElements(prevSource);
  const hasExistingStyledContent =
    candidates.some(el => el.hasAttribute('style')) || prevCandidates.some(el => el.hasAttribute('style'));
  return { root, source, candidates, prevSource, prevCandidates, hasExistingStyledContent };
}

function isTablePipeRow(text: string): boolean {
  const t = text.trim();
  return t.startsWith('|') && t.endsWith('|') && t.length >= 3;
}

function isTableSepRow(text: string): boolean {
  return /^\|(?:\s*:?-+:?\s*\|)+\s*$/.test(text.trim());
}

function splitTableCells(text: string): string[] {
  return text
    .trim()
    .slice(1, -1)
    .split('|')
    .map(c => c.trim());
}

function buildBlueprintFigureNode(
  root: Document,
  slot: ResolvedFigureSlot,
  mutedInk: string,
): HTMLElement {
  return buildXiumiFigure(root, slot.src, slot.caption, mutedInk, slot.afterBlockId, slot.imageId);
}

function populateBlueprintH2Node(
  root: Document,
  node: HTMLElement,
  blockText: string,
  h2Index: number,
  resolved: ResolvedLayoutBlueprint,
  bpStyles: ReturnType<typeof buildBlueprintStyles>,
  decor: ResolvedXiumiDecor,
  inlineStyles: { strong: string; em: string; code: string },
): void {
  const { sectionHeader, palette, chapterCards, sectionHeaderMode, artAssets } = resolved;
  if (chapterCards) {
    if (sectionHeaderMode === 'brush_overlay' && artAssets?.section?.src) {
      const overlayInk = (artAssets.section.centerLuminance ?? 0.35) >= 0.52 ? palette.primary : '#ffffff';
      const fitsDefault = fitsSingleCenteredLine(blockText, { fontSizePx: 16.5, letterSpacingPx: 0.8, containerWidthPx: 276 });
      node.style.setProperty('margin', '-40px 14px 14px 14px');
      node.style.setProperty('padding', '6px 16px');
      node.style.setProperty('color', overlayInk);
      if (!fitsDefault) {
        const fitsCompact = fitsSingleCenteredLine(blockText, { fontSizePx: 14.5, letterSpacingPx: 0.4, containerWidthPx: 292 });
        node.style.setProperty('font-size', '14.5px');
        node.style.setProperty('letter-spacing', '0.4px');
        node.style.setProperty('text-align', fitsCompact ? 'center' : 'start');
      } else {
        node.style.setProperty('text-align', 'center');
      }
      appendInlineMarkdown(root, node, blockText, { ...inlineStyles, strong: `font-weight: 700; color: ${overlayInk};` });
    } else {
      const fitsNormal = fitsSingleCenteredLine(blockText, { fontSizePx: 16, letterSpacingPx: 1, containerWidthPx: 276 });
      const fitsCompact = fitsNormal || fitsSingleCenteredLine(blockText, { fontSizePx: 14.5, letterSpacingPx: 0.4, containerWidthPx: 292 });
      const fontSize = fitsNormal ? '16px' : '14.5px';
      const letterSpacing = fitsNormal ? '1px' : '0.4px';
      const padding = fitsNormal ? '6px 22px' : '6px 14px';
      const radius = fitsCompact ? '999px' : '10px';
      const capsuleAlign = fitsCompact ? 'center' : 'start';
      if (!fitsCompact) node.style.setProperty('text-align', 'start');
      const capsule = root.createElement('span');
      capsule.setAttribute(
        'style',
        `display: inline-block; padding: ${padding}; border-radius: ${radius}; background-color: ${bpStyles.capsuleBg}; color: ${bpStyles.capsuleInk}; font-size: ${fontSize}; line-height: 1.4; font-weight: 700; letter-spacing: ${letterSpacing}; text-align: ${capsuleAlign};`,
      );
      appendInlineMarkdown(root, capsule, blockText, { ...inlineStyles, strong: `font-weight: 700; color: ${bpStyles.capsuleInk};` });
      node.append(capsule);
    }
    if (sectionHeader.customStyle) {
      applyStyleText(node, sectionHeader.customStyle);
    }
    return;
  }

  if (
    node.style.getPropertyValue('text-align').trim() === 'center' &&
    !fitsSingleCenteredLine(blockText, { fontSizePx: 16.5, letterSpacingPx: 0.8, containerWidthPx: 292 })
  ) {
    node.style.setProperty('text-align', 'start');
  }

  const h2Layout = sectionHeader.layout;
  const numStr = formatSectionNumber(h2Index, sectionHeader.numbering, blockText);
  const kickerLabel = [sectionHeader.kickerPrefix, numStr].filter(Boolean).join(' · ');

  if (decor.sectionMode !== 'none') {
    const h2Decor = buildH2PictorialDecor(root, bpStyles.key, h2Index, decor);
    if (h2Decor) node.append(h2Decor);
  }

  const makeDecorTextSpan = (text: string, style: string) => {
    const span = root.createElement('span');
    span.setAttribute('data-xiumi-decor', 'true');
    span.setAttribute('aria-hidden', 'true');
    span.setAttribute('contenteditable', 'false');
    span.setAttribute('style', style);
    span.textContent = text;
    return span;
  };

  if (h2Layout === 'stacked_center') {
    if (sectionHeader.ornamentSvg) {
      node.append(
        importSvgFragment(
          root,
          'span',
          {
            'data-xiumi-decor': 'true',
            'data-xiumi-role': 'blueprint-h2-ornament-wrap',
            'aria-hidden': 'true',
            contenteditable: 'false',
            style: 'display: flex; align-items: center; justify-content: center; margin-bottom: 6px; pointer-events: none; user-select: none;',
          },
          sectionHeader.ornamentSvg,
        ),
      );
    }
    if (kickerLabel) {
      node.append(
        makeDecorTextSpan(
          kickerLabel,
          `display: block; margin-bottom: 4px; font-size: 11px; letter-spacing: 2px; color: ${palette.accent}; font-weight: 600;`,
        ),
      );
    }
    node.append(makeDecorTextSpan('·', `color: ${palette.accent}; font-weight: 400; margin: 0 8px;`));
    appendInlineMarkdown(root, node, blockText, inlineStyles);
    node.append(makeDecorTextSpan('·', `color: ${palette.accent}; font-weight: 400; margin: 0 8px;`));
  } else if (h2Layout === 'stacked_left') {
    if (sectionHeader.ornamentSvg || kickerLabel) {
      const topRow = root.createElement('span');
      topRow.setAttribute('data-xiumi-decor', 'true');
      topRow.setAttribute('aria-hidden', 'true');
      topRow.setAttribute('contenteditable', 'false');
      topRow.setAttribute('style', 'display: flex; align-items: center; gap: 8px; margin-bottom: 5px; pointer-events: none; user-select: none;');
      if (sectionHeader.ornamentSvg) {
        topRow.append(
          importSvgFragment(
            root,
            'span',
            { 'data-xiumi-decor': 'true', 'aria-hidden': 'true', style: 'display: inline-flex; align-items: center;' },
            sectionHeader.ornamentSvg,
          ),
        );
      }
      if (kickerLabel) {
        topRow.append(
          makeDecorTextSpan(
            kickerLabel,
            `font-size: 11.5px; letter-spacing: 1.8px; color: ${palette.accent}; font-weight: 600;`,
          ),
        );
      }
      node.append(topRow);
    }
    appendInlineMarkdown(root, node, blockText, inlineStyles);
  } else if (h2Layout === 'split_rule') {
    if (sectionHeader.ornamentSvg) {
      node.append(
        importSvgFragment(
          root,
          'span',
          {
            'data-xiumi-decor': 'true',
            'data-xiumi-role': 'blueprint-h2-ornament-wrap',
            'aria-hidden': 'true',
            contenteditable: 'false',
            style: 'display: flex; align-items: center; justify-content: center; margin-bottom: 6px; pointer-events: none; user-select: none;',
          },
          sectionHeader.ornamentSvg,
        ),
      );
    }
    if (kickerLabel) {
      node.append(
        makeDecorTextSpan(
          kickerLabel,
          `display: block; margin-bottom: 4px; font-size: 11px; letter-spacing: 2px; color: ${palette.accent}; font-weight: 600; text-align: center;`,
        ),
      );
    }
    const row = root.createElement('span');
    row.setAttribute('style', 'display: flex; align-items: center; justify-content: center; gap: 12px;');
    const ruleCss = `display: inline-block; flex-grow: 1; max-width: 56px; border-top: 1px solid ${palette.ruleColor};`;
    row.append(makeDecorTextSpan('', ruleCss));
    const titleSpan = root.createElement('span');
    titleSpan.setAttribute('style', 'display: inline-block; line-height: 1.4;');
    appendInlineMarkdown(root, titleSpan, blockText, inlineStyles);
    row.append(titleSpan);
    row.append(makeDecorTextSpan('', ruleCss));
    node.append(row);
  } else if (h2Layout === 'boxed_minimal') {
    const box = root.createElement('span');
    box.setAttribute(
      'style',
      `display: inline-flex; align-items: center; gap: 8px; padding: 6px 16px; border: 1px solid ${palette.ruleColor}; background-color: ${palette.surfaceBg}; border-radius: 6px; line-height: 1.4;`,
    );
    if (sectionHeader.ornamentSvg) {
      box.append(
        importSvgFragment(
          root,
          'span',
          { 'data-xiumi-decor': 'true', 'aria-hidden': 'true', contenteditable: 'false', style: 'display: inline-flex; align-items: center;' },
          sectionHeader.ornamentSvg,
        ),
      );
    }
    if (kickerLabel) {
      box.append(
        makeDecorTextSpan(
          kickerLabel,
          `font-size: 11.5px; letter-spacing: 1px; color: ${palette.accent}; font-weight: 700;`,
        ),
      );
    }
    appendInlineMarkdown(root, box, blockText, inlineStyles);
    node.append(box);
  } else {
    if (sectionHeader.ornamentSvg) {
      node.append(
        importSvgFragment(
          root,
          'span',
          { 'data-xiumi-decor': 'true', 'aria-hidden': 'true', contenteditable: 'false', style: 'display: inline-flex; align-items: center; margin-right: 8px; vertical-align: middle;' },
          sectionHeader.ornamentSvg,
        ),
      );
    }
    if (kickerLabel) {
      node.append(
        makeDecorTextSpan(
          kickerLabel,
          `display: inline-block; margin-right: 8px; font-size: 12px; letter-spacing: 1.2px; color: ${palette.accent}; font-weight: 700;`,
        ),
      );
    }
    appendInlineMarkdown(root, node, blockText, inlineStyles);
  }

  if (sectionHeader.customStyle) {
    applyStyleText(node, sectionHeader.customStyle);
  }
}

function isDecorVisualBanner(el: Element | null): boolean {
  if (!el) return false;
  if (el.hasAttribute('data-xiumi-decor')) {
    return Boolean(el.querySelector('img, svg') || el.tagName === 'IMG' || el.tagName === 'SVG');
  }
  return el.tagName === 'P' && DIVIDER_LINE_RE.test((el.textContent ?? '').trim());
}

function buildBlueprintImageBanner(
  root: Document,
  src: string,
  role: string,
  wrapperStyle: string,
  imgStyle: string,
): HTMLElement {
  const sec = root.createElement('section');
  sec.setAttribute('data-xiumi-decor', 'true');
  sec.setAttribute('data-xiumi-comp', role);
  sec.setAttribute('aria-hidden', 'true');
  sec.setAttribute('contenteditable', 'false');
  applyStyleText(sec, wrapperStyle);
  const img = root.createElement('img');
  img.setAttribute('data-xiumi-decor', 'true');
  img.setAttribute('data-xiumi-role', role);
  img.setAttribute('src', src);
  img.setAttribute('alt', '');
  applyStyleText(img, imgStyle);
  sec.append(img);
  return sec;
}

function assembleBlueprintArticleDom(
  root: Document,
  source: Element,
  prevSource: Element | undefined,
  document: PublicDocument,
  blueprintInput: EditorialLayoutBlueprint,
  options?: NormalizeXiumiOptions,
): void {
  const resolved = resolveAndSanitizeBlueprint(blueprintInput, document, options?.instruction);
  const bpStyles = buildBlueprintStyles(resolved);
  const effectivePresetKey = bpStyles.key;
  const fallbackContextualStickers = selectContextualStickers(
    `${document.title} ${options?.instruction ?? ''}`.trim(),
    effectivePresetKey,
  );
  const explicitStickers = (options?.decor?.stickers?.length ? options.decor.stickers : resolved.decor.stickers ?? [])
    .map(s => resolveStickerId(s))
    .filter((s): s is XiumiStickerId => Boolean(s));
  const decor: ResolvedXiumiDecor = {
    heroMode: options?.decor?.heroMode ?? resolved.decor.heroMode,
    sectionMode: options?.decor?.sectionMode ?? resolved.decor.sectionMode,
    stickers: explicitStickers.length ? explicitStickers : fallbackContextualStickers,
    quoteDecor: typeof options?.decor?.quoteDecor === 'boolean' ? options.decor.quoteDecor : resolved.decor.quoteDecor,
  };

  const output = root.createElement('article');
  output.setAttribute('data-layout', 'blueprint');
  output.setAttribute('data-archetype', resolved.archetype);
  output.setAttribute('data-canvas-mode', resolved.canvasMode);
  output.setAttribute('data-body-rhythm', resolved.bodyRhythm);
  output.setAttribute('data-chapter-cards', resolved.chapterCards ? 'true' : 'false');
  output.setAttribute('data-section-header-mode', resolved.sectionHeaderMode);
  output.setAttribute('data-rhythm', resolved.rhythm);
  output.setAttribute('data-masthead', resolved.masthead);
  output.setAttribute('data-section-style', resolved.sectionStyle);
  output.setAttribute('data-section-layout', resolved.sectionHeader.layout);
  output.setAttribute('data-section-numbering', resolved.sectionHeader.numbering);
  output.setAttribute('data-colophon-style', resolved.colophonStyle);
  output.setAttribute(
    'data-palette',
    [resolved.palette.primary, resolved.palette.accent, resolved.palette.paperBg, resolved.palette.surfaceBg].join(','),
  );
  if (resolved.eyebrow) output.setAttribute('data-eyebrow', resolved.eyebrow);
  output.setAttribute('data-hero-mode', decor.heroMode);
  output.setAttribute('data-section-mode', decor.sectionMode);
  output.setAttribute('data-stickers', decor.stickers.join(','));
  if (!decor.quoteDecor) output.setAttribute('data-quote-decor', 'false');
  output.setAttribute('class', `xiumi-preset-${effectivePresetKey}`);
  applyStyleText(output, bpStyles.article);

  if (resolved.artAssets?.hero?.src && safeImageSource(resolved.artAssets.hero.src)) {
    output.append(
      buildBlueprintImageBanner(
        root,
        resolved.artAssets.hero.src,
        'blueprint-hero-img',
        'margin: 0; padding: 0; line-height: 0; pointer-events: none; user-select: none;',
        'display: block; width: 100%; max-width: 100%; height: auto;',
      ),
    );
  } else if (resolved.heroArtSvg) {
    output.append(
      importSvgFragment(
        root,
        'section',
        {
          'data-xiumi-decor': 'true',
          'data-xiumi-comp': 'blueprint-hero',
          'aria-hidden': 'true',
          contenteditable: 'false',
          style: 'margin: 14px 0 8px 0; text-align: center; pointer-events: none; user-select: none;',
        },
        resolved.heroArtSvg,
      ),
    );
  } else {
    const heroStage = buildHeroPictorialStage(root, effectivePresetKey, decor);
    if (heroStage) output.append(heroStage);
  }

  if (resolved.eyebrow) {
    const eyebrowEl = root.createElement('p');
    eyebrowEl.setAttribute('data-xiumi-decor', 'true');
    eyebrowEl.setAttribute('aria-hidden', 'true');
    eyebrowEl.setAttribute('contenteditable', 'false');
    applyStyleText(eyebrowEl, bpStyles.eyebrow);
    eyebrowEl.textContent = resolved.eyebrow;
    output.append(eyebrowEl);
  }

  const title = root.createElement('h1');
  applyStyleText(title, bpStyles.h1);
  if (resolved.mastheadCustomStyle) applyStyleText(title, resolved.mastheadCustomStyle);
  title.textContent = document.title;
  output.append(title);

  const existingFigures = collectExistingFigures(source, prevSource);
  const llmImages = extractStandaloneLlmImages(source);
  const figureSlots = resolveAllFigureSlots(document, options, existingFigures, llmImages, effectivePresetKey, false);
  appendFiguresAfterIndex(root, output, figureSlots, -1, bpStyles.mutedInk);

  const groupStarts = new Map<number, typeof resolved.groups[number]>();
  for (const g of resolved.groups) groupStarts.set(g.startIndex, g);

  const renderedNodes: HTMLElement[] = [];
  let h2Count = 0;
  let activeGroup: typeof resolved.groups[number] | null = null;
  let activeGroupEl: HTMLElement | null = null;
  let pendingGroupIndices: number[] = [];
  let openCardEl: HTMLElement | null = null;

  const closeOpenCard = () => {
    if (openCardEl) {
      output.append(openCardEl);
      openCardEl = null;
    }
  };

  const appendIntoCanvasOrCard = (el: HTMLElement) => {
    if (resolved.chapterCards) {
      if (!openCardEl) {
        openCardEl = root.createElement('section');
        openCardEl.setAttribute('data-xiumi-chapter-card', 'true');
        applyStyleText(openCardEl, bpStyles.chapterCard);
      }
      openCardEl.append(el);
    } else {
      output.append(el);
    }
  };

  const emitFiguresAt = (idx: number, forceCanvas = false) => {
    for (const slot of figureSlots) {
      if (slot.afterIndex === idx) {
        const fig = buildBlueprintFigureNode(root, slot, bpStyles.mutedInk);
        if (forceCanvas || !resolved.chapterCards) output.append(fig);
        else appendIntoCanvasOrCard(fig);
      }
    }
  };

  const hasSectionArt = Boolean(resolved.chapterCards && resolved.artAssets?.section?.src && safeImageSource(resolved.artAssets.section.src));
  const hasTransitionArt = Boolean(resolved.artAssets?.transition?.src && safeImageSource(resolved.artAssets.transition.src));
  let transitionInserted = false;

  const emitClosingTransition = () => {
    if (hasTransitionArt && !transitionInserted && !isDecorVisualBanner(output.lastElementChild)) {
      output.append(
        buildBlueprintImageBanner(
          root,
          resolved.artAssets!.transition!.src,
          'blueprint-transition-img',
          'margin: 6px 14px 10px 14px; text-align: center; line-height: 0; pointer-events: none; user-select: none;',
          'display: block; width: 100%; max-width: 100%; height: auto; border-radius: 10px;',
        ),
      );
      transitionInserted = true;
    }
  };

  for (let i = 0; i < document.blocks.length; i++) {
    const startingGroup = groupStarts.get(i);
    if (startingGroup && !activeGroup) {
      if (startingGroup.kind === 'colophon') {
        closeOpenCard();
        emitClosingTransition();
      }
      activeGroup = startingGroup;
      activeGroupEl = root.createElement('section');
      activeGroupEl.setAttribute('data-xiumi-group', startingGroup.kind);
      activeGroupEl.setAttribute('data-group-tone', startingGroup.tone);
      if (startingGroup.label) activeGroupEl.setAttribute('data-group-label', startingGroup.label);
      applyStyleText(activeGroupEl, buildGroupWrapperStyle(startingGroup, resolved));

      if (startingGroup.kind === 'colophon' && !resolved.chapterCards && resolved.colophonOrnamentSvg) {
        activeGroupEl.append(
          importSvgFragment(
            root,
            'section',
            {
              'data-xiumi-decor': 'true',
              'data-xiumi-role': 'blueprint-colophon-wrap',
              'aria-hidden': 'true',
              contenteditable: 'false',
              style: 'margin: 0 0 8px 0; text-align: center; pointer-events: none; user-select: none;',
            },
            resolved.colophonOrnamentSvg,
          ),
        );
      } else if (startingGroup.label && startingGroup.kind !== 'colophon') {
        const labelEl = root.createElement('p');
        labelEl.setAttribute('data-xiumi-decor', 'true');
        labelEl.setAttribute('aria-hidden', 'true');
        labelEl.setAttribute('contenteditable', 'false');
        applyStyleText(labelEl, buildGroupLabelStyle(resolved.palette));
        labelEl.textContent = startingGroup.label;
        activeGroupEl.append(labelEl);
      } else if (startingGroup.kind === 'pull_quote') {
        const markEl = root.createElement('p');
        markEl.setAttribute('data-xiumi-decor', 'true');
        markEl.setAttribute('aria-hidden', 'true');
        markEl.setAttribute('contenteditable', 'false');
        applyStyleText(markEl, `margin: 0 0 6px 0; text-align: center; font-size: 20px; line-height: 1; color: ${resolved.palette.accent};`);
        markEl.textContent = '“';
        activeGroupEl.append(markEl);
      } else if (startingGroup.kind === 'colophon' && !resolved.chapterCards && resolved.colophonStyle === 'seal_card') {
        const colophonTag = root.createElement('p');
        colophonTag.setAttribute('data-xiumi-decor', 'true');
        colophonTag.setAttribute('aria-hidden', 'true');
        colophonTag.setAttribute('contenteditable', 'false');
        applyStyleText(colophonTag, `margin: 0 0 8px 0; text-align: center; font-size: 11px; letter-spacing: 2px; color: ${resolved.palette.accent};`);
        colophonTag.textContent = '· 编 辑 部 落 款 ·';
        activeGroupEl.append(colophonTag);
      }
      pendingGroupIndices = [];
    }

    // Markdown Pipe Table detection (inside prose/chapter card, not inside an explicit sub-group)
    if (
      !activeGroup &&
      i + 1 < document.blocks.length &&
      isTablePipeRow(document.blocks[i].text) &&
      isTableSepRow(document.blocks[i + 1].text)
    ) {
      let tableEnd = i + 1;
      while (tableEnd + 1 < document.blocks.length && isTablePipeRow(document.blocks[tableEnd + 1].text)) {
        tableEnd++;
      }
      const tableEl = root.createElement('table');
      applyStyleText(tableEl, bpStyles.table);
      const thead = root.createElement('thead');
      const tbody = root.createElement('tbody');
      const headerCells = splitTableCells(document.blocks[i].text);
      const colCount = Math.max(1, headerCells.length);

      for (let r = i; r <= tableEnd; r++) {
        const rowBlock = document.blocks[r];
        const tr = root.createElement('tr');
        tr.setAttribute('data-editorial-block', rowBlock.id);
        if (r === i) {
          for (const cellText of headerCells) {
            const th = root.createElement('th');
            applyStyleText(th, bpStyles.th);
            appendInlineMarkdown(root, th, cellText, { strong: bpStyles.strongClean, em: bpStyles.em, code: bpStyles.code });
            tr.append(th);
          }
          thead.append(tr);
        } else if (r === i + 1 && isTableSepRow(rowBlock.text)) {
          tr.setAttribute('style', 'height: 0; line-height: 0;');
          const td = root.createElement('td');
          td.setAttribute('colspan', String(colCount));
          td.setAttribute('style', 'padding: 0; border: none; height: 0;');
          tr.append(td);
          tbody.append(tr);
        } else {
          const cells = splitTableCells(rowBlock.text);
          for (let cIdx = 0; cIdx < colCount; cIdx++) {
            const td = root.createElement('td');
            applyStyleText(td, bpStyles.td);
            appendInlineMarkdown(root, td, cells[cIdx] ?? '', { strong: bpStyles.strongBody, em: bpStyles.em, code: bpStyles.code });
            tr.append(td);
          }
          tbody.append(tr);
        }
        renderedNodes.push(tr);
      }
      tableEl.append(thead, tbody);
      appendIntoCanvasOrCard(tableEl);
      for (let r = i; r <= tableEnd; r++) emitFiguresAt(r);
      i = tableEnd;
      continue;
    }

    const block = document.blocks[i];
    const prevKind = document.blocks[i - 1]?.kind;
    const nextKind = document.blocks[i + 1]?.kind;
    const tag = blockTag(block);
    if (tag === 'h2') {
      h2Count++;
      closeOpenCard();
      if (h2Count === 2 && hasTransitionArt && !hasSectionArt && !isDecorVisualBanner(output.lastElementChild)) {
        output.append(
          buildBlueprintImageBanner(
            root,
            resolved.artAssets!.transition!.src,
            'blueprint-transition-img',
            'margin: 4px 14px 4px 14px; text-align: center; line-height: 0; pointer-events: none; user-select: none;',
            'display: block; width: 100%; max-width: 100%; height: auto; border-radius: 10px;',
          ),
        );
        transitionInserted = true;
      }
      if (hasSectionArt && !isDecorVisualBanner(output.lastElementChild)) {
        const isOverlay = resolved.sectionHeaderMode === 'brush_overlay';
        output.append(
          buildBlueprintImageBanner(
            root,
            resolved.artAssets!.section!.src,
            'blueprint-section-img',
            `margin: ${isOverlay ? '18px 14px 0 14px' : '18px 14px 6px 14px'}; text-align: center; line-height: 0; pointer-events: none; user-select: none;`,
            'display: inline-block; width: 280px; max-width: 82%; height: auto; border-radius: 8px;',
          ),
        );
      }
    }

    const node = root.createElement(tag);
    const baseStyle = computePresetBlockBaseStyle(bpStyles, tag, block.text, prevKind, nextKind, i >= document.blocks.length - 4);
    if (baseStyle) applyStyleText(node, baseStyle);

    const inlineStyles = {
      strong: tag === 'p' ? bpStyles.strongBody : bpStyles.strongClean,
      em: bpStyles.em,
      code: bpStyles.code,
    };

    if (tag === 'h2') {
      populateBlueprintH2Node(root, node, block.text, h2Count, resolved, bpStyles, decor, inlineStyles);
    } else if (tag === 'p' && DIVIDER_LINE_RE.test(block.text.trim())) {
      if (resolved.dividerSvg) {
        node.append(
          importSvgFragment(
            root,
            'span',
            {
              'data-xiumi-decor': 'true',
              'data-xiumi-role': 'blueprint-divider-wrap',
              'aria-hidden': 'true',
              contenteditable: 'false',
              style: 'display: flex; align-items: center; justify-content: center; margin-bottom: 6px; pointer-events: none; user-select: none;',
            },
            resolved.dividerSvg,
          ),
        );
      } else if (decor.sectionMode !== 'none') {
        node.append(buildDividerPictorialDecor(root, bpStyles.key, decor));
      }
      appendInlineMarkdown(root, node, block.text, inlineStyles);
    } else if (activeGroup?.kind === 'pull_quote') {
      appendInlineMarkdown(root, node, block.text, inlineStyles);
    } else if (activeGroup?.kind === 'timeline' && tag === 'p') {
      const dot = root.createElement('span');
      dot.setAttribute('data-xiumi-decor', 'true');
      dot.setAttribute('aria-hidden', 'true');
      dot.setAttribute('contenteditable', 'false');
      dot.setAttribute('style', `display:inline-block;width:6px;height:6px;border-radius:999px;background-color:${resolved.palette.accent};margin-right:10px;vertical-align:middle;`);
      node.append(dot);
      appendInlineMarkdown(root, node, block.text, inlineStyles);
    } else {
      populateBlockNode({
        root,
        node,
        tag,
        blockText: block.text,
        preset: bpStyles,
        h2Index: h2Count,
        isFirstQuote: prevKind !== 'quote',
        isLastQuote: nextKind !== 'quote',
        decor,
      });
    }

    if (activeGroup) {
      const childStyle = buildGroupChildStyle(activeGroup, resolved, i - activeGroup.startIndex);
      if (childStyle) applyStyleText(node, childStyle);
    }

    if (
      tag === 'p' &&
      activeGroup?.kind !== 'colophon' &&
      !DIVIDER_LINE_RE.test(block.text.trim()) &&
      !isBylineText(block.text, i >= document.blocks.length - 4)
    ) {
      const isPullQuote = activeGroup?.kind === 'pull_quote';
      const wantsCenter = isPullQuote || (!activeGroup && resolved.bodyRhythm === 'poetic_center');
      const centerOpts = isPullQuote
        ? { fontSizePx: 16.5, letterSpacingPx: 0.8, containerWidthPx: 265 }
        : { fontSizePx: 15.5, letterSpacingPx: 0.75, containerWidthPx: 285 };
      if (wantsCenter && canCenterSingleLine(block.text, centerOpts)) {
        node.style.setProperty('text-align', 'center');
        node.style.setProperty('text-indent', '0');
      } else {
        node.style.setProperty('text-align', 'justify');
        if (activeGroup?.kind !== 'timeline' && !isLabelPrefixedLine(block.text)) {
          node.style.setProperty('text-indent', '2em');
        } else {
          node.style.setProperty('text-indent', '0');
        }
      }
    }

    node.setAttribute('data-editorial-block', block.id);
    renderedNodes.push(node);

    if (activeGroupEl && activeGroup) {
      activeGroupEl.append(node);
      pendingGroupIndices.push(i);
      if (i === activeGroup.endIndex) {
        if (activeGroup.kind === 'colophon') output.append(activeGroupEl);
        else appendIntoCanvasOrCard(activeGroupEl);
        for (const fIdx of pendingGroupIndices) {
          emitFiguresAt(fIdx, activeGroup.kind === 'colophon');
        }
        activeGroup = null;
        activeGroupEl = null;
        pendingGroupIndices = [];
      }
    } else if (tag === 'h2') {
      output.append(node);
      emitFiguresAt(i);
    } else if (tag === 'p' && isBylineText(block.text, i >= document.blocks.length - 4)) {
      closeOpenCard();
      emitClosingTransition();
      output.append(node);
      emitFiguresAt(i, true);
    } else {
      appendIntoCanvasOrCard(node);
      emitFiguresAt(i);
    }
  }

  closeOpenCard();
  emitClosingTransition();

  applyLayoutInstruction(output, title, renderedNodes, document.blocks, figureSlots, bpStyles, options?.instruction, {
    skipCards: resolved.chapterCards || resolved.groups.some(g => g.kind !== 'colophon'),
  });
  syncH2PictorialAlignment(renderedNodes);
  root.body.replaceChildren(output);
}

function assembleNormalizedArticleDom(
  root: Document,
  source: Element,
  candidates: HTMLElement[],
  prevSource: Element | undefined,
  prevCandidates: HTMLElement[],
  hasExistingStyledContent: boolean,
  document: PublicDocument,
  options?: NormalizeXiumiOptions,
): number {
  const forcePreset = Boolean(options?.forcePreset);
  const activeBlueprint =
    options?.blueprint ??
    (!forcePreset
      ? extractBlueprintFromDom(source, document) ?? extractBlueprintFromDom(prevSource, document)
      : null);

  if (activeBlueprint) {
    assembleBlueprintArticleDom(root, source, prevSource, document, activeBlueprint, options);
    return 0;
  }

  const presetKey = resolveOptionPresetKey(options, document.title);
  const effectivePresetKey: XiumiPresetKey = presetKey ?? 'editorial';
  const preset = presetKey ? presetStyles(presetKey) : undefined;
  const recolorOnly = forcePreset && hasExistingStyledContent && Boolean(preset) && !options?.instruction;
  const decor = resolveEffectiveDecorConfig(options, source, prevSource, document.title, effectivePresetKey);

  const existingFigures = collectExistingFigures(source, prevSource);
  const llmImages = extractStandaloneLlmImages(source);
  const output = createNormalizedArticleShell(root, presetKey, preset, source, prevSource, forcePreset, recolorOnly, decor);
  const title = buildNormalizedTitleNode(root, document.title, candidates, prevCandidates, preset, forcePreset, recolorOnly);
  output.append(title);

  const figureSlots = resolveAllFigureSlots(document, options, existingFigures, llmImages, effectivePresetKey, recolorOnly);
  appendFiguresAfterIndex(root, output, figureSlots, -1, preset?.mutedInk ?? '#66615b');

  const { renderedNodes, blockRepairs } = renderNormalizedBlocks(
    root,
    output,
    document,
    candidates,
    prevCandidates,
    figureSlots,
    preset,
    forcePreset,
    recolorOnly,
    decor,
  );
  applyLayoutInstruction(output, title, renderedNodes, document.blocks, figureSlots, preset, options?.instruction);
  syncH2PictorialAlignment(renderedNodes);
  root.body.replaceChildren(output);
  return blockRepairs;
}

export function normalizeXiumiHtml(html: string, document: PublicDocument, options?: NormalizeXiumiOptions): XiumiLayoutResult {
  const raw = measureXiumiHtml(html, document);
  const xssBlocked = xssCount(html);
  const { root, source, candidates, prevSource, prevCandidates, hasExistingStyledContent } = prepareNormalizationSources(html, options);
  let repairCount = xssBlocked + stripDisallowedTags(root);
  repairCount += assembleNormalizedArticleDom(root, source, candidates, prevSource, prevCandidates, hasExistingStyledContent, document, options);
  repairCount += cleanAttributes(root);
  const outputEl = root.body.firstElementChild;
  const result = outputEl ? outputEl.outerHTML : root.body.innerHTML;
  const contentRetention = verifyNormalizedHtmlRetention(result, document);
  return { html: result, repairCount, xssBlocked, htmlValid: true, whitelistPassed: true, contentRetention, ...raw };
}
