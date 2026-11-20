export type AgentRuntimeMode = 'legacy' | 'loop';
const KEY = 'foeflow-agent-runtime';
export function getAgentRuntimeMode(): AgentRuntimeMode {
  try { return globalThis.localStorage?.getItem(KEY) === 'loop' ? 'loop' : 'legacy'; } catch { return 'legacy'; }
}
export function setAgentRuntimeMode(mode: AgentRuntimeMode): void {
  try { globalThis.localStorage?.setItem(KEY, mode); } catch { /* keep legacy behavior when storage is unavailable */ }
}
