import { loadSettings } from '@/lib/settingsStorage';
import type { AppSettings } from '@/types';

export type ModelStage = 'stream' | 'write' | 'audit' | 'review' | 'layout' | 'mapping' | 'preflight' | 'repair';

const LIGHTWEIGHT_STAGES = new Set<ModelStage>(['audit', 'review', 'mapping', 'preflight', 'repair']);

/**
 * Resolve model override per pipeline stage while preserving user's primary model as fallback.
 * Returns undefined when no model name is available so callers can delegate to streamChat defaults.
 */
export function resolveStageModel(
  stage: ModelStage,
  settings?: Pick<AppSettings, 'modelName' | 'fastModelName' | 'layoutModelName'>,
): string | undefined {
  const base = settings?.modelName?.trim() || '';
  if (LIGHTWEIGHT_STAGES.has(stage)) {
    const fast = settings?.fastModelName?.trim();
    return fast || base || undefined;
  }
  if (stage === 'layout') {
    const layout = settings?.layoutModelName?.trim();
    return layout || base || undefined;
  }
  return base || undefined;
}

/** Load stage-specific model name from settings, returning undefined cleanly if DB is unavailable. */
export async function loadStageModel(stage: ModelStage): Promise<string | undefined> {
  try {
    const settings = await loadSettings();
    return resolveStageModel(stage, settings);
  } catch {
    return undefined;
  }
}
