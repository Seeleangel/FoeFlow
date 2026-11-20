import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { AUDIT_RULE_IDS } from '@/types';
import { buildAuditPrompt, callSchoolLLM } from '@/lib/apiClient';
import { parseAuditResult } from '@/lib/auditParser';
import { DEFAULT_PROMPTS } from '@/lib/promptStorage';
import {
  compareReports, renderComparisonMarkdown, renderMarkdown, scoreAuditRuns,
  type AuditReport, type AuditRun, type GoldenArticle,
} from './score';

const DEFAULT_API_URL = 'https://chat.ecnu.edu.cn/open/api/v1/chat/completions';
const DEFAULT_MODEL = 'ecnu-max';
const TEMPERATURE = 0.2;
const MAX_TOKENS = 4096;

interface Options {
  mock: boolean;
  compare?: [string, string];
  rescore?: string;
  golden: string;
  output: string;
  modelName: string;
  apiUrl: string;
  concurrency: number;
  retries: number;
  repeat: number;
  promptFile?: string;
}

export function parseArgs(argv: string[]): Options {
  let mock = false;
  let compare: [string, string] | undefined;
  const values: Record<string, string> = {};
  const valueFlags = new Set(['golden', 'output', 'modelName', 'apiUrl', 'concurrency', 'retries', 'repeat', 'rescore', 'promptFile']);
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index];
    if (flag === '--mock') { mock = true; continue; }
    if (flag === '--real') { continue; }
    if (flag === '--compare') {
      const before = argv[++index];
      const after = argv[++index];
      if (!before || !after || before.startsWith('--') || after.startsWith('--')) throw new Error('invalid_arguments');
      compare = [before, after];
      continue;
    }
    if (!flag.startsWith('--') || !valueFlags.has(flag.slice(2)) || !argv[index + 1] || argv[index + 1].startsWith('--')) {
      throw new Error('invalid_arguments');
    }
    values[flag.slice(2)] = argv[++index];
  }
  const concurrency = Number(values.concurrency ?? 3);
  const retries = Number(values.retries ?? 1);
  const repeat = Number(values.repeat ?? 1);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 20 || !Number.isInteger(retries) || retries < 0 || retries > 5 || !Number.isInteger(repeat) || repeat < 1 || repeat > 20) {
    throw new Error('invalid_arguments');
  }
  return {
    mock,
    compare,
    rescore: values.rescore,
    golden: values.golden ?? 'scripts/audit-eval/golden/samples.json',
    output: values.output ?? `scripts/audit-eval/reports/audit-${Date.now()}`,
    modelName: values.modelName ?? DEFAULT_MODEL,
    apiUrl: values.apiUrl ?? DEFAULT_API_URL,
    concurrency,
    retries,
    repeat,
    promptFile: values.promptFile,
  };
}

function validateGolden(value: unknown): GoldenArticle[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error('invalid_golden');
  const ids = new Set<string>();
  for (const article of value as GoldenArticle[]) {
    if (!article.id || ids.has(article.id) || typeof article.text !== 'string' || !Array.isArray(article.expectedIssues)) throw new Error('invalid_golden');
    ids.add(article.id);
    const rules = new Set<string>();
    for (const issue of article.expectedIssues) {
      if (!AUDIT_RULE_IDS.includes(issue.ruleId as typeof AUDIT_RULE_IDS[number]) || rules.has(issue.ruleId) || !article.text.includes(issue.excerpt)) {
        throw new Error('invalid_golden');
      }
      rules.add(issue.ruleId);
    }
  }
  return value as GoldenArticle[];
}

function mockTransport(articles: GoldenArticle[]): typeof fetch {
  return async (_input, init) => {
    const body = JSON.parse(String(init?.body)) as { messages?: Array<{ content?: string }> };
    const prompt = body.messages?.at(-1)?.content || '';
    const article = articles.find((item) => prompt.includes(item.text));
    if (!article) return new Response('unknown mock article', { status: 400 });
    const issues = article.expectedIssues.map((issue) => ({
      ruleId: issue.ruleId,
      dimension: 'text',
      severity: issue.severity,
      excerpt: issue.excerpt,
      message: issue.note,
      suggestion: '按人工标注修正',
    }));
    const compact = prompt.includes('pass 只保留 ruleId 与 verdict');
    const coverage = AUDIT_RULE_IDS.map(ruleId => {
      const expected = article.expectedIssues.find(issue => issue.ruleId === ruleId);
      return { ruleId, verdict: expected ? 'fail' : 'pass', ...(expected || !compact ? { evidence: expected ? expected.note : '逐项检查后未发现问题' } : {}) };
    });
    const promptTokens = article.text.length;
    const completionTokens = coverage.reduce((total, item) => total + ('evidence' in item ? 12 : 2), 0) + issues.length * 25;
    return new Response(JSON.stringify({
      model: 'mock-model',
      choices: [{ message: { content: JSON.stringify({ coverage, issues }) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
}

async function runArticle(article: GoldenArticle, options: Options, apiKey: string, repeatIndex: number, promptTemplate: string): Promise<AuditRun> {
  const prompt = await buildAuditPrompt(article.text, [...AUDIT_RULE_IDS], promptTemplate);
  let attempts = 0;
  for (attempts = 1; attempts <= options.retries + 1; attempts++) {
    try {
      const response = await callSchoolLLM([
        { role: 'system', content: '你是一位专业的教育类公众号推文审核专家。' },
        { role: 'user', content: prompt },
      ], TEMPERATURE, MAX_TOKENS, undefined, {
        apiUrl: options.apiUrl,
        apiKey,
        modelName: options.modelName,
      });
      return {
        articleId: article.id,
        repeatIndex,
        result: parseAuditResult(response.content),
        error: null,
        usage: response.usage,
        latencyMs: response.latencyMs,
        modelName: response.modelName,
        responseModelName: response.responseModelName,
        attempts,
      };
    } catch (error) {
      if (attempts > options.retries) {
        return {
          articleId: article.id,
          repeatIndex,
          result: null,
          error: error instanceof Error ? error.message : 'unknown_error',
          usage: null,
          latencyMs: null,
          modelName: options.modelName,
          responseModelName: null,
          attempts,
        };
      }
    }
  }
  throw new Error('unreachable');
}

async function runBatch(articles: GoldenArticle[], options: Options, apiKey: string, promptTemplate: string): Promise<AuditRun[]> {
  const jobs = articles.flatMap(article => Array.from({ length: options.repeat }, (_, index) => ({ article, repeatIndex: index + 1 })));
  const runs = new Array<AuditRun>(jobs.length);
  let nextIndex = 0, completed = 0;
  const workers = Array.from({ length: Math.min(options.concurrency, jobs.length) }, async () => {
    while (nextIndex < jobs.length) {
      const index = nextIndex++;
      const job = jobs[index];
      const run = await runArticle(job.article, options, apiKey, job.repeatIndex, promptTemplate);
      runs[index] = run;
      completed++;
      console.log(`${completed}/${jobs.length} ${job.article.id} ${run.error ? 'error' : 'ok'} ${run.latencyMs ?? 0}ms`);
    }
  });
  await Promise.all(workers);
  return runs;
}

async function writeArtifacts(output: string, json: unknown, markdown: string) {
  const jsonPath = resolve(output + '.json');
  const markdownPath = resolve(output + '.md');
  await mkdir(dirname(jsonPath), { recursive: true });
  await writeFile(jsonPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
  await writeFile(markdownPath, markdown, 'utf8');
  return { jsonPath, markdownPath };
}

export async function main(argv: string[], env: Record<string, string | undefined> = process.env) {
  const options = parseArgs(argv);
  if (options.compare) {
    const before = JSON.parse(await readFile(resolve(options.compare[0]), 'utf8')) as AuditReport;
    const after = JSON.parse(await readFile(resolve(options.compare[1]), 'utf8')) as AuditReport;
    const comparison = compareReports(before, after);
    const paths = await writeArtifacts(options.output, comparison, renderComparisonMarkdown(comparison));
    const summary = { status: 'ok', mode: 'compare', rules: comparison.rules.length, ...paths };
    console.log(JSON.stringify(summary));
    return summary;
  }

  const goldenBytes = await readFile(resolve(options.golden));
  const articles = validateGolden(JSON.parse(goldenBytes.toString('utf8')));
  const goldenSha256 = createHash('sha256').update(goldenBytes).digest('hex');
  if (options.rescore) {
    const previous = JSON.parse(await readFile(resolve(options.rescore), 'utf8')) as AuditReport;
    if (previous.goldenSha256 !== goldenSha256) throw new Error('golden_mismatch');
    const scored = scoreAuditRuns(articles, previous.runs);
    const report = { ...previous, metrics: scored.metrics, badCases: scored.badCases };
    const paths = await writeArtifacts(options.output, report, renderMarkdown(report));
    const summary = { status: 'ok', mode: 'rescore', articles: report.metrics.articles, badCases: report.badCases.length, ...paths };
    console.log(JSON.stringify(summary));
    return summary;
  }
  const apiKey = options.mock ? 'mock-only' : env.ECNU_API_KEY || '';
  if (!options.mock && !apiKey) throw new Error('credential_required_in_environment');
  const promptTemplate = options.promptFile ? await readFile(resolve(options.promptFile), 'utf8') : DEFAULT_PROMPTS.auditPrompt;
  if (!promptTemplate.trim()) throw new Error('invalid_prompt');
  const originalFetch = globalThis.fetch;
  if (options.mock) globalThis.fetch = mockTransport(articles);
  let runs: AuditRun[];
  try {
    runs = await runBatch(articles, options, apiKey, promptTemplate);
  } finally {
    if (options.mock) globalThis.fetch = originalFetch;
  }
  const scored = scoreAuditRuns(articles, runs);
  const report: AuditReport = {
    schemaVersion: 1,
    createdAt: new Date().toISOString(),
    mode: options.mock ? 'mock' : 'real',
    prompt: {
      id: options.promptFile ?? 'DEFAULT_PROMPTS.auditPrompt',
      sha256: createHash('sha256').update(promptTemplate).digest('hex'),
      year: new Date().getFullYear(),
    },
    goldenSha256,
    settings: {
      modelName: options.modelName,
      responseModelNames: [...new Set(runs.map((run) => run.responseModelName).filter((name): name is string => name !== null))],
      apiUrl: options.apiUrl,
      concurrency: options.concurrency,
      retries: options.retries,
      repeat: options.repeat,
      temperature: TEMPERATURE,
      maxTokens: MAX_TOKENS,
    },
    metrics: scored.metrics,
    badCases: scored.badCases,
    runs,
  };
  const paths = await writeArtifacts(options.output, report, renderMarkdown(report));
  const summary = {
    status: 'ok',
    mode: report.mode,
    modelName: report.settings.modelName,
    responseModelNames: report.settings.responseModelNames,
    articles: report.metrics.articles,
    runCount: report.metrics.runCount,
    repeat: options.repeat,
    stability: report.metrics.stability,
    parseStatus: report.metrics.parseStatus,
    formatFailureRate: report.metrics.formatFailureRate,
    unassignedRuleIdRatio: report.metrics.unassignedRuleIdRatio,
    averageLatencyMs: report.metrics.averageLatencyMs,
    p95LatencyMs: report.metrics.p95LatencyMs,
    tokens: report.metrics.tokens,
    badCases: report.badCases.length,
    ...paths,
  };
  console.log(JSON.stringify(summary));
  return summary;
}
