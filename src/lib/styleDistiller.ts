import { scoreDocumentsBM25, tokenizeChineseQuery } from '@/lib/articleSearch';
import { getCachedEditorialProfile, loadActiveEditorialProfile } from '@/lib/editorialProfile';
import { getAllUserArticles } from '@/lib/libraryStorage';
import { BUILTIN_ARTICLES } from '@/lib/seedBuiltinArticles';
import type { UserArticle } from '@/types';

export interface DistilledStyleProfile {
  matchedTitles: string[];
  openerSlices: string[];
  subheadingSlices: string[];
  narrativeAndQuoteSlices: string[];
  closerAndSignoffSlices: string[];
  domainLexicon: string[];
}

const CORE_ECNU_LEXICON = [
  '追求卓越，引领未来',
  '教育学部精神',
  '未来教育引领者',
  '学思践悟',
  '启智润心',
  '知行合一',
  '文科大楼',
  '文附楼',
  '田家炳教育书院',
  '孟宪承书院',
  '丽娃河',
  '影子校长',
  '五个一百',
  'E生引领',
  '青蓝茶叙',
  '佛年教育学讲坛',
];

function isSignoffLine(line: string): boolean {
  const trimmed = line.trim();
  return /^(?:教育学部团委宣传媒体部|未来教育引领者(?:新媒体中心)?)$/.test(trimmed)
    || /^(?:图|图片|摄影|文|文案|撰稿|编辑|美编|排版|审核|初审|复审|终审|指导教师|指导老师|来源|供稿)\s*[｜|：:]/.test(trimmed);
}

function isSubheadingParagraph(para: string): boolean {
  const trimmed = para.trim();
  if (trimmed.startsWith('## ')) {
    const text = trimmed.replace(/^##\s+/, '').trim();
    return text.length >= 3 && text.length <= 28 && !text.startsWith('——') && !isSignoffLine(text);
  }
  if (
    trimmed.length >= 4 &&
    trimmed.length <= 18 &&
    !/[。！？；：]/.test(trimmed) &&
    !trimmed.startsWith('——') &&
    !isSignoffLine(trimmed)
  ) {
    return true;
  }
  return false;
}

function cleanSubheading(para: string): string {
  return para.trim().replace(/^#+\s*/, '').trim();
}

type ArticleSample = Pick<UserArticle, 'title' | 'content' | 'tags'>;

function extractOpenerSlices(pool: ArticleSample[]): string[] {
  const slices: string[] = [];
  for (const a of pool) {
    const paras = a.content.split(/\n\n+/).map((p) => p.trim()).filter((p) => p && !isSubheadingParagraph(p) && !isSignoffLine(p));
    const first = paras[0];
    if (first && first.length >= 35 && first.length <= 240 && !slices.includes(first)) slices.push(first);
    if (slices.length >= 3) break;
  }
  return slices;
}

function extractSubheadingSlices(pool: ArticleSample[]): string[] {
  const slices: string[] = [];
  for (const a of pool) {
    for (const p of a.content.split(/\n\n+/).map((x) => x.trim()).filter(Boolean)) {
      if (isSubheadingParagraph(p)) {
        const clean = cleanSubheading(p);
        if (clean && !slices.includes(clean)) slices.push(clean);
      }
      if (slices.length >= 8) return slices;
    }
  }
  return slices;
}

function extractNarrativeSlices(pool: ArticleSample[]): string[] {
  const slices: string[] = [];
  const framingRegex = /指出|强调|分享|围绕|探讨|表示|介绍|寄语|勉励|谈到|阐述/;
  for (const a of pool) {
    const paras = a.content.split(/\n\n+/).map((p) => p.trim()).filter((p) => p && !isSubheadingParagraph(p) && !isSignoffLine(p));
    const match = paras.slice(1).find((p) => p.length >= 45 && p.length <= 220 && framingRegex.test(p) && !slices.includes(p));
    if (match) slices.push(match);
    if (slices.length >= 3) break;
  }
  return slices;
}

function extractCloserSlices(pool: ArticleSample[]): string[] {
  const slices: string[] = [];
  let signoff = '';
  for (const a of pool) {
    const paras = a.content.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
    const bodyParas = paras.filter((p) => !isSubheadingParagraph(p) && !isSignoffLine(p));
    const lastBody = bodyParas.slice(-1)[0];
    if (lastBody && lastBody.length >= 30 && lastBody.length <= 220 && !slices.includes(lastBody)) slices.push(lastBody);
    if (!signoff) {
      const articleSignoffs = paras.filter(isSignoffLine);
      if (articleSignoffs.length > 0) signoff = articleSignoffs.join('  ');
    }
    if (slices.length >= 2 && signoff) break;
  }
  slices.push(signoff || '教育学部团委宣传媒体部 / 文案｜ / 排版｜ / 指导教师｜');
  return slices;
}

const styleProfileCache = new Map<string, DistilledStyleProfile>();

function buildStyleCacheKey(sourcePool: ArticleSample[], normalizedTopic: string, lexicon: readonly string[]): string {
  const firstTitle = sourcePool[0]?.title ?? '';
  const lastTitle = sourcePool[sourcePool.length - 1]?.title ?? '';
  return `${sourcePool.length}:${firstTitle}:${lastTitle}:${normalizedTopic}:${lexicon.slice(0, 6).join('|')}`;
}

function storeStyleCache(key: string, profile: DistilledStyleProfile): DistilledStyleProfile {
  if (styleProfileCache.size >= 16) {
    const oldestKey = styleProfileCache.keys().next().value;
    if (oldestKey !== undefined) styleProfileCache.delete(oldestKey);
  }
  styleProfileCache.set(key, profile);
  return profile;
}

function buildDomainLexicon(topArticles: ArticleSample[], lexiconPool: readonly string[]): string[] {
  const baseLexicon = lexiconPool.length > 0 ? lexiconPool : CORE_ECNU_LEXICON;
  const corpusText = topArticles.map((a) => `${a.title}\n${a.content}`).join('\n');
  return [
    ...baseLexicon.filter((term) => corpusText.includes(term)),
    ...baseLexicon.filter((term) => !corpusText.includes(term)),
  ].slice(0, 12);
}

export function distillStyleFromArticles(
  articles: ArticleSample[],
  queryOrTopic?: string,
  customLexicon?: readonly string[],
): DistilledStyleProfile {
  const sourcePool = articles.length > 0 ? articles : BUILTIN_ARTICLES;
  const normalizedTopic = (queryOrTopic ?? '').trim();
  const activeLexicon = customLexicon?.length ? customLexicon : getCachedEditorialProfile().domainLexicon;
  const cacheKey = buildStyleCacheKey(sourcePool, normalizedTopic, activeLexicon);
  const cached = styleProfileCache.get(cacheKey);
  if (cached) return cached;

  const tokens = tokenizeChineseQuery(normalizedTopic);
  const scored = tokens.length > 0
    ? scoreDocumentsBM25(sourcePool, normalizedTopic)
    : sourcePool.map((doc) => ({ doc, score: 0 }));

  const topArticles = scored.slice(0, 5).map((item) => item.doc);
  const fallbackScanPool = [
    ...topArticles,
    ...scored.slice(5).map((item) => item.doc),
    ...(sourcePool === BUILTIN_ARTICLES ? [] : BUILTIN_ARTICLES),
  ];
  const matchedTitles = [...new Set(topArticles.map((a) => a.title.trim()).filter(Boolean))].slice(0, 5);

  return storeStyleCache(cacheKey, {
    matchedTitles,
    openerSlices: extractOpenerSlices(fallbackScanPool),
    subheadingSlices: extractSubheadingSlices(fallbackScanPool),
    narrativeAndQuoteSlices: extractNarrativeSlices(fallbackScanPool),
    closerAndSignoffSlices: extractCloserSlices(fallbackScanPool),
    domainLexicon: buildDomainLexicon(topArticles, activeLexicon),
  });
}

export function formatDistilledStylePrompt(profile: DistilledStyleProfile): string {
  const titles = profile.matchedTitles.slice(0, 3).join('；').slice(0, 75);
  const opener = (profile.openerSlices[0] ?? '').slice(0, 75);
  const subheadings = profile.subheadingSlices.slice(0, 5).join(' / ').slice(0, 50);
  const narrative = (profile.narrativeAndQuoteSlices[0] ?? '').slice(0, 65);
  const signoff = (profile.closerAndSignoffSlices.slice(-1)[0] ?? '').slice(0, 36);
  const lexicon = profile.domainLexicon.slice(0, 8).join('、').slice(0, 45);
  return [
    '【工作台范文库动态文风与表达范式】',
    `- 参考标题：${titles}`,
    `- 开篇导语示范：${opener}`,
    `- 常用对仗小标题：${subheadings}`,
    `- 叙事与落款习惯：${narrative}${narrative && signoff ? '；' : ''}${signoff}`,
    `- 学部常用语汇：${lexicon}`,
    '- 写作提示：请自然融入标题格局、开篇语感与四字对仗小标题；文末统一用「教育学部团委宣传媒体部 / 文案｜ / 排版｜ / 指导教师｜」且人名默认留空，届次时间地点等以本轮输入为准。',
  ].join('\n');
}

export async function loadDistilledStylePromptForTopic(topic: string): Promise<string> {
  const activeProfile = await loadActiveEditorialProfile();
  let userArticles: UserArticle[] = [];
  try {
    userArticles = await getAllUserArticles();
  } catch {
    userArticles = [];
  }
  const articlePool = userArticles.length > 0 ? userArticles : BUILTIN_ARTICLES;
  return formatDistilledStylePrompt(distillStyleFromArticles(articlePool, topic, activeProfile.domainLexicon));
}
