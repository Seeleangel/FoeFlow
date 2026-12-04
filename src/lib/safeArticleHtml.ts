import DOMPurify from 'dompurify'

const SAFE_SVG_TAGS = [
  'svg', 'g', 'path', 'circle', 'ellipse', 'rect', 'line', 'polyline', 'polygon',
  'defs', 'linearGradient', 'stop',
]

const SAFE_SVG_ATTRS = [
  'data-xiumi-decor', 'data-xiumi-role', 'data-xiumi-comp',
  'data-hero-mode', 'data-section-mode', 'data-stickers', 'data-quote-decor',
  'data-archetype', 'data-rhythm', 'data-masthead', 'data-section-style',
  'data-section-layout', 'data-section-numbering',
  'data-canvas-mode', 'data-body-rhythm', 'data-chapter-cards', 'data-section-header-mode', 'data-xiumi-chapter-card',
  'data-colophon-style', 'data-palette', 'data-eyebrow',
  'data-xiumi-group', 'data-group-label', 'data-group-tone',
  'aria-hidden', 'contenteditable',
  'viewBox', 'viewbox', 'xmlns', 'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-opacity',
  'd', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points',
  'opacity', 'transform', 'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform',
]

// Articles and model replies are untrusted HTML. Preserve inline layout styles
// and static SVG ornaments, while keeping active content out of the workspace and copied drafts.
export function safeArticleHtml(html: string): string {
  return DOMPurify.sanitize(html, {
    USE_PROFILES: { html: true, svg: true },
    ADD_TAGS: SAFE_SVG_TAGS,
    ADD_ATTR: SAFE_SVG_ATTRS,
    FORBID_TAGS: ['style', 'script', 'form', 'button', 'input', 'select', 'textarea', 'iframe', 'base', 'foreignObject', 'use', 'image'],
    FORBID_ATTR: ['srcset', 'ping', 'autofocus', 'name'],
    SANITIZE_NAMED_PROPS: true,
  })
}
