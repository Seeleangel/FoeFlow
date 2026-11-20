import { deriveGaps } from './editorialGaps';
import type { EditorialSession, EvidenceRef, InformationRequirement, TaskContract } from './editorialTypes';

export const FICTION_DECISION_NOTE = '编辑明确允许虚构事实素材';
export const DIRECT_WRITE_DECISION_NOTE = '编辑明确要求直接写，不再追问';

function latestEditorRef(s: EditorialSession): EvidenceRef | undefined {
  const evidence = [...s.evidence].reverse().find(record => record.kind === 'editor_message');
  return evidence ? { evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text } : undefined;
}
export function explicitWriteBypass(s: EditorialSession): boolean {
  const text = [...s.evidence].reverse().find(record => record.kind === 'editor_message')?.text ?? '';
  return /别问|别再问|不要追问|无需追问|不用追问|直接写/.test(text);
}
function requirement(id: string, audience: boolean, refs: EvidenceRef[]): InformationRequirement {
  return {
    id, selector: { scopeId: id, predicate: audience ? 'reader_and_scenario' : 'event_facts' },
    label: audience ? '目标读者与使用场景' : '事实素材（时间、地点、人物、数据、报名方式等）',
    reason: audience ? '明确文章给谁看、在什么场景使用' : '没有事实素材时不能代替用户编造事件细节',
    refs, necessity: 'blocking', resolution: 'supply_fact', whyNeeded: audience ? '确定内容表达与读者动作' : '形成可核验的正文事实',
  };
}

/** Program-owned minimum intake. Model extraction may add detail, but cannot remove this floor. */
export function applyRequirementGate(s: EditorialSession): EditorialSession {
  if (s.candidate || s.mode === 'audit_only') return s;
  const refs = latestEditorRef(s);
  if (!refs) return s;
  if (explicitWriteBypass(s)) {
    const existing = new Set((s.gapDecisions ?? []).map(decision => decision.id));
    const decisions = deriveGaps(s).filter(gap => gap.blocking && (gap.state === 'open' || gap.state === 'asked')).flatMap(gap => {
      const id = 'gd-direct-' + gap.id;
      return existing.has(id) ? [] : [{ id, gapId: gap.id, by: 'editor' as const, kind: 'proceed' as const, refs: [refs], note: DIRECT_WRITE_DECISION_NOTE, createdAt: new Date().toISOString() }];
    });
    return decisions.length ? { ...s, gapDecisions: [...(s.gapDecisions ?? []), ...decisions], revision: s.revision + 1 } : s;
  }
  const task: TaskContract = structuredClone(s.task);
  if (!task.readerAction?.trim() && !task.requirements.some(item => item.id === 'intake:audience')) task.requirements.push(requirement('intake:audience', true, [refs]));
  const hasFactMaterial = s.claims.some(claim => claim.epistemic === 'supported' && claim.visibility === 'public') || task.intents.includes('example');
  const hasFactRequirement = task.requirements.some(item => item.id === 'intake:facts' || item.id !== 'intake:audience' && item.necessity === 'blocking' && item.resolution === 'supply_fact');
  if (!hasFactMaterial && !hasFactRequirement) task.requirements.push(requirement('intake:facts', false, [refs]));
  const changed = task.requirements.length !== s.task.requirements.length;
  return changed ? { ...s, task: { ...task, revision: task.revision + 1 }, revision: s.revision + 1 } : s;
}
