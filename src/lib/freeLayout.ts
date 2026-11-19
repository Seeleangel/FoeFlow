import { hashText, type LayoutStamp, type PublicDocument } from './editorialTypes';
import { normalizeXiumiHtml, type XiumiLayoutResult } from './xiumiHtml';

export function createFreeLayoutStamp(html: string, document: PublicDocument): { layout: LayoutStamp; stats: XiumiLayoutResult } {
  const stats = normalizeXiumiHtml(html, document);
  return {
    layout: { contentHash: document.contentHash, themeId: 'free-html', themeVersion: 'v1', html: stats.html, htmlHash: hashText(stats.html), repairCount: stats.repairCount },
    stats,
  };
}
