import { safeArticleHtml } from './safeArticleHtml';
import type { ContentBlock, PublicDocument } from './editorialTypes';

const TAGS = new Set(['ARTICLE', 'SECTION', 'DIV', 'P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'SPAN', 'STRONG', 'EM', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'FIGURE', 'FIGCAPTION', 'IMG', 'BR', 'HR', 'A', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'CODE', 'PRE']);
const ATTRS = new Set(['style', 'class', 'data-editorial-block', 'data-layout', 'src', 'alt', 'width', 'height', 'loading', 'href', 'title', 'target', 'rel', 'colspan', 'rowspan']);
const STYLES = new Set(['color', 'background', 'background-color', 'background-image', 'background-position', 'background-size', 'background-repeat', 'background-origin', 'background-clip', 'background-attachment', 'font-size', 'font-weight', 'font-style', 'font-family', 'line-height', 'letter-spacing', 'text-align', 'text-decoration', 'text-indent', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'width', 'max-width', 'min-width', 'height', 'display', 'box-sizing', 'vertical-align', 'white-space', 'word-break', 'overflow-wrap', 'flex', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap', 'border-collapse', 'overflow-x']);
const IMAGE_HOSTS = new Set(['mmbiz.qpic.cn', 'chat.ecnu.edu.cn']);
const RESOURCE = /\b(?:url|image-set|image|cross-fade|element)\s*\(/i;
const normalized = (value: string) => value.normalize('NFKC').replace(/\s+/g, '');

function safeImageSource(value: string): boolean {
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(value)) return true;
  try { const url = new URL(value); return url.protocol === 'https:' && IMAGE_HOSTS.has(url.hostname); }
  catch { return false; }
}
function unsafeStyle(property: string, value: string): boolean { return !STYLES.has(property) || RESOURCE.test(value) || /expression\s*\(|javascript\s*:/i.test(value); }
function copyStyle(source: Element | undefined, target: HTMLElement): void {
  if (!(source instanceof HTMLElement)) return;
  for (const property of [...source.style]) {
    const value = source.style.getPropertyValue(property);
    if (!unsafeStyle(property, value)) target.style.setProperty(property, value);
  }
}
function cleanAttributes(root: Document): number {
  let repairs = 0;
  for (const element of root.querySelectorAll<HTMLElement>('*')) {
    for (const attr of [...element.attributes]) {
      const name = attr.name.toLowerCase();
      const badUrl = name === 'src' ? !safeImageSource(attr.value) : name === 'href' ? !/^https:\/\//i.test(attr.value) : false;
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
  for (const element of root.querySelectorAll<HTMLElement>('*')) for (const attr of [...element.attributes]) {
    if (/^on/i.test(attr.name) || /(?:javascript|vbscript)\s*:/i.test(attr.value)) count++;
  }
  return count;
}

export function xiumiViolations(html: string): string[] {
  const root = new DOMParser().parseFromString(html, 'text/html');
  const issues: string[] = [];
  if (RESOURCE.test(html)) issues.push('style:resource');
  if (root.body.children.length !== 1 || root.body.firstElementChild?.tagName !== 'ARTICLE') issues.push('root');
  if (root.querySelector('script,style,iframe,object,embed,form,input,button,link,meta,foreignObject')) issues.push('active-content');
  for (const element of root.querySelectorAll<HTMLElement>('*')) {
    if (['HTML', 'HEAD', 'BODY'].includes(element.tagName)) continue;
    if (!TAGS.has(element.tagName)) issues.push('tag:' + element.tagName);
    for (const attr of [...element.attributes]) {
      const name = attr.name.toLowerCase();
      if (/^on/i.test(name) || !ATTRS.has(name)) issues.push('attr:' + name);
      if (name === 'src' && !safeImageSource(attr.value) || name === 'href' && !/^https:\/\//i.test(attr.value)) issues.push('url');
    }
    for (const property of [...element.style]) if (unsafeStyle(property, element.style.getPropertyValue(property))) issues.push('style:' + property);
  }
  return issues;
}

function retention(expected: string, actual: string): number {
  const visible = (value: string) => value.replace(/^#{1,6}\s+|^>\s+|^(?:[-*]|\d+\.)\s+/gm, '').replace(/\*\*(.*?)\*\*|\*(.*?)\*|`(.*?)`/g, '$1$2$3');
  const left = normalized(visible(expected)).slice(0, 4000), right = normalized(visible(actual)).slice(0, 4000);
  if (!left.length) return 1;
  const table = Array.from({ length: left.length + 1 }, () => new Uint16Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i--) for (let j = right.length - 1; j >= 0; j--) table[i][j] = left[i] === right[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  return table[0][0] / left.length;
}
const originalText = (document: PublicDocument) => document.title + '\n' + document.blocks.map(block => block.text).join('\n');
export function measureXiumiHtml(html: string, document: PublicDocument) {
  const root = new DOMParser().parseFromString(html, 'text/html');
  return { rawHtmlValid: !!root.querySelector('article'), rawWhitelistPassed: xiumiViolations(html).length === 0, rawContentRetention: retention(originalText(document), root.body.textContent ?? '') };
}

export interface XiumiLayoutResult {
  html: string; repairCount: number; xssBlocked: number; htmlValid: boolean; whitelistPassed: boolean; contentRetention: number;
  rawHtmlValid: boolean; rawWhitelistPassed: boolean; rawContentRetention: number;
}
const blockTag = (kind: ContentBlock['kind']): string => kind === 'heading' ? 'h2' : kind === 'list' ? 'li' : kind === 'quote' ? 'blockquote' : kind === 'asset_slot' ? 'figure' : 'p';

export function normalizeXiumiHtml(html: string, document: PublicDocument): XiumiLayoutResult {
  const raw = measureXiumiHtml(html, document);
  const xssBlocked = xssCount(html);
  const root = new DOMParser().parseFromString(safeArticleHtml(html), 'text/html');
  let repairCount = xssBlocked;
  for (const element of [...root.querySelectorAll<HTMLElement>('*')]) {
    if (['HTML', 'HEAD', 'BODY'].includes(element.tagName)) continue;
    if (!TAGS.has(element.tagName)) { element.replaceWith(...element.childNodes); repairCount++; }
  }
  const source = root.querySelector('article') ?? root.body.firstElementChild ?? root.body;
  const candidates = [...source.querySelectorAll<HTMLElement>('*')];
  const output = root.createElement('article');
  output.setAttribute('data-layout', 'free-html');
  if (source instanceof HTMLElement) copyStyle(source, output);
  const titleMatch = candidates.find(element => element.getAttribute('data-editorial-block') === 'title') ?? candidates.find(element => /^H[1-6]$/.test(element.tagName) && normalized(element.textContent ?? '') === normalized(document.title));
  const title = root.createElement('h1');
  copyStyle(titleMatch, title);
  title.textContent = document.title;
  output.append(title);
  for (const block of document.blocks) {
    const match = candidates.find(element => element.getAttribute('data-editorial-block') === block.id) ?? candidates.find(element => normalized(element.textContent ?? '') === normalized(block.text));
    const node = root.createElement(blockTag(block.kind));
    if (!match || match.tagName !== node.tagName) repairCount++;
    copyStyle(match, node);
    node.textContent = block.text;
    node.setAttribute('data-editorial-block', block.id);
    output.append(node);
  }
  root.body.replaceChildren(output);
  repairCount += cleanAttributes(root);
  const result = output.outerHTML;
  const violations = xiumiViolations(result);
  if (violations.length) throw new Error('invalid_layout:' + violations.join(','));
  const contentRetention = retention(originalText(document), new DOMParser().parseFromString(result, 'text/html').body.textContent ?? '');
  if (contentRetention !== 1) throw new Error('layout_content_mismatch');
  return { html: result, repairCount, xssBlocked, htmlValid: true, whitelistPassed: true, contentRetention, ...raw };
}
