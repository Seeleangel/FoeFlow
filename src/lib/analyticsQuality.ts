import type { AgentRunRow } from './analytics';
import type { AuditRecord } from '@/types';
import { aggregateAuditFeedback, auditIssueId } from './auditFeedback';
import type { RunReport } from './editorialTypesV3';

export function computeQuality(audits: AuditRecord[], runs: AgentRunRow[]) {
  const totalIssues = audits.reduce((sum, audit) => sum + audit.resultJson.issues.length, 0);
  const markedIssues = audits.reduce((sum, audit) => sum + audit.resultJson.issues.filter(issue => audit.feedback[auditIssueId(issue)]).length, 0);
  const reasonCodes: Record<string, number> = {};
  for (const audit of audits) {
    for (const feedback of Object.values(audit.feedback)) {
      if (feedback.status !== 'rejected') continue;
      const code = feedback.reasonCode ?? 'unclassified';
      reasonCodes[code] = (reasonCodes[code] ?? 0) + 1;
    }
  }
  const gateMap = new Map<string, { code: string; count: number; blocks: number }>();
  for (const run of runs) {
    if (!run.stop_code) continue;
    const row = gateMap.get(run.stop_code) ?? { code: run.stop_code, count: 0, blocks: 0 };
    row.count++;
    row.blocks += run.gate_block_count;
    gateMap.set(run.stop_code, row);
  }
  const rework: Record<string, number> = {};
  for (const run of runs) rework[run.rework_round] = (rework[run.rework_round] ?? 0) + 1;
  return {
    coverage: totalIssues ? markedIssues / totalIssues : null,
    totalIssues,
    markedIssues,
    ruleStats: aggregateAuditFeedback(audits),
    reasonCodes,
    gatePareto: [...gateMap.values()].sort((a, b) => b.count - a.count),
    rework,
  };
}

export interface Pricing { inputPer1k: number; outputPer1k: number }

function percentile(values: number[], ratio: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * ratio))];
}

export function computeCost(runs: AgentRunRow[], audits: AuditRecord[], deliveredSessions: Set<string>, pricing?: Pricing) {
  const modelTokens = new Map<string, { input: number; output: number }>();
  const addModel = (model: string, input: number, output: number) => {
    const current = modelTokens.get(model) ?? { input: 0, output: 0 };
    current.input += input;
    current.output += output;
    modelTokens.set(model, current);
  };
  let totalTokens = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let deliveryInput = 0;
  let deliveryOutput = 0;
  for (const run of runs) {
    totalTokens += run.total_tokens;
    const models = JSON.parse(run.models_json || '[]') as string[];
    const report = run.report_json ? JSON.parse(run.report_json) as RunReport : undefined;
    const calls = Array.isArray(report?.modelCalls) ? report.modelCalls : [];
    if (calls.length) {
      for (const call of calls) {
        const input = call.usage?.promptTokens ?? 0;
        const output = call.usage?.completionTokens ?? 0;
        inputTokens += input;
        outputTokens += output;
        addModel(call.responseModelName ?? call.modelName ?? models[0] ?? 'unknown', input, output);
        if (deliveredSessions.has(run.session_id)) { deliveryInput += input; deliveryOutput += output; }
      }
    } else {
      for (const model of models.length ? models : ['unknown']) addModel(model, run.total_tokens, 0);
      if (deliveredSessions.has(run.session_id)) deliveryInput += run.total_tokens;
    }
  }
  for (const audit of audits) {
    const tokens = audit.usage?.totalTokens ?? 0;
    const input = audit.usage?.promptTokens ?? 0;
    const output = audit.usage?.completionTokens ?? 0;
    totalTokens += tokens;
    inputTokens += input;
    outputTokens += output;
    addModel(audit.modelName ?? 'unknown', input, output);
    if (audit.sessionId && deliveredSessions.has(audit.sessionId)) { deliveryInput += input; deliveryOutput += output; }
  }
  const deliveryTokens = [...deliveredSessions].reduce((sum, sessionId) => {
    const runTokens = runs.filter(run => run.session_id === sessionId).reduce((value, run) => value + run.total_tokens, 0);
    const auditTokens = audits.filter(audit => audit.sessionId === sessionId).reduce((value, audit) => value + (audit.usage?.totalTokens ?? 0), 0);
    return sum + runTokens + auditTokens;
  }, 0);
  const perDeliveryTokens = deliveredSessions.size ? deliveryTokens / deliveredSessions.size : null;
  const amount = (input: number, output: number) => pricing ? input * pricing.inputPer1k / 1000 + output * pricing.outputPer1k / 1000 : undefined;
  return {
    totalTokens,
    perModel: [...modelTokens.entries()].map(([model, tokens]) => ({ model, tokens: tokens.input + tokens.output, amount: amount(tokens.input, tokens.output) })),
    p50LatencyMs: percentile([...runs.map(run => run.latency_ms), ...audits.map(audit => audit.latencyMs).filter((value): value is number => value !== null)], 0.5),
    p95LatencyMs: percentile([...runs.map(run => run.latency_ms), ...audits.map(audit => audit.latencyMs).filter((value): value is number => value !== null)], 0.95),
    perDeliveryTokens,
    perDeliveryAmount: perDeliveryTokens === null ? undefined : amount(deliveryInput / deliveredSessions.size, deliveryOutput / deliveredSessions.size),
    amount: amount(inputTokens, outputTokens),
  };
}

function jaccard(left: Set<string>, right: Set<string>): number {
  const union = new Set([...left, ...right]);
  return union.size ? [...left].filter(value => right.has(value)).length / union.size : 1;
}

export function computeOnlineStability(audits: AuditRecord[]) {
  const groups = new Map<string, Set<string>[]>();
  for (const audit of audits) {
    if (!audit.inputHash || !audit.promptHash || (audit.resultJson.parseStatus ?? 'ok') === 'failed') continue;
    const key = `${audit.inputHash}:${audit.promptHash}:${audit.modelName ?? 'unknown'}`;
    const set = new Set(audit.resultJson.issues.map(issue => issue.ruleId).filter((id): id is string => !!id));
    groups.set(key, [...(groups.get(key) ?? []), set]);
  }
  const scores = [...groups.values()].filter(group => group.length > 1).flatMap(group => {
    const pairs: number[] = [];
    for (let left = 0; left < group.length; left++) for (let right = left + 1; right < group.length; right++) pairs.push(jaccard(group[left], group[right]));
    return pairs;
  });
  return { groups: [...groups.values()].filter(group => group.length > 1).length, averageJaccard: scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : null };
}

export function comparePromptVariants(runs: AgentRunRow[]) {
  const groups = new Map<string, AgentRunRow[]>();
  for (const run of runs) {
    const key = `${run.input_hash}:${run.models_json}`;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  return [...groups.entries()].flatMap(([key, group]) => {
    const variants = new Map<string, AgentRunRow[]>();
    for (const run of group) variants.set(run.prompt_hashes_json, [...(variants.get(run.prompt_hashes_json) ?? []), run]);
    if (variants.size < 2) return [];
    return [{
      key,
      insufficient: [...variants.values()].some(items => items.length < 2),
      variants: [...variants.entries()].map(([promptHash, items]) => ({
        promptHash,
        runs: items.length,
        readyRate: items.filter(run => run.outcome === 'ready').length / items.length,
        averageRework: items.reduce((sum, run) => sum + run.rework_round, 0) / items.length,
        totalTokens: items.reduce((sum, run) => sum + run.total_tokens, 0),
        gateRate: items.filter(run => run.gate_block_count > 0).length / items.length,
      })),
    }];
  });
}
