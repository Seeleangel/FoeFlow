import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { JSDOM } from 'jsdom';
import { compareLayoutReports, scoreLayoutRuns, type LayoutGolden, type LayoutRun } from './score';

function parseArgs(argv: string[]) {
  const values: Record<string, string> = {};
  let mock = false;
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--mock') { mock = true; continue; }
    if (!['--golden', '--output', '--apiUrl', '--modelName'].includes(flag) || !argv[index + 1]) throw new Error('invalid_arguments');
    values[flag.slice(2)] = argv[++index];
  }
  return { mock, golden: values.golden ?? 'scripts/layout-eval/golden/samples.json', output: values.output ?? `scripts/layout-eval/reports/layout-${Date.now()}`, apiUrl: values.apiUrl ?? 'https://chat.ecnu.edu.cn/open/api/v1/chat/completions', modelName: values.modelName ?? 'ecnu-max' };
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env) {
  const options = parseArgs(argv);
  const apiKey = options.mock ? 'mock-only' : env.ECNU_API_KEY;
  if (!apiKey) throw new Error('credential_required_in_environment');
  const goldenBytes = await readFile(resolve(options.golden));
  const articles = JSON.parse(goldenBytes.toString('utf8')) as LayoutGolden[];
  if (!Array.isArray(articles) || articles.length < 6 || articles.length > 8 || articles.some(article => !article.id || !article.title || !article.text || typeof article.mockHtml !== 'string')) throw new Error('invalid_golden');
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, DOMParser: dom.window.DOMParser, Node: dom.window.Node, Element: dom.window.Element, HTMLElement: dom.window.HTMLElement, Document: dom.window.Document });
  const [{ createFreeLayoutStamp }, { renderPublicDocument }, { getDefaultTheme }, { parseContentBlocks }, { artifactContentHash }, { callSchoolLLM }] = await Promise.all([
    import('@/lib/freeLayout'), import('@/lib/editorialRender'), import('@/lib/themeLoader'), import('@/lib/editorialDocument'), import('@/lib/editorialTypes'), import('@/lib/apiClient'),
  ]);
  const runs: LayoutRun[] = [];
  for (const article of articles) {
    const document = { title: article.title, bodyMarkdown: article.text, blocks: parseContentBlocks(article.text), assets: [], contentHash: artifactContentHash(article.title, article.text) };
    let raw = article.mockHtml;
    let tokens = article.text.length + article.mockHtml.length;
    if (!options.mock) {
      const response = await callSchoolLLM([
        { role: 'system', content: '只输出一个 article HTML。保持标题和每段正文逐字不变，使用秀米兼容的内联排版。' },
        { role: 'user', content: JSON.stringify(document) },
      ], 0.2, 4096, undefined, { apiUrl: options.apiUrl, apiKey, modelName: options.modelName });
      raw = response.content;
      tokens = response.usage?.totalTokens ?? 0;
    }
    let free;
    try { free = createFreeLayoutStamp(raw, document); }
    catch {
      const { measureXiumiHtml, xssCount } = await import('@/lib/xiumiHtml');
      runs.push({ articleId: article.id, mode: 'free', htmlValid: false, whitelistPassed: false, contentRetention: 0, xssBlocked: xssCount(raw), repairCount: 0, tokens, ...measureXiumiHtml(raw, document) });
      continue;
    }
    runs.push({ articleId: article.id, mode: 'free', htmlValid: free.stats.htmlValid, whitelistPassed: free.stats.whitelistPassed, contentRetention: free.stats.contentRetention, xssBlocked: free.stats.xssBlocked, repairCount: free.stats.repairCount, tokens, rawHtmlValid: free.stats.rawHtmlValid, rawWhitelistPassed: free.stats.rawWhitelistPassed, rawContentRetention: free.stats.rawContentRetention });
    const template = renderPublicDocument(document, getDefaultTheme());
    const { xiumiViolations, measureXiumiHtml } = await import('@/lib/xiumiHtml');
    const templateRaw = measureXiumiHtml(template.html, document);
    runs.push({ articleId: article.id, mode: 'template', htmlValid: templateRaw.rawHtmlValid, whitelistPassed: xiumiViolations(template.html).length === 0, contentRetention: 1, xssBlocked: 0, repairCount: 0, tokens: 0, whitelistIssues: xiumiViolations(template.html), ...templateRaw });
  }
  const free = scoreLayoutRuns(runs.filter(run => run.mode === 'free'));
  const template = scoreLayoutRuns(runs.filter(run => run.mode === 'template'));
  const report = { schemaVersion: 1, createdAt: new Date().toISOString(), mode: options.mock ? 'mock' : 'real', goldenSha256: createHash('sha256').update(goldenBytes).digest('hex'), comparison: compareLayoutReports(free, template), runs };
  const output = resolve(options.output + '.json');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report, null, 2) + '\n', 'utf8');
  const summary = { status: 'ok', articles: articles.length, free, template, output };
  console.log(JSON.stringify(summary));
  return summary;
}
