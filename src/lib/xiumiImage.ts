import type { XiumiPresetKey } from './xiumiHtml';

const FALLBACK_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const THEME_VISUALS: Record<
  XiumiPresetKey,
  { bgTop: string; bgBottom: string; surfaceBg: string; ruleColor: string; cardBg: string; primary: string; accent: string; accentSoft: string; ink: string; muted: string }
> = {
  editorial: { bgTop: '#faf7f2', bgBottom: '#f2ece1', surfaceBg: '#f7f6f2', ruleColor: '#e6e4dd', cardBg: '#ffffff', primary: '#8c1515', accent: '#d9a94e', accentSoft: 'rgba(217, 169, 78, 0.28)', ink: '#141413', muted: '#66615b' },
  academic: { bgTop: '#f5f8fc', bgBottom: '#e8eff7', surfaceBg: '#f5f7fa', ruleColor: '#dfe3e8', cardBg: '#ffffff', primary: '#173b6c', accent: '#388bc9', accentSoft: 'rgba(56, 139, 201, 0.22)', ink: '#141413', muted: '#5a6577' },
  minimal: { bgTop: '#f6f9f5', bgBottom: '#e8efe6', surfaceBg: '#f5f7f4', ruleColor: '#e2e6e1', cardBg: '#ffffff', primary: '#1b4d3e', accent: '#84a969', accentSoft: 'rgba(132, 169, 105, 0.24)', ink: '#141413', muted: '#5c645d' },
  youth: { bgTop: '#fcf7f2', bgBottom: '#f5e8db', surfaceBg: '#f8f5f1', ruleColor: '#e8e2dc', cardBg: '#ffffff', primary: '#b83b1b', accent: '#ea8a40', accentSoft: 'rgba(234, 138, 64, 0.24)', ink: '#141413', muted: '#695f56' },
};

type VisualTheme = (typeof THEME_VISUALS)[XiumiPresetKey];

function drawWinterScene(ctx: CanvasRenderingContext2D, cx: number, cy: number, p: VisualTheme) {
  // Warm golden light rays
  ctx.fillStyle = p.accentSoft;
  ctx.beginPath();
  ctx.moveTo(cx - 80, cy - 105);
  ctx.lineTo(cx + 80, cy - 105);
  ctx.lineTo(cx + 105, cy + 85);
  ctx.lineTo(cx - 105, cy + 85);
  ctx.closePath();
  ctx.fill();

  // Window pane cross
  ctx.strokeStyle = p.ruleColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 110);
  ctx.lineTo(cx, cy + 40);
  ctx.moveTo(cx - 95, cy - 35);
  ctx.lineTo(cx + 95, cy - 35);
  ctx.stroke();

  // Falling snow crystals
  ctx.strokeStyle = p.primary;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1.6;
  const flakes = [
    [cx - 60, cy - 70, 9],
    [cx + 52, cy - 82, 7],
    [cx + 68, cy - 10, 8],
    [cx - 68, cy + 5, 6],
  ];
  for (const [fx, fy, r] of flakes) {
    for (let a = 0; a < 3; a++) {
      const ang = (a * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(fx - Math.cos(ang) * r, fy - Math.sin(ang) * r);
      ctx.lineTo(fx + Math.cos(ang) * r, fy + Math.sin(ang) * r);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;

  // Saucer & ceramic mug
  ctx.fillStyle = p.ruleColor;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 82, 62, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = p.cardBg;
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.roundRect(cx - 38, cy + 16, 76, 62, [4, 4, 24, 24]);
  ctx.fill();
  ctx.stroke();

  // Mug handle
  ctx.beginPath();
  ctx.arc(cx + 38, cy + 45, 14, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  // Three rising steam wisps
  ctx.strokeStyle = p.accent;
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  for (const dx of [-16, 0, 16]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx, cy + 6);
    ctx.bezierCurveTo(cx + dx - 8, cy - 14, cx + dx + 8, cy - 28, cx + dx, cy - 46);
    ctx.stroke();
  }
}

function drawReadingScene(ctx: CanvasRenderingContext2D, cx: number, cy: number, p: VisualTheme) {
  // Rising warm sun disc behind book
  ctx.fillStyle = p.accentSoft;
  ctx.beginPath();
  ctx.arc(cx, cy - 18, 72, Math.PI, 0);
  ctx.fill();

  // Open book pages
  ctx.fillStyle = p.cardBg;
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 12);
  ctx.quadraticCurveTo(cx - 46, cy - 32, cx - 92, cy - 14);
  ctx.lineTo(cx - 92, cy + 64);
  ctx.quadraticCurveTo(cx - 46, cy + 48, cx, cy + 66);
  ctx.quadraticCurveTo(cx + 46, cy + 48, cx + 92, cy + 64);
  ctx.lineTo(cx + 92, cy - 14);
  ctx.quadraticCurveTo(cx + 46, cy - 32, cx, cy - 12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Spine & page lines
  ctx.beginPath();
  ctx.moveTo(cx, cy - 12);
  ctx.lineTo(cx, cy + 66);
  ctx.stroke();

  ctx.strokeStyle = p.ruleColor;
  ctx.lineWidth = 2;
  for (const row of [8, 24, 40]) {
    ctx.beginPath();
    ctx.moveTo(cx - 72, cy + row);
    ctx.lineTo(cx - 18, cy + row - 4);
    ctx.moveTo(cx + 18, cy + row - 4);
    ctx.lineTo(cx + 72, cy + row);
    ctx.stroke();
  }

  // Ribbon bookmark
  ctx.fillStyle = p.primary;
  ctx.beginPath();
  ctx.moveTo(cx + 28, cy + 56);
  ctx.lineTo(cx + 42, cy + 56);
  ctx.lineTo(cx + 42, cy + 92);
  ctx.lineTo(cx + 35, cy + 84);
  ctx.lineTo(cx + 28, cy + 92);
  ctx.closePath();
  ctx.fill();

  // Geometric sparkles
  ctx.fillStyle = p.accent;
  for (const [sx, sy, sr] of [[cx - 64, cy - 68, 6], [cx + 68, cy - 62, 5], [cx, cy - 96, 7]]) {
    ctx.beginPath();
    ctx.moveTo(sx, sy - sr);
    ctx.lineTo(sx + sr * 0.35, sy - sr * 0.35);
    ctx.lineTo(sx + sr, sy);
    ctx.lineTo(sx + sr * 0.35, sy + sr * 0.35);
    ctx.lineTo(sx, sy + sr);
    ctx.lineTo(sx - sr * 0.35, sy + sr * 0.35);
    ctx.lineTo(sx - sr, sy);
    ctx.lineTo(sx - sr * 0.35, sy - sr * 0.35);
    ctx.closePath();
    ctx.fill();
  }
}

function drawCampusScene(ctx: CanvasRenderingContext2D, cx: number, cy: number, p: VisualTheme) {
  // Warm horizon sun disc
  ctx.fillStyle = p.accentSoft;
  ctx.beginPath();
  ctx.arc(cx, cy - 28, 56, 0, Math.PI * 2);
  ctx.fill();

  // Campus archway silhouette
  ctx.strokeStyle = p.primary;
  ctx.lineWidth = 2.5;
  ctx.fillStyle = p.cardBg;
  ctx.beginPath();
  ctx.moveTo(cx - 66, cy + 72);
  ctx.lineTo(cx - 66, cy - 6);
  ctx.arc(cx, cy - 6, 66, Math.PI, 0);
  ctx.lineTo(cx + 66, cy + 72);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Inner arch
  ctx.strokeStyle = p.ruleColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 42, cy + 72);
  ctx.lineTo(cx - 42, cy - 2);
  ctx.arc(cx, cy - 2, 42, Math.PI, 0);
  ctx.lineTo(cx + 42, cy + 72);
  ctx.stroke();

  // Botanical ginkgo leaves / branch
  ctx.fillStyle = p.accent;
  ctx.globalAlpha = 0.85;
  for (const [lx, ly, rot] of [[cx - 56, cy - 58, -0.5], [cx + 58, cy - 48, 0.5], [cx + 48, cy + 44, 0.8]]) {
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(rot);
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.quadraticCurveTo(-18, -8, -8, -14);
    ctx.lineTo(0, -6);
    ctx.lineTo(8, -14);
    ctx.quadraticCurveTo(18, -8, 0, 14);
    ctx.fill();
    ctx.restore();
  }
  ctx.globalAlpha = 1;
}

export function generateXiumiIllustrationDataUrl(options: {
  title: string;
  caption: string;
  preset: XiumiPresetKey;
  index?: number;
}): string {
  if (typeof document === 'undefined') return FALLBACK_PNG_DATA_URL;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 960;
    canvas.height = 540;
    const ctx = canvas.getContext('2d');
    if (!ctx) return FALLBACK_PNG_DATA_URL;

    const p = THEME_VISUALS[options.preset] ?? THEME_VISUALS.editorial;
    const grad = ctx.createLinearGradient(0, 0, 960, 540);
    grad.addColorStop(0, p.bgTop);
    grad.addColorStop(1, p.bgBottom);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 960, 540);

    // Subtle paper grid
    ctx.strokeStyle = 'rgba(0,0,0,0.025)';
    ctx.lineWidth = 1;
    for (let x = 48; x < 960; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 540);
      ctx.stroke();
    }
    for (let y = 48; y < 540; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(960, y);
      ctx.stroke();
    }

    // Main editorial card
    ctx.fillStyle = p.cardBg;
    ctx.fillRect(64, 56, 832, 428);
    ctx.strokeStyle = p.ruleColor;
    ctx.lineWidth = 2;
    ctx.strokeRect(64, 56, 832, 428);

    // Left typography column (58% -> x: 108..536)
    const keywordSource = `${options.title} ${options.caption}`;
    const rubric = /雪|冬|暖|茶|饮|寒/.test(keywordSource)
      ? '节气纪事 · 校园瞬间'
      : /书|读|讲|学|思|文|论坛|研/.test(keywordSource)
        ? '读书会 · 思想现场'
        : 'CAMPUS EDITORIAL · 视觉配图';

    ctx.fillStyle = p.primary;
    ctx.fillRect(108, 114, 10, 10);
    ctx.fillStyle = p.muted;
    ctx.font = '600 16px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText(rubric, 128, 125);

    const display = (options.caption || options.title || '校园手记').trim().slice(0, 24);
    const line1 = display.slice(0, 12);
    const line2 = display.slice(12);

    // Highlight bar under key characters
    ctx.fillStyle = p.accentSoft;
    ctx.fillRect(108, 204, Math.min(340, line1.length * 32), 14);

    ctx.fillStyle = p.ink;
    ctx.font = '700 32px "Songti SC", "STSong", "Noto Serif SC", Georgia, serif';
    ctx.fillText(line1, 108, 212);
    if (line2) ctx.fillText(line2, 108, 262);

    // Editorial subtitle
    ctx.fillStyle = p.muted;
    ctx.font = '400 16px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('以文字记录温度 · 让故事在校园流淌', 108, line2 ? 320 : 284);

    // Bottom-left metadata bar
    ctx.fillStyle = p.primary;
    ctx.fillRect(108, 404, 48, 3);
    ctx.fillStyle = p.muted;
    ctx.font = '600 13px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillText('FOEFLOW VISUAL', 168, 410);

    // Right bespoke illustration frame (42% -> center around x: 702, y: 270)
    const cx = 702;
    const cy = 270;
    ctx.fillStyle = p.surfaceBg;
    ctx.strokeStyle = p.ruleColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(566, 98, 272, 344, [136, 136, 14, 14]);
    ctx.fill();
    ctx.stroke();

    if (/雪|冬|暖|茶|饮|寒/.test(keywordSource)) {
      drawWinterScene(ctx, cx, cy, p);
    } else if (/书|读|讲|学|思|文|论坛|研/.test(keywordSource)) {
      drawReadingScene(ctx, cx, cy, p);
    } else {
      drawCampusScene(ctx, cx, cy, p);
    }

    const url = canvas.toDataURL('image/png');
    return url.startsWith('data:image/png;base64,') ? url : FALLBACK_PNG_DATA_URL;
  } catch {
    return FALLBACK_PNG_DATA_URL;
  }
}
