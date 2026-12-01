import type { EditorialSession } from '@/lib/editorialTypes';
import { gateEffectOf } from '@/lib/editorialTypes';
import type { StopAction } from '@/lib/editorialTypesV3';
import { editorialStopExplanation } from '@/lib/editorialStatus';
import { deriveGaps } from '@/lib/editorialGaps';
import { deriveFailureView } from '@/lib/editorialFailure';
import { ASSET_STATE_LABEL, PERMISSION_STATE_LABEL, formatConstraint, formatGapReason, gapStateLabel } from '@/lib/editorialDisplay';

const SECTION = 'rounded-lg border border-stone-200 bg-white p-3';
const HEADING = 'text-sm font-semibold text-stone-900';
const BODY = 'mt-1.5 text-sm text-stone-700';
const MINOR = 'text-xs text-stone-600';
const BADGE = 'ml-2 rounded-full border border-stone-300 px-2 py-0.5 text-xs font-normal text-stone-600';
const DIAGNOSTIC_COPY: Record<string, { title: string; detail: string }> = {
  requirement_is_output_or_source_task: { title: '缺少写作素材', detail: '这项写作要求还缺可核验素材，请补充资料或明确选择放行方式。' },
  missing_status_basis: { title: '素材状态缺少依据', detail: '素材的当前状态缺少可核验依据，请确认来源后再继续。' },
  unsafe_fact_snapshot: { title: '事实依据需要复核', detail: '部分事实与来源不一致，请核对正文和原始材料。' },
  invalid_artifact: { title: '正文格式需要修正', detail: '当前正文未通过结构校验，请查看技术详情定位原因。' },
  invalid_task_contract: { title: '任务信息需要补充', detail: '当前任务信息不足，请补充必要目标、素材或验收要求。' },
  invalid_extraction: { title: '素材信息提取异常', detail: '素材中的部分信息未能可靠提取，请检查原文或重试。' },
  invalid_schema: { title: '返回格式异常', detail: 'Agent 返回结构未通过校验，请查看技术详情或重试。' },
  content_key_mismatch: { title: '内容版本需要更新', detail: '正文与当前版本不一致，请重新生成或确认最新候选。' },
};
const DEFAULT_DIAGNOSTIC_COPY = { title: 'Agent 诊断待处理', detail: 'Agent 发现一项需要编辑确认的信息，请核对后处理。' };

export function editorialCheckCount(s: EditorialSession): number {
  const notes = new Set([...(s.editorialNotes ?? []), ...(s.candidate?.editorialNotes ?? []), ...(s.review?.notes ?? [])].map(note => note.text)).size;
  const allGaps = [...new Map([...s.gaps, ...deriveGaps(s)].map(gap => [gap.id, gap])).values()];
  const askableGaps = allGaps.filter(gap => gap.state !== 'resolved' && gap.state !== 'waived' && gap.askable !== false && (gap.gapClass === undefined || gap.gapClass === 'fact' || gap.gapClass === 'authorization')).length;
  const unmetConstraints = allGaps.filter(gap => gap.gapClass === 'constraint' && (gap.state === 'unmet' || gap.state === 'blocked_by_constraint')).length;
  const decisions = (s.gapDecisions ?? []).filter(decision => decision.kind === 'defer' || decision.kind === 'deny' || decision.kind === 'omit' || decision.kind === 'proceed').length;
  const failure = deriveFailureView(s);
  const human = s.task.criteria.filter(criterion => criterion.verification === 'human' && !s.humanVerifications.some(verification => verification.criterionId === criterion.id && verification.status === 'pass')).length;
  return (s.gate?.blockers.length ?? 0) + notes + askableGaps + unmetConstraints + decisions + (failure.stop ? 1 : 0) + failure.diagnostics.length + (s.candidate?.assets.length ?? 0) + s.task.sourceWaivers.length + human;
}

export function EditorialStatusPanel({ session: s, onWaiveSource, onVerify, onSelectOutput, onResolveDiagnostic, disabled = false }: {
  session: EditorialSession; onWaiveSource?: (id: string) => void; onVerify?: (id: string) => void;
  onResolveDiagnostic?: (owner: string) => void; onSelectOutput?: (output: 'candidate' | 'committed' | 'legacy') => void;
  onStopAction: (action: StopAction) => void; retryBlockedReason?: string; disabled?: boolean; canConfirm?: boolean;
}) {
  const notes = [...new Map([...(s.editorialNotes ?? []), ...(s.candidate?.editorialNotes ?? []), ...(s.review?.notes ?? [])].map(note => [note.text, note])).values()];
  const allGaps = [...new Map([...s.gaps, ...deriveGaps(s)].map(gap => [gap.id, gap])).values()];
  const gaps = allGaps.filter(gap => gap.state !== 'resolved' && gap.state !== 'waived' && gap.askable !== false && (gap.gapClass === undefined || gap.gapClass === 'fact' || gap.gapClass === 'authorization'));
  const visibleGaps = allGaps.filter(gap => gap.gapClass !== 'internal');
  const deliveryConstraints = visibleGaps.filter(gap => gap.gapClass === 'constraint' && (gap.state === 'unmet' || gap.state === 'blocked_by_constraint'));
  const failure = deriveFailureView(s);
  if (!s.lastRun?.stop && failure.stop) {
    const primary = s.diagnostics.find(diagnostic => diagnostic.code === failure.stop?.code && diagnostic.owner === failure.stop?.stage);
    if (primary) failure.diagnostics.unshift(primary);
  }
  const editorDecisions = [...(s.gapDecisions ?? [])].filter(decision => decision.kind === 'defer' || decision.kind === 'deny' || decision.kind === 'omit' || decision.kind === 'proceed');
  const diagnosticGroups = [...new Map(failure.diagnostics.map(diagnostic => [diagnostic.code, failure.diagnostics.filter(item => item.code === diagnostic.code)])).values()];
  const decisionText = (kind: string) => kind === 'deny' ? '编辑不允许使用该素材' : kind === 'omit' ? '编辑选择省略该项' : kind === 'proceed' ? '编辑已授权（允许虚构或放行）' : '编辑已知悉并选择继续';
  const supportedClaims = s.claims.filter(claim => claim.epistemic === 'supported' && claim.visibility === 'public' && claim.value.trim());
  return <aside aria-label="编辑状态与备注" className="space-y-2 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm">
    {failure.stop
      ? <p role="status" className="font-semibold">本轮诊断与候选版本已保留在运行轨迹。</p>
      : <p role="status" className="font-semibold">{s.selectedOutput === 'committed' ? '正在查看原确认稿' : s.selectedOutput === 'legacy' ? '正在查看历史确认稿' : editorialStopExplanation(s)}</p>}
    {(s.committed?.confirmation || s.legacy?.confirmed || s.candidate) && <div className={`${SECTION} flex flex-wrap gap-2`}>
      {s.committed?.confirmation && <button className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100" disabled={disabled} onClick={() => onSelectOutput?.('committed')}>查看原确认稿</button>}
      {s.legacy?.confirmed && <button className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100" disabled={disabled} onClick={() => onSelectOutput?.('legacy')}>查看历史确认稿</button>}
      {s.candidate && <button className="rounded-md border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100" disabled={disabled} onClick={() => onSelectOutput?.('candidate')}>查看当前候选稿</button>}
    </div>}
    {notes.length > 0 && <section className={SECTION}>
      <h3 className={HEADING}>编辑备注（不进入公开输出）</h3>
      <ul className={`${BODY} list-disc space-y-1 pl-5 break-words`}>{notes.map(note => <li key={note.id}>{note.text}</li>)}</ul>
    </section>}
    {gaps.length > 0 && <section className={SECTION}>
      <h3 className={HEADING}>待补事项</h3>
      <ul className={`${BODY} space-y-1`}>{gaps.map(gap => <li key={gap.id} id={'gap-row-' + gap.id} tabIndex={-1} className="rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
        <span className="font-medium">{gap.label}</span>：{formatGapReason(gap)}<span className={BADGE}>{gapStateLabel(gap.state)}</span>
        {gap.kind === 'source_unavailable' && gap.state !== 'waived' && onWaiveSource && <button disabled={disabled} className="ml-2 underline" onClick={() => onWaiveSource(gap.requirementId)}>明确豁免此指定来源</button>}
      </li>)}</ul>
    </section>}
    {deliveryConstraints.length > 0 && <section className={SECTION}>
      <h3 className={HEADING}>交付约束</h3>
      <ul className={`${BODY} space-y-1`}>{deliveryConstraints.map(gap => {
        const display = formatConstraint(gap);
        return <li key={gap.id}>
          <span className="font-medium">{display.label}</span>：{display.detail}<span className={BADGE}>{gapStateLabel(gap.state)}</span>
          {display.technical ? <details className={`mt-1 ${MINOR}`}><summary className="cursor-pointer">技术详情</summary><p className="break-words">{display.technical}</p></details> : null}
        </li>;
      })}</ul>
    </section>}
    {editorDecisions.length > 0 && <section className={SECTION}>
      <h3 className={HEADING}>编辑已知悉</h3>
      <ul className={`${BODY} space-y-1`}>{editorDecisions.map(decision => {
        const name = allGaps.find(candidate => candidate.id === decision.gapId)?.label
          ?? s.task.requiredSources.find(source => source.id === decision.gapId)?.selector.title;
        return <li key={decision.id}>{name ? name + '：' : ''}{decisionText(decision.kind)}</li>;
      })}</ul>
    </section>}
    {diagnosticGroups.length > 0 && <section className={SECTION}>
      <h3 className={HEADING}>Agent 诊断</h3>
      <div className="mt-1.5 space-y-2">{diagnosticGroups.map(group => {
        const code = group[0].code, copy = DIAGNOSTIC_COPY[code] ?? DEFAULT_DIAGNOSTIC_COPY;
        const block = group.some(diagnostic => gateEffectOf(diagnostic) === 'block');
        return <details key={code} className="rounded-lg border border-stone-200 bg-white text-sm">
          <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-3 py-2 font-medium text-stone-800"><span>{copy.title}{group.length > 1 ? ` ×${group.length}` : ''}</span>{block && <span className={BADGE}>会阻止成稿</span>}</summary>
          <div className="border-t border-stone-100 px-3 py-2 text-stone-700"><p>{copy.detail}</p>
            <details className={`mt-2 ${MINOR}`}><summary className="cursor-pointer">技术详情</summary><div className="mt-1 space-y-2">{group.map((diagnostic, index) => <div key={(diagnostic.owner ?? 'agent') + ':raw:' + index} className="break-words"><p>诊断码：{code}{diagnostic.owner ? `；阶段：${diagnostic.owner}` : ''}</p><p>{diagnostic.message}</p></div>)}</div>
              {onResolveDiagnostic && <button disabled={disabled} className="mt-2 underline" onClick={() => { for (const owner of new Set(group.map(diagnostic => diagnostic.owner).filter((owner): owner is string => !!owner))) onResolveDiagnostic(owner); }}>编辑明确处理此诊断</button>}
            </details>
          </div>
        </details>;
      })}</div>
    </section>}
    {!!s.candidate?.assets.length && <section className={SECTION}>
      <h3 className={HEADING}>素材状态</h3>
      <ul className={`${BODY} space-y-1`}>{s.candidate.assets.map(asset => <li key={asset.slotId}>
        {s.scopes.find(scope => scope.id === asset.assetId)?.label ?? asset.assetId}：{ASSET_STATE_LABEL[asset.state] ?? asset.state}；{s.permissions.filter(permission => permission.subjectId === asset.assetId).map(permission => PERMISSION_STATE_LABEL[permission.state] ?? permission.state).join('、') || '未确认授权'}（不会自动插入图片）
      </li>)}</ul>
    </section>}
    {s.task.sourceWaivers.length > 0 && <section className={SECTION}>
      <h3 className={HEADING}>编辑来源豁免</h3>
      <ul className={`${BODY} space-y-1`}>{s.task.sourceWaivers.map(waiver => <li key={waiver.sourceRequirementId}>{s.task.requiredSources.find(source => source.id === waiver.sourceRequirementId)?.selector.title ?? waiver.sourceRequirementId}：{waiver.reason}</li>)}</ul>
    </section>}
    {s.task.criteria.some(criterion => criterion.verification === 'human' && !s.humanVerifications.some(verification => verification.criterionId === criterion.id && verification.status === 'pass')) && <section className={SECTION}>
      <h3 className={HEADING}>人工待核</h3>
      <ul className={`${BODY} space-y-1`}>{s.task.criteria.filter(criterion => criterion.verification === 'human' && !s.humanVerifications.some(verification => verification.criterionId === criterion.id && verification.status === 'pass')).map(criterion => <li key={criterion.id}>
        {criterion.rule.kind === 'semantic' ? criterion.rule.instruction : criterion.id}
        {onVerify && <button disabled={disabled} className="ml-2 underline" onClick={() => onVerify(criterion.id)}>编辑已核实此项</button>}
      </li>)}</ul>
    </section>}
    {s.candidate && !failure.stop && <section className={SECTION}>
      <h3 className={HEADING}>候选稿核验概览</h3>
      <ul className={`${BODY} space-y-1 text-xs text-stone-600`}>
        <li>当前版本：第 {s.candidate.revision} 版 · {s.candidate.title}</li>
        <li>正文字数：{s.candidate.bodyMarkdown.replace(/\s+/g, '').length} 字（{s.candidate.blocks.length} 个结构块）</li>
        <li>排版状态：{s.layout ? '已生成秀米兼容排版（白名单校验通过）' : '默认预览'}</li>
        {supportedClaims.length > 0 && <li>已采纳事实/设定：{supportedClaims.map(claim => claim.value).join('；')}</li>}
      </ul>
    </section>}
  </aside>;
}
