import { hashText, type LayoutStamp, type PublicDocument } from './editorialTypes';
import { normalizeXiumiHtml, type NormalizeXiumiOptions, type XiumiLayoutResult } from './xiumiHtml';

export function createFreeLayoutStamp(html: string, document: PublicDocument, options?: NormalizeXiumiOptions): { layout: LayoutStamp; stats: XiumiLayoutResult } {
  const stats = normalizeXiumiHtml(html, document, options);
  return {
    layout: { contentHash: document.contentHash, themeId: 'free-html', themeVersion: 'v1', html: stats.html, htmlHash: hashText(stats.html), repairCount: stats.repairCount },
    stats,
  };
}
