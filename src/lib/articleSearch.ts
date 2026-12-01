import { getDb } from '@/hooks/useDb';
import { hashText } from '@/lib/editorialTypes';

export interface ArticleExample {
  title: string;
  snippet: string;
}

const STOP_PHRASES = [
  '请帮我', '帮我', '我想', '想写', '写一篇', '生成一篇', '生成', '一篇', '关于',
  '公众号推文', '公众号', '推文', '文章', '报道', '新闻', '别问了', '直接写',
  '顺利举行', '圆满落幕', '成功举办',
];

const STOP_WORDS = new Set([
  ...STOP_PHRASES,
  '请', '帮', '我', '想', '写', '的', '了', '和', '与', '在', '是', '有', '及', '等',
]);

const SUFFIX_CHARS = new Set([...'期届次会学季派馆院系部处室节坛展赛课奖班团社']);

const DOMAIN_COMPOUNDS = [
  '佛年教育学讲坛', '佛年讲坛', '影子校长', '人工智能', '丽娃河', '孟宪承书院',
  '田家炳教育书院', '青蓝茶叙', '五个一百', 'e生引领', '文科大楼', '文附楼',
  '教育学部', '华东师范大学', '华东师大',
];

interface IntlSegmentData {
  segment: string;
  isWordLike?: boolean;
}

interface IntlSegmenterInstance {
  segment(input: string): Iterable<IntlSegmentData>;
}

type IntlWithSegmenter = typeof Intl & {
  Segmenter?: new (locales?: string, options?: { granularity?: 'grapheme' | 'word' | 'sentence' }) => IntlSegmenterInstance;
};

export function tokenizeChineseQuery(query?: string): string[] {
  if (!query || !query.trim()) return [];
  const normalized = query.normalize('NFKC').trim();
  const rawTerms = normalized.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  let cleaned = normalized;
  for (const phrase of STOP_PHRASES) {
    cleaned = cleaned.split(phrase).join(' ');
  }
  const chunks = cleaned.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const tokens = new Set<string>();
  const add = (t: string) => {
    const clean = t.trim().toLocaleLowerCase();
    if (!clean || STOP_WORDS.has(clean)) return;
    if (clean.length >= 2) tokens.add(clean);
  };

  const SegmenterCtor = typeof Intl !== 'undefined' ? (Intl as IntlWithSegmenter).Segmenter : undefined;
  const segmenter = typeof SegmenterCtor === 'function' ? new SegmenterCtor('zh-CN', { granularity: 'word' }) : null;

  for (const chunk of chunks) {
    const lowerChunk = chunk.toLocaleLowerCase();
    for (const compound of DOMAIN_COMPOUNDS) {
      if (lowerChunk.includes(compound)) {
        add(compound);
      }
    }
    if (lowerChunk.length >= 2 && lowerChunk.length <= 6 && !STOP_WORDS.has(lowerChunk)) {
      add(lowerChunk);
    }
    if (segmenter) {
      const segs = [...segmenter.segment(lowerChunk)]
        .filter((s) => s.isWordLike)
        .map((s) => s.segment)
        .filter((s) => !STOP_WORDS.has(s));

      for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (seg.length >= 2) {
          add(seg);
          if (/^[\u4e00-\u9fa5]{4}$/.test(seg)) {
            add(seg.slice(0, 2));
            add(seg.slice(2, 4));
          } else if (/^[\u4e00-\u9fa5]{3,6}$/.test(seg)) {
            for (let j = 0; j <= seg.length - 2; j++) {
              add(seg.slice(j, j + 2));
            }
          }
          if (
            i + 1 < segs.length &&
            segs[i + 1].length === 1 &&
            (SUFFIX_CHARS.has(segs[i + 1]) || i + 2 >= segs.length || segs[i + 2].length > 1)
          ) {
            add(seg + segs[i + 1]);
            i++;
            continue;
          }
        }
        if (seg.length === 1 && i + 1 < segs.length && segs[i + 1].length === 1) {
          add(seg + segs[i + 1]);
          i++;
        }
      }
    } else {
      const runs = lowerChunk.match(/[\u4e00-\u9fa5]{2,}|[a-z0-9]{2,}/g) ?? [];
      for (const run of runs) {
        add(run);
        if (/^[\u4e00-\u9fa5]{3,}$/.test(run)) {
          for (let j = 0; j <= run.length - 2; j++) {
            add(run.slice(j, j + 2));
          }
        }
      }
    }
  }

  for (const term of rawTerms) {
    const clean = term.toLocaleLowerCase();
    if (clean.length === 1 && !STOP_WORDS.has(clean)) {
      tokens.add(clean);
    } else if (tokens.size === 0 && clean && !STOP_WORDS.has(clean)) {
      tokens.add(clean);
    }
  }

  return [...tokens];
}

function countOccurrences(str: string, sub: string): number {
  if (!str || !sub) return 0;
  let count = 0;
  let pos = 0;
  while ((pos = str.indexOf(sub, pos)) !== -1) {
    count++;
    pos += sub.length;
  }
  return count;
}

export function scoreDocumentsBM25<T extends { title: string; content: string; tags?: string[] }>(
  docs: T[],
  query: string,
  options?: { k1?: number; b?: number },
): Array<{ doc: T; score: number }> {
  const tokens = tokenizeChineseQuery(query);
  if (tokens.length === 0 || docs.length === 0) {
    return docs.map((doc) => ({ doc, score: 0 }));
  }
  const k1 = options?.k1 ?? 1.5;
  const b = options?.b ?? 0.75;
  const N = docs.length;

  const prepared = docs.map((doc, index) => {
    const titleLower = (doc.title || '').normalize('NFKC').toLocaleLowerCase();
    const tagsLower = (doc.tags ?? []).join(' ').normalize('NFKC').toLocaleLowerCase();
    const contentLower = (doc.content || '').normalize('NFKC').toLocaleLowerCase();
    const combined = `${titleLower}\n${tagsLower}\n${contentLower}`;
    return {
      doc,
      index,
      titleLower,
      tagsLower,
      contentLower,
      combined,
      dl: Math.max(1, contentLower.length),
    };
  });

  const avgdl = prepared.reduce((sum, item) => sum + item.dl, 0) / Math.max(1, N);
  const idfMap = new Map<string, number>();
  for (const token of tokens) {
    let df = 0;
    for (const item of prepared) {
      if (item.combined.includes(token)) df++;
    }
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    idfMap.set(token, idf);
  }

  let cleanPhrase = query.normalize('NFKC').trim().toLocaleLowerCase();
  for (const phrase of STOP_PHRASES) {
    cleanPhrase = cleanPhrase.split(phrase).join('');
  }
  cleanPhrase = cleanPhrase.replace(/\s+/g, '');

  return prepared
    .map((item) => {
      let score = 0;
      for (const token of tokens) {
        const idf = idfMap.get(token) ?? 0;
        if (idf <= 0) continue;
        if (item.titleLower.includes(token)) {
          score += idf * 3.0;
        }
        if (item.tagsLower && item.tagsLower.includes(token)) {
          score += idf * 2.5;
        }
        const tf = countOccurrences(item.contentLower, token);
        if (tf > 0) {
          const normTf = (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (item.dl / avgdl)));
          score += idf * normTf;
        }
      }
      if (cleanPhrase.length >= 3) {
        if (item.titleLower.includes(cleanPhrase)) score += 4.0;
        if (item.contentLower.includes(cleanPhrase)) score += 2.0;
      }
      return { doc: item.doc, score, index: item.index };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(({ doc, score }) => ({ doc, score }));
}

export function buildFocusedReadExcerpt(
  text: string,
  query?: string,
  maxChars = 1000,
): { excerpt: string; truncated: boolean; totalChars: number } {
  const raw = text ?? '';
  const totalChars = raw.length;
  if (totalChars <= maxChars) {
    return { excerpt: raw, truncated: false, totalChars };
  }

  const queryTokens = tokenizeChineseQuery(query);
  const paras = raw.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);

  if (paras.length <= 1) {
    const lower = raw.normalize('NFKC').toLocaleLowerCase();
    let matchIdx = -1;
    for (const token of queryTokens) {
      const idx = lower.indexOf(token);
      if (idx !== -1 && (matchIdx === -1 || idx < matchIdx)) {
        matchIdx = idx;
      }
    }
    const lead = raw.slice(0, 320);
    const closer = raw.slice(Math.max(320, totalChars - 180));
    const midBudget = Math.max(100, maxChars - lead.length - closer.length - 16);
    const midStart = matchIdx > 320
      ? Math.max(320, Math.min(matchIdx - 40, totalChars - 180 - midBudget))
      : Math.floor(totalChars / 2);
    const mid = raw.slice(midStart, midStart + midBudget);
    const excerpt = `${lead}\n…\n${mid}\n…\n${closer}`.slice(0, maxChars);
    return { excerpt, truncated: true, totalChars };
  }

  const lead = paras[0].slice(0, 220);
  const closer = paras[paras.length - 1].slice(0, 160);
  const isHeading = (p: string) =>
    p.startsWith('## ') || (p.length >= 4 && p.length <= 20 && !/[。！？；：]/.test(p));
  const headings = paras
    .filter(isHeading)
    .map((p) => p.replace(/^#+\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 8);

  const middleCandidates = paras
    .slice(1, -1)
    .filter((p) => !isHeading(p))
    .map((p, idx) => {
      const lower = p.normalize('NFKC').toLocaleLowerCase();
      let score = 0;
      for (const token of queryTokens) {
        if (lower.includes(token)) {
          score += token.length * 2 + countOccurrences(lower, token);
        }
      }
      return { text: p, idx, score };
    });

  let selectedMiddle: string[] = [];
  if (middleCandidates.some((c) => c.score > 0)) {
    selectedMiddle = middleCandidates
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score || a.idx - b.idx)
      .slice(0, 3)
      .sort((a, b) => a.idx - b.idx)
      .map((c) => c.text.slice(0, 220));
  } else if (middleCandidates.length > 0) {
    const midIdx = Math.floor(middleCandidates.length / 2);
    selectedMiddle = [...new Set([middleCandidates[0].text, middleCandidates[midIdx].text])]
      .slice(0, 2)
      .map((p) => p.slice(0, 220));
  }

  const headingLine = headings.length > 0 ? `【章节小标题】${headings.join(' / ').slice(0, 120)}` : '';
  const fixedHeader = [lead, headingLine].filter(Boolean).join('\n\n');
  const fixedFooter = closer ? `\n\n${closer}` : '';
  const remainingBudget = Math.max(0, maxChars - fixedHeader.length - fixedFooter.length - 4);

  const keptMiddle: string[] = [];
  let usedMiddle = 0;
  for (const m of selectedMiddle) {
    const sep = keptMiddle.length > 0 ? 2 : 0;
    if (usedMiddle + sep + m.length <= remainingBudget) {
      keptMiddle.push(m);
      usedMiddle += sep + m.length;
    } else if (remainingBudget - usedMiddle - sep >= 40) {
      keptMiddle.push(m.slice(0, remainingBudget - usedMiddle - sep));
      break;
    }
  }

  const bodyParts = [fixedHeader, ...keptMiddle].filter(Boolean).join('\n\n');
  const excerpt = `${bodyParts}${fixedFooter}`.slice(0, maxChars);
  return { excerpt, truncated: true, totalChars };
}

export async function searchArticleLibrary(keywords: string): Promise<ArticleExample[]> {
  const db = await getDb();

  const terms = keywords
    .replace(/[，,。、！？\s]+/g, ' ')
    .split(' ')
    .filter((t) => t.length > 0);

  if (terms.length === 0) return [];

  const likeClauses = terms.map(() => `(content_text LIKE ?)`).join(' OR ');
  const params: string[] = [];
  for (const t of terms) {
    params.push(`%${t}%`);
  }

  const rows = await db.select<{ params_json: string; content_text: string }[]>(
    `SELECT params_json, content_text FROM generated_drafts
     WHERE (${likeClauses})
       AND mode != 'generator-session'
     ORDER BY created_at DESC
     LIMIT 3`,
    params,
  );

  return rows.map((r) => {
    let title = '未命名';
    try {
      const parsed = JSON.parse(r.params_json || '{}');
      if (parsed && typeof parsed === 'object' && parsed.title) {
        title = String(parsed.title);
      }
    } catch { /* use fallback */ }
    return {
      title,
      snippet: (r.content_text || '').slice(0, 200),
    };
  });
}

export function formatArticleExamples(examples: ArticleExample[]): string {
  if (examples.length === 0) return '暂无相关范文。';
  return examples
    .map((e, i) => `${i + 1}. 【${e.title}】\n   ${e.snippet}...`)
    .join('\n\n');
}

function buildBoundedSnippet(content: string, terms: string[], matchedInTitle: boolean): string {
  if (!content) return '';
  if (matchedInTitle || content.length <= 160) return content.slice(0, 160);
  const contentLower = content.normalize('NFKC').toLocaleLowerCase();
  const paras = content.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  if (paras.length > 1) {
    let bestPara = '';
    let bestScore = 0;
    for (const para of paras) {
      const paraLower = para.normalize('NFKC').toLocaleLowerCase();
      let score = 0;
      for (const term of terms) {
        if (paraLower.includes(term.toLocaleLowerCase())) {
          score += term.length;
        }
      }
      if (score > bestScore) {
        bestScore = score;
        bestPara = para;
      }
    }
    if (bestPara && bestScore > 0) {
      if (bestPara.length <= 160) return bestPara;
      const paraLower = bestPara.normalize('NFKC').toLocaleLowerCase();
      let idxInPara = -1;
      for (const term of terms) {
        const idx = paraLower.indexOf(term.toLocaleLowerCase());
        if (idx !== -1 && (idxInPara === -1 || idx < idxInPara)) idxInPara = idx;
      }
      if (idxInPara <= 40) return bestPara.slice(0, 160);
      const startInPara = Math.max(0, Math.min(idxInPara - 40, bestPara.length - 160));
      return bestPara.slice(startInPara, startInPara + 160);
    }
  }
  let firstIdx = -1;
  for (const term of terms) {
    const idx = contentLower.indexOf(term.toLocaleLowerCase());
    if (idx !== -1 && (firstIdx === -1 || idx < firstIdx)) firstIdx = idx;
  }
  if (firstIdx <= 40) return content.slice(0, 160);
  const start = Math.max(0, Math.min(firstIdx - 40, content.length - 160));
  return content.slice(start, start + 160);
}

/** Discovery metadata is not evidence and cannot issue a read receipt. */
export async function searchEditorialLibraryDocuments(query: string): Promise<{ documentId: string; title: string; snippet: string; contentHash: string }[]> {
  const db = await getDb();
  const rawTerms = query.normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!rawTerms.length) return [];
  if (rawTerms.length > 40) throw new Error('context_capacity');
  const segmented = tokenizeChineseQuery(query);
  const searchTokens = [...new Set([...segmented, ...rawTerms])].slice(0, 24);
  const params = searchTokens.flatMap(term => ['%' + term + '%', '%' + term + '%']);
  const clauses = searchTokens.map(() => '(title LIKE ? OR content LIKE ?)').join(' OR ');
  const draftClauses = searchTokens.map(() => '(params_json LIKE ? OR content_text LIKE ?)').join(' OR ');
  const articles = await db.select<{ id: string; title: string; content: string }[]>(`SELECT id, title, content FROM user_articles WHERE ${clauses} ORDER BY created_at DESC`, params);
  const drafts = await db.select<{ id: string; params_json: string; content_text: string }[]>(`SELECT id, params_json, content_text FROM generated_drafts WHERE (${draftClauses}) AND mode != 'generator-session' ORDER BY created_at DESC`, params);
  const rawDocs = [
    ...articles.map((row, idx) => ({ documentId: 'article:' + row.id, title: row.title, content: row.content, orderIndex: idx })),
    ...drafts.map((row, idx) => {
      let title = '未命名';
      try {
        const value: unknown = JSON.parse(row.params_json || '{}');
        if (value && typeof value === 'object' && 'title' in value && typeof value.title === 'string') title = value.title;
      } catch { /* keep fallback */ }
      return { documentId: 'draft:' + row.id, title, content: row.content_text, orderIndex: articles.length + idx };
    }),
  ];
  const ranked = scoreDocumentsBM25(rawDocs, query);
  return ranked
    .slice(0, 8)
    .map(({ doc }) => {
      const titleLower = doc.title.normalize('NFKC').toLocaleLowerCase();
      const matchedInTitle = searchTokens.some(t => titleLower.includes(t.toLocaleLowerCase()));
      return {
        documentId: doc.documentId,
        title: doc.title,
        snippet: buildBoundedSnippet(doc.content, searchTokens, matchedInTitle),
        contentHash: hashText(doc.content),
      };
    });
}
