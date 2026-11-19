import { callSchoolLLM } from './apiClient';
import type { AuditUsage } from '@/types';

export interface AIMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}
export type AIPurpose = 'layoutAnalyze' | 'layoutGeneration' | 'general';
export interface AIOptions {
  messages: AIMessage[];
  temperature?: number;
  maxTokens?: number;
  purpose?: AIPurpose;
  signal?: AbortSignal;
}
export interface AIResponse { content: string; usage?: AuditUsage | null; latencyMs?: number; modelName?: string; responseModelName?: string | null }

/** Model adapter; agent lifecycle and validation belong to agentRuntime. */
export async function callAI(options: AIOptions): Promise<AIResponse> {
  const purpose = options.purpose ?? 'general';
  const response = await callSchoolLLM(
    options.messages,
    options.temperature ?? (purpose === 'layoutAnalyze' ? 0.5 : undefined),
    options.maxTokens ?? (purpose === 'layoutGeneration' ? 8192 : purpose === 'layoutAnalyze' ? 1024 : undefined),
    options.signal,
  );
  return {
    content: response.content,
    usage: response.usage,
    latencyMs: response.latencyMs,
    modelName: response.modelName,
    responseModelName: response.responseModelName,
  };
}
