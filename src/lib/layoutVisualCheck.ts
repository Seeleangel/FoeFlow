import { safeArticleHtml } from '@/lib/safeArticleHtml';

export interface LayoutScreenshotSlice {
  label: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface LayoutVisualCaptureResult {
  screenshots: LayoutScreenshotSlice[];
  wrappedCenteredBlockIds: string[];
  totalHeight: number;
}

export interface VisualSelfCheckIssue {
  severity: 'error' | 'warning';
  area: 'hero' | 'section' | 'transition' | 'typography' | 'layout';
  description: string;
}

export interface VisualFixPlan {
  removeArt?: ('hero' | 'section' | 'transition')[];
  regenerateArt?: { slot: 'hero' | 'section' | 'transition'; improvedPrompt: string }[];
  switchSectionHeaderMode?: 'capsule' | 'art_above_capsule';
  switchBodyRhythm?: 'prose_indent';
}

export interface VisualSelfCheckResult {
  passed: boolean;
  score: number;
  summary: string;
  issues: VisualSelfCheckIssue[];
  fixPlan?: VisualFixPlan;
}

export type LayoutScreenshotCapturer = (
  html: string,
  signal?: AbortSignal,
) => Promise<LayoutVisualCaptureResult>;

export type LayoutVisualInspector = (input: {
  screenshots: LayoutScreenshotSlice[];
  title: string;
  archetype: string;
  artSlots: ('hero' | 'section' | 'transition')[];
  instruction?: string;
  signal?: AbortSignal;
}) => Promise<VisualSelfCheckResult | null>;

export const LAYOUT_VISUAL_CHECK_PROMPT = `你是微信公众号（375px 手机竖屏预览）的资深视觉总监（Art Director）。现在系统刚刚完成排版并截取了真实渲染后的屏幕截图（按从上到下最多 3 屏提供）。请纯粹从【人眼所见的视觉效果】审查以下 4 个维度：

1. 重复与堆叠元素：章节胶囊小标题是否与下方白卡内的标签文字重复出现？是否存在两张横向装饰分隔图上下紧贴堆叠？是否存在冗余的多层卡片嵌套？
2. AI 插画视觉质量（如当前版式含配图）：刊头(hero)、章节饰条(section)、转场分隔(transition) 图中是否出现乱码/残缺文字或水印？是否存在生硬白边或与背景底色割裂感？章节饰条/转场图是否又是千篇一律的卷曲丝带/横幅卷轴？插画内容是否切合文章主题？
3. 文字排版与可读性：正文普通段落是否保持两端对齐与可读行距？居中金句或小标题是否在屏幕中意外折行成多行或显得局促？文字压在底图上时对比度是否清晰可读？有无文字裁切或溢出？
4. 整体层级与底部落款：章节白卡与外层画布留白是否疏朗平衡？文末四行落款是否右对齐且层级克制清晰？

只输出纯 JSON（严禁输出 Markdown 代码围栏或多余解释文字），格式如下：
{
  "passed": true,
  "score": 92,
  "summary": "1-2句基于截图所见的直观视觉评价",
  "issues": [
    { "severity": "error | warning", "area": "hero | section | transition | typography | layout", "description": "具体在截图中看到的问题" }
  ],
  "fixPlan": {
    "removeArt": ["section"],
    "regenerateArt": [{ "slot": "section", "improvedPrompt": "用于 ecnu-image 的改进英文/中文画面提示词，严禁包含文字或丝带" }],
    "switchSectionHeaderMode": "capsule | art_above_capsule",
    "switchBodyRhythm": "prose_indent"
  }
}

输出规则：
- 若画面整体美观、对比清晰且无明显视觉缺陷，passed 设为 true，issues 为 []，且省略 fixPlan；
- 仅当截图中确实看到明显瑕疵（如 AI 图含乱码文字/重度违和/丝带千篇一律、双图紧贴、文字压图看不清、居中句折行）时，才将 passed 设为 false（或给出 error 级 issue）并填写最小必要的 fixPlan。`;

const VALID_AREAS = new Set<VisualSelfCheckIssue['area']>(['hero', 'section', 'transition', 'typography', 'layout']);
const VALID_ART_SLOTS = new Set<'hero' | 'section' | 'transition'>(['hero', 'section', 'transition']);
const EXTERNAL_IMG_PLACEHOLDER_SVG =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="375" height="120" viewBox="0 0 375 120"><rect width="375" height="120" fill="#f5f5f4"/><text x="187.5" y="64" text-anchor="middle" font-size="12" fill="#78716c" font-family="sans-serif">已插入正文配图</text></svg>',
  );

export function computeSliceOffsets(
  totalHeight: number,
  sliceHeight = 840,
  maxSlices = 3,
): { y: number; height: number; label: string }[] {
  const safeTotal = Math.max(1, Math.round(totalHeight));
  const safeSlice = Math.max(120, Math.round(sliceHeight));
  if (maxSlices <= 1 || safeTotal <= safeSlice + 120) {
    return [{ y: 0, height: Math.min(safeTotal, safeSlice + 120), label: '全文预览' }];
  }
  if (maxSlices === 2 || safeTotal <= safeSlice * 2 + 120) {
    const secondY = Math.max(0, safeTotal - safeSlice);
    return [
      { y: 0, height: Math.min(safeSlice, safeTotal), label: '顶部刊头与首章' },
      { y: secondY, height: Math.min(safeSlice, safeTotal - secondY), label: '下半篇与落款' },
    ];
  }
  const midY = Math.max(0, Math.round((safeTotal - safeSlice) / 2));
  const botY = Math.max(0, safeTotal - safeSlice);
  return [
    { y: 0, height: safeSlice, label: '顶部刊头与首章' },
    { y: midY, height: safeSlice, label: '中段章节与卡片' },
    { y: botY, height: Math.min(safeSlice, safeTotal - botY), label: '底部正文与落款' },
  ];
}

export function buildArticleSnapshotSvg(articleEl: HTMLElement, widthPx: number, heightPx: number): string {
  const clone = articleEl.cloneNode(true) as HTMLElement;
  for (const img of clone.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (!src.startsWith('data:image/')) {
      img.setAttribute('src', EXTERNAL_IMG_PLACEHOLDER_SVG);
    }
  }
  const serialized = new XMLSerializer().serializeToString(clone);
  const w = Math.max(1, Math.round(widthPx));
  const h = Math.max(1, Math.round(heightPx));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${w}px;margin:0;padding:0;background:#ffffff;box-sizing:border-box;">${serialized}</div></foreignObject></svg>`;
}

export function parseVisualSelfCheckResult(rawText: string): VisualSelfCheckResult | null {
  const cleaned = rawText.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace <= firstBrace) return null;
  let parsed: Record<string, unknown>;
  try {
    const obj = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    parsed = obj as Record<string, unknown>;
  } catch {
    return null;
  }

  const rawScore = typeof parsed.score === 'number' && Number.isFinite(parsed.score) ? parsed.score : 85;
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const summary = typeof parsed.summary === 'string' && parsed.summary.trim()
    ? parsed.summary.trim().slice(0, 400)
    : '已完成排版预览视觉自检';

  const issues: VisualSelfCheckIssue[] = [];
  if (Array.isArray(parsed.issues)) {
    for (const entry of parsed.issues) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const description = typeof item.description === 'string' ? item.description.trim().slice(0, 300) : '';
      if (!description) continue;
      const severity: VisualSelfCheckIssue['severity'] = item.severity === 'error' ? 'error' : 'warning';
      const area: VisualSelfCheckIssue['area'] =
        typeof item.area === 'string' && VALID_AREAS.has(item.area as VisualSelfCheckIssue['area'])
          ? (item.area as VisualSelfCheckIssue['area'])
          : 'layout';
      issues.push({ severity, area, description });
      if (issues.length >= 10) break;
    }
  }

  const hasError = issues.some(i => i.severity === 'error');
  const passed = typeof parsed.passed === 'boolean' ? parsed.passed && !hasError : !hasError;

  let fixPlan: VisualFixPlan | undefined;
  if (parsed.fixPlan && typeof parsed.fixPlan === 'object' && !Array.isArray(parsed.fixPlan)) {
    const fp = parsed.fixPlan as Record<string, unknown>;
    const normalized: VisualFixPlan = {};
    if (Array.isArray(fp.removeArt)) {
      const slots = [...new Set(fp.removeArt.filter((s): s is 'hero' | 'section' | 'transition' =>
        typeof s === 'string' && VALID_ART_SLOTS.has(s as 'hero' | 'section' | 'transition'),
      ))];
      if (slots.length) normalized.removeArt = slots;
    }
    if (Array.isArray(fp.regenerateArt)) {
      const regens: NonNullable<VisualFixPlan['regenerateArt']> = [];
      for (const entry of fp.regenerateArt) {
        if (!entry || typeof entry !== 'object') continue;
        const r = entry as Record<string, unknown>;
        const slot = r.slot;
        const improvedPrompt = typeof r.improvedPrompt === 'string' ? r.improvedPrompt.trim().slice(0, 600) : '';
        if (
          typeof slot === 'string' &&
          VALID_ART_SLOTS.has(slot as 'hero' | 'section' | 'transition') &&
          improvedPrompt &&
          !regens.some(existing => existing.slot === slot)
        ) {
          regens.push({ slot: slot as 'hero' | 'section' | 'transition', improvedPrompt });
        }
        if (regens.length >= 2) break;
      }
      if (regens.length) normalized.regenerateArt = regens;
    }
    if (fp.switchSectionHeaderMode === 'capsule' || fp.switchSectionHeaderMode === 'art_above_capsule') {
      normalized.switchSectionHeaderMode = fp.switchSectionHeaderMode;
    }
    if (fp.switchBodyRhythm === 'prose_indent') {
      normalized.switchBodyRhythm = 'prose_indent';
    }
    if (Object.keys(normalized).length > 0) {
      fixPlan = normalized;
    }
  }

  return {
    passed,
    score,
    summary,
    issues,
    ...(fixPlan ? { fixPlan } : {}),
  };
}

export function buildVisualCheckUserText(input: {
  screenshots: LayoutScreenshotSlice[];
  title: string;
  archetype: string;
  artSlots: ('hero' | 'section' | 'transition')[];
  instruction?: string;
}): string {
  const artInfo = input.artSlots.length ? input.artSlots.join('、') : '无 AI 插画（纯色版式）';
  const sliceLabels = input.screenshots.map((s, i) => `图${i + 1}:${s.label}`).join('；');
  const instr = input.instruction?.trim() ? input.instruction.trim().slice(0, 200) : '常规公众号推送排版';
  return [
    `推文标题：${input.title}`,
    `美学流派：${input.archetype}`,
    `当前生效 AI 插画槽位：${artInfo}`,
    `附图清单（375px 手机宽度渲染截图，共 ${input.screenshots.length} 张）：${sliceLabels}`,
    `用户本次排版要求：${instr}`,
    '请直接从视觉截图审查并输出纯 JSON 结果。',
  ].join('\n');
}

function loadSvgAsImage(svgXml: string, timeoutMs = 4000, signal?: AbortSignal): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined' || signal?.aborted) return Promise.resolve(null);
  return new Promise(resolve => {
    const img = new Image();
    let settled = false;
    const finish = (value: HTMLImageElement | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(value);
    };
    const onAbort = () => finish(null);
    const timer = setTimeout(() => finish(null), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    img.onload = () => finish(img);
    img.onerror = () => finish(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgXml)}`;
  });
}

async function decodeInlineImages(articleEl: HTMLElement, timeoutMs = 1500): Promise<void> {
  const imgs = [...articleEl.querySelectorAll('img')].filter(img => (img.getAttribute('src') ?? '').startsWith('data:image/'));
  if (!imgs.length) return;
  const decodeAll = Promise.all(
    imgs.map(img =>
      typeof img.decode === 'function'
        ? img.decode().catch(() => {})
        : Promise.resolve(),
    ),
  );
  await Promise.race([
    decodeAll,
    new Promise<void>(resolve => setTimeout(resolve, timeoutMs)),
  ]);
}

function detectWrappedCenteredBlocks(articleEl: HTMLElement): string[] {
  const wrappedIds: string[] = [];
  for (const el of articleEl.querySelectorAll<HTMLElement>('p[data-editorial-block]')) {
    const inlineAlign = el.style?.getPropertyValue('text-align')?.trim();
    const computed = typeof window.getComputedStyle === 'function' ? window.getComputedStyle(el) : null;
    const textAlign = inlineAlign || computed?.textAlign || '';
    if (textAlign !== 'center') continue;
    const rectHeight = el.getBoundingClientRect?.().height ?? 0;
    if (rectHeight <= 0) continue;
    const fontSize = Number.parseFloat(computed?.fontSize || el.style?.getPropertyValue('font-size') || '15.5') || 15.5;
    const rawLineHeight = computed?.lineHeight || el.style?.getPropertyValue('line-height') || '';
    const lineHeightPx = rawLineHeight.endsWith('px')
      ? Number.parseFloat(rawLineHeight) || fontSize * 1.9
      : (Number.parseFloat(rawLineHeight) || 1.9) * fontSize;
    if (rectHeight > lineHeightPx * 1.55) {
      const id = el.getAttribute('data-editorial-block')?.trim();
      if (id) wrappedIds.push(id);
    }
  }
  return wrappedIds;
}

/**
 * Render sanitized WeChat article HTML off-screen at 375px mobile width, measure real wrapped lines,
 * and capture up to 3 compact JPEG viewport slices via SVG <foreignObject> + <canvas>.
 */
export async function captureLayoutScreenshots(
  html: string,
  signal?: AbortSignal,
): Promise<LayoutVisualCaptureResult> {
  const empty: LayoutVisualCaptureResult = { screenshots: [], wrappedCenteredBlockIds: [], totalHeight: 0 };
  if (signal?.aborted || typeof document === 'undefined' || typeof window === 'undefined' || !document.body) {
    return empty;
  }

  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;width:375px;background:#ffffff;pointer-events:none;z-index:-1;';

  let svgXml = '';
  let totalHeight = 0;
  let wrappedCenteredBlockIds: string[] = [];

  try {
    const safeHtml = safeArticleHtml(html);
    const parsed = new DOMParser().parseFromString(safeHtml, 'text/html');
    const nodes = [...parsed.body.childNodes].map(n => document.importNode(n, true));
    host.replaceChildren(...nodes);
    document.body.appendChild(host);

    const articleEl = host.querySelector('article') ?? host;
    await decodeInlineImages(articleEl);
    if (signal?.aborted) return empty;

    totalHeight = Math.min(8000, Math.ceil(articleEl.getBoundingClientRect().height || articleEl.scrollHeight || 0));
    wrappedCenteredBlockIds = detectWrappedCenteredBlocks(articleEl);
    if (totalHeight > 0) {
      svgXml = buildArticleSnapshotSvg(articleEl, 375, totalHeight);
    }
  } catch {
    return empty;
  } finally {
    host.remove();
  }

  if (!svgXml || totalHeight <= 0 || signal?.aborted) {
    return { screenshots: [], wrappedCenteredBlockIds, totalHeight };
  }

  const svgImg = await loadSvgAsImage(svgXml, 4000, signal);
  if (!svgImg || signal?.aborted) {
    return { screenshots: [], wrappedCenteredBlockIds, totalHeight };
  }

  const scale = 1.25;
  const canvas = document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }
  if (!ctx) {
    return { screenshots: [], wrappedCenteredBlockIds, totalHeight };
  }

  const screenshots: LayoutScreenshotSlice[] = [];
  for (const slice of computeSliceOffsets(totalHeight, 840, 3)) {
    if (signal?.aborted) break;
    try {
      const targetW = Math.round(375 * scale);
      const targetH = Math.max(1, Math.round(slice.height * scale));
      canvas.width = targetW;
      canvas.height = targetH;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(svgImg, 0, slice.y, 375, slice.height, 0, 0, targetW, targetH);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      if (dataUrl.startsWith('data:image/') && dataUrl.length >= 1500) {
        screenshots.push({
          label: slice.label,
          dataUrl,
          width: targetW,
          height: targetH,
        });
      }
    } catch {
      // Ignore Safari/WebKit canvas taint or serialization errors cleanly
    }
  }

  return { screenshots, wrappedCenteredBlockIds, totalHeight };
}
