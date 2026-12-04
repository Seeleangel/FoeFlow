import { deriveGaps } from '@/lib/editorialGaps';
import type { EditorialSession, EvidenceRef, InformationRequirement, TaskContract } from '@/lib/editorialTypes';

export const FICTION_DECISION_NOTE = '编辑明确允许虚构事实素材';
export const DIRECT_WRITE_DECISION_NOTE = '编辑明确要求直接写，不再追问';

export type EditorialGenre = 'seasonal_or_knowledge' | 'narrative_or_tribute' | 'event_or_notice';

export function isWritingRequest(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length <= 4) return false;
  if (/^(?:你好|您好|hi|hello|在吗|随便聊聊|你是谁|你能做什么|有什么功能)[!！。？?\s]*$/i.test(trimmed)) return false;
  return /写|生成|创作|推文|文章|稿|预热|通知|指南|回顾|总结|报道|分享|致敬|介绍|科普|节气|节日|活动|论坛|读书会/.test(trimmed);
}

export function classifyEditorialGenre(text: string): EditorialGenre {
  const hasExplicitEvent = /举办|开展.*活动|报名方式|讲座预告|论坛预热|招新|招募/.test(text);
  if (!hasExplicitEvent && /节气|小寒|大寒|立春|雨水|惊蛰|春分|清明|谷雨|立夏|小满|芒种|夏至|小暑|大暑|立秋|处暑|白露|秋分|寒露|霜降|立冬|小雪|大雪|冬至|科普|指南|贴士|干货|攻略|养生|书单|备考|热饮|取暖/.test(text)) {
    return 'seasonal_or_knowledge';
  }
  if (!hasExplicitEvent && /感恩|致敬|守护者|同窗|情谊|心得|随笔|日记|故事|风采|寄语|祝福|纪念|师恩|毕业季|元旦|妇女节|劳动节|青年节|教师节|中秋|国庆/.test(text)) {
    return 'narrative_or_tribute';
  }
  return 'event_or_notice';
}

function latestEditorRecord(s: EditorialSession) {
  for (let i = s.evidence.length - 1; i >= 0; i--) {
    const record = s.evidence[i];
    if (record?.kind === 'editor_message') return record;
  }
  return undefined;
}

function latestEditorRef(s: EditorialSession): EvidenceRef | undefined {
  const evidence = latestEditorRecord(s);
  return evidence ? { evidenceId: evidence.id, revision: evidence.revision, start: 0, end: evidence.text.length, quote: evidence.text } : undefined;
}
export function hasUploadedMaterial(s: EditorialSession): boolean {
  return (
    s.evidence.some(e => e.kind === 'import' && e.provenance.documentId?.startsWith('upload:') && e.text.trim().length > 0) ||
    (s.sessionImages ?? []).some(img => img.kind === 'uploaded' && Boolean(img.src))
  );
}
export function explicitWriteBypass(s: EditorialSession): boolean {
  if (hasUploadedMaterial(s)) return true;
  if ((s.gapDecisions ?? []).some(d => d.kind === 'proceed' && d.note === DIRECT_WRITE_DECISION_NOTE)) return true;
  return s.evidence.some(r => r.kind === 'editor_message' && /别问|别再问|不要追问|无需追问|不用追问|直接写/.test(r.text));
}
function requirement(id: string, audience: boolean, refs: EvidenceRef[], genre: EditorialGenre): InformationRequirement {
  if (audience) {
    if (genre === 'seasonal_or_knowledge') {
      return {
        id, selector: { scopeId: id, predicate: 'reader_and_scenario' },
        label: '内容切入角度与目标受众',
        reason: '明确这篇节气/科普推文的校园结合点与行文基调',
        refs, necessity: 'blocking', resolution: 'supply_fact', whyNeeded: '确定内容表达与读者共鸣方向',
      };
    }
    if (genre === 'narrative_or_tribute') {
      return {
        id, selector: { scopeId: id, predicate: 'reader_and_scenario' },
        label: '目标读者与情感基调',
        reason: '明确文章面向的读者群体与整体情感氛围',
        refs, necessity: 'blocking', resolution: 'supply_fact', whyNeeded: '确定叙事口吻与情感共鸣点',
      };
    }
    return {
      id, selector: { scopeId: id, predicate: 'reader_and_scenario' },
      label: '目标读者与使用场景',
      reason: '明确文章给谁看、在什么场景使用',
      refs, necessity: 'blocking', resolution: 'supply_fact', whyNeeded: '确定内容表达与读者动作',
    };
  }
  if (genre === 'narrative_or_tribute') {
    return {
      id, selector: { scopeId: id, predicate: 'event_facts' },
      label: '典型人物或校园场景细节',
      reason: '可指定想重点描写的真实人物/故事，或授权基于常见校园场景创作',
      refs, necessity: 'blocking', resolution: 'supply_fact', whyNeeded: '丰富文章画面感与真实细节',
    };
  }
  return {
    id, selector: { scopeId: id, predicate: 'event_facts' },
    label: '事实素材（时间、地点、人物、数据、报名方式等）',
    reason: '没有事实素材时不能代替用户编造事件细节',
    refs, necessity: 'blocking', resolution: 'supply_fact', whyNeeded: '形成可核验的正文事实',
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
  const genre = classifyEditorialGenre(`${s.task.objective || ''} ${refs.quote}`);
  const task: TaskContract = structuredClone(s.task);
  if (!task.readerAction?.trim() && !task.requirements.some(item => item.id === 'intake:audience')) {
    task.requirements.push(requirement('intake:audience', true, [refs], genre));
  }
  if (genre !== 'seasonal_or_knowledge') {
    const hasFactMaterial = s.claims.some(claim => claim.epistemic === 'supported' && claim.visibility === 'public') || task.intents.includes('example');
    const hasFactRequirement = task.requirements.some(item => item.id === 'intake:facts' || item.id !== 'intake:audience' && item.necessity === 'blocking' && item.resolution === 'supply_fact');
    if (!hasFactMaterial && !hasFactRequirement) {
      task.requirements.push(requirement('intake:facts', false, [refs], genre));
    }
  }
  const changed = task.requirements.length !== s.task.requirements.length;
  return changed ? { ...s, task: { ...task, revision: task.revision + 1 }, revision: s.revision + 1 } : s;
}
