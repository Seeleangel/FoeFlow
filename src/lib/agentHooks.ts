import { hashText, stableJson, type EditorialSession, type ToolResult } from '@/lib/editorialTypes';
import type { ToolExecution, ToolExecutionContext } from '@/lib/agentExecutor';
import type { StreamToolCall } from '@/lib/streamChat';

export interface HookTurnContext {
  turn: number;
  session: EditorialSession;
  workflow: ToolExecutionContext['workflow'];
  auditState?: ToolExecutionContext['auditState'];
  runExecutedTools: ReadonlySet<string>;
}

export interface HookToolCallContext extends HookTurnContext {
  call: StreamToolCall;
  allowedTools: ReadonlySet<string>;
}

export interface BeforeToolCallDecision {
  block?: { status: ToolResult['status']; code: string; message?: string };
}

export interface AfterToolCallDecision {
  stopReason?: string;
  diagnostic?: { owner: string; code: string; message: string };
}

export interface AgentLoopHook {
  name: string;
  beforeTurn?: (ctx: HookTurnContext) => { reminder?: string } | void;
  beforeToolCall?: (ctx: HookToolCallContext) => BeforeToolCallDecision | void;
  afterToolCall?: (ctx: HookToolCallContext & { execution: ToolExecution; previousCandidateHash?: string }) => AfterToolCallDecision | void;
  onSteering?: () => void;
}

const ONCE_PER_AUTHORING_RUN = new Set(['search', 'web_search', 'write', 'edit_draft', 'layout']);

/**
 * Keeps the static tool schema immutable for KV-cache hits while still preventing duplicate tool loops
 * inside a single authoring run via runtime hooks & tail reminders.
 */
export function createRunDedupeHook(workflow: ToolExecutionContext['workflow']): AgentLoopHook {
  const executedThisTurnWindow = new Set<string>();
  return {
    name: 'run_dedupe',
    onSteering() {
      executedThisTurnWindow.clear();
    },
    beforeTurn(ctx) {
      for (const name of ctx.runExecutedTools) executedThisTurnWindow.add(name);
      if (workflow !== 'authoring' || !executedThisTurnWindow.size) return;
      const doneList = [...executedThisTurnWindow].join('、');
      return {
        reminder: `本轮已执行过：${doneList}；如无必要请勿重复调用同类工具，直接推进下一步或向用户汇报。`,
      };
    },
    beforeToolCall(ctx) {
      if (workflow !== 'authoring') return;
      if (!ONCE_PER_AUTHORING_RUN.has(ctx.call.name)) return;
      if (!executedThisTurnWindow.has(ctx.call.name)) return;
      // Allow re-trying edit_draft if the previous edit attempt failed target matching.
      if (ctx.call.name === 'edit_draft') return;
      return {
        block: {
          status: 'no_progress',
          code: `${ctx.call.name}_already_executed`,
          message: `本轮已执行过 ${ctx.call.name}，跳过重复调用。`,
        },
      };
    },
    afterToolCall(ctx) {
      if (workflow !== 'authoring') return;
      if (ctx.call.name === 'search' || ctx.call.name === 'web_search') {
        executedThisTurnWindow.add(ctx.call.name);
        return;
      }
      if (
        (ctx.call.name === 'write' || ctx.call.name === 'layout') &&
        ctx.execution.result.status === 'progress'
      ) {
        executedThisTurnWindow.add(ctx.call.name);
      }
    },
  };
}

/**
 * Enforces delivery-stage invariants (blocks unregistered tools & skips redundant layout when current HTML exists).
 */
export function createDeliveryGuardHook(): AgentLoopHook {
  return {
    name: 'delivery_guard',
    beforeToolCall(ctx) {
      if (
        ctx.call.name === 'layout' &&
        ctx.workflow === 'delivery' &&
        ctx.session.candidate &&
        ctx.session.layout &&
        ctx.session.layout.contentHash === ctx.session.candidate.contentHash &&
        !ctx.session.layout.fallbackReason
      ) {
        return { block: { status: 'no_progress', code: 'layout_reused' } };
      }
      if (ctx.workflow !== 'audit_only' && !ctx.allowedTools.has(ctx.call.name)) {
        return { block: { status: 'rejected', code: 'tool_not_available' } };
      }
    },
  };
}

/**
 * OpenCode-inspired doom-loop detector:
 * Stops oscillating or stuck loops early instead of burning through all turns.
 */
export function createDoomLoopHook(): AgentLoopHook {
  const recentFingerprints: string[] = [];
  const consecutiveStuckByTool = new Map<string, number>();

  return {
    name: 'doom_loop_detector',
    onSteering() {
      recentFingerprints.length = 0;
      consecutiveStuckByTool.clear();
    },
    afterToolCall(ctx) {
      const argsKey = hashText(stableJson(ctx.call.parsedArguments ?? ctx.call.arguments ?? ''));
      const candidateHash = ctx.execution.session.candidate?.contentHash ?? '';
      const status = ctx.execution.result.status;
      const code = ctx.execution.result.code;
      const fingerprint = `${ctx.call.name}:${argsKey}:${status}:${code}:${candidateHash}`;
      recentFingerprints.push(fingerprint);

      const isStuckOutcome =
        status === 'failed' ||
        status === 'rejected' ||
        (status === 'no_progress' && ctx.call.name !== 'search' && ctx.call.name !== 'audit');

      if (isStuckOutcome) {
        const sameCallCount = recentFingerprints.filter(fp => fp === fingerprint).length;
        const toolCount = (consecutiveStuckByTool.get(ctx.call.name) ?? 0) + 1;
        consecutiveStuckByTool.set(ctx.call.name, toolCount);
        if (sameCallCount >= 2 || toolCount >= 3) {
          return {
            stopReason: 'doom_loop',
            diagnostic: {
              owner: 'loop:doom_loop_detector',
              code: 'doom_loop_detected',
              message: `检测到工具 ${ctx.call.name} 连续重复无进展（${code}），已提前中止循环。`,
            },
          };
        }
      } else if (status === 'progress') {
        consecutiveStuckByTool.set(ctx.call.name, 0);
      }

      // Detect exact oscillation (e.g., identical alternating 2-step cycle repeating 4+ times)
      if (recentFingerprints.length >= 6) {
        const len = recentFingerprints.length;
        if (
          recentFingerprints[len - 1] === recentFingerprints[len - 3] &&
          recentFingerprints[len - 3] === recentFingerprints[len - 5] &&
          recentFingerprints[len - 2] === recentFingerprints[len - 4] &&
          recentFingerprints[len - 4] === recentFingerprints[len - 6]
        ) {
          return {
            stopReason: 'doom_loop',
            diagnostic: {
              owner: 'loop:doom_loop_detector',
              code: 'doom_loop_detected',
              message: `检测到工具调用陷入周期性振荡循环（${ctx.call.name}），已提前中止。`,
            },
          };
        }
      }
    },
  };
}
