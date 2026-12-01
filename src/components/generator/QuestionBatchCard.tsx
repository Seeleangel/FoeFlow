import { useState } from 'react';
import { Check, HelpCircle } from 'lucide-react';
import type { AnswerChoice, QuestionBatch } from '@/lib/editorialTypesV3';
export interface QuestionAnswerSlot { gapId: string; optionId?: string; value?: string; choice?: AnswerChoice }
export function QuestionBatchCard({ batch, disabled = false, processing = false, embedded = false, onSubmit }: { batch: QuestionBatch; disabled?: boolean; processing?: boolean; embedded?: boolean; onSubmit: (payload: { batchId: string; slots: QuestionAnswerSlot[] }) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [selectedOptionId, setSelectedOptionId] = useState<Record<string, string>>({});
  const [declined, setDeclined] = useState<Record<string, boolean>>({});
  const slots: QuestionAnswerSlot[] = batch.items.flatMap((item): QuestionAnswerSlot[] => {
    if (declined[item.gapId]) return [{ gapId: item.gapId, choice: 'defer' as const }];
    const optionId = selectedOptionId[item.gapId];
    if (optionId) {
      const option = item.options?.find(candidate => candidate.id === optionId);
      if (option) return [{ gapId: item.gapId, optionId, choice: option.choice ?? 'supply' }];
    }
    const value = (values[item.gapId] ?? '').trim();
    return value ? [{ gapId: item.gapId, value }] : [];
  });
  const hint = processing
    ? '正在处理，提交暂不可用'
    : !slots.length ? '至少回答一项，或选择「无法提供」后才能提交' : '';
  const toggleOption = (gapId: string, optionId: string, label: string) => {
    setDeclined(current => ({ ...current, [gapId]: false }));
    if (label.startsWith('我补充')) {
      setSelectedOptionId(current => ({ ...current, [gapId]: '' }));
      window.setTimeout(() => document.getElementById('batch-input-' + gapId)?.focus(), 0);
      return;
    }
    setSelectedOptionId(current => ({ ...current, [gapId]: current[gapId] === optionId ? '' : optionId }));
  };
  const toggleDeclined = (gapId: string) => {
    setSelectedOptionId(current => ({ ...current, [gapId]: '' }));
    setDeclined(current => ({ ...current, [gapId]: !current[gapId] }));
  };
  return <section aria-label="待回答的问题批次" className={`question-batch-enter flex-col text-sm ${embedded ? 'border-t border-stone-100 bg-transparent p-4' : 'min-h-0 max-h-full rounded-2xl border border-stone-200/90 bg-white/95 p-4 shadow-[0_8px_30px_rgb(28_25_23/8%)] backdrop-blur-sm'}`}>
    <div className="shrink-0">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-700">
            <HelpCircle className="size-4" aria-hidden="true" />
          </div>
          <h3 className="font-semibold text-stone-900">{batch.intake ? '请先明确任务' : '请补充以下信息'}</h3>
        </div>
        <span className="shrink-0 rounded-full bg-stone-100 px-2.5 py-0.5 text-xs font-medium text-stone-600">{slots.length} / {batch.items.length}</span>
      </div>
      {batch.understood?.length ? <p className="mt-2 text-xs text-stone-600">已了解：{batch.understood.join('、')}</p> : null}
    </div>
    <ol role="group" aria-label="问题列表（可滚动）" tabIndex={0} className={`mt-3 space-y-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${embedded ? '' : 'min-h-0 flex-1 overflow-y-auto pr-0.5'}`}>
      {batch.items.map((item, index) => {
        const titleId = `batch-item-title-${batch.id}-${index}`;
        const isAnswered = !declined[item.gapId] && (!!selectedOptionId[item.gapId] || !!(values[item.gapId] ?? '').trim());
        const titleText = item.subject === item.requested ? item.requested : `${item.subject}：${item.requested}`;
        return <li key={item.gapId} id={'batch-item-' + item.gapId} data-gap-id={item.gapId} tabIndex={-1} style={{ '--stagger': `${index * 45}ms` } as React.CSSProperties} className={`question-item-enter rounded-xl border p-3.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${isAnswered ? 'border-red-200/80 bg-red-50/20' : declined[item.gapId] ? 'border-amber-200 bg-amber-50/30' : 'border-stone-200/80 bg-stone-50/60 hover:border-stone-300'}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors ${isAnswered ? 'bg-red-600 text-white' : 'bg-stone-200/80 text-stone-700'}`}>{index + 1}</span>
              <p id={titleId} className="font-medium text-stone-900">{titleText}</p>
            </div>
            <button type="button" aria-pressed={!!declined[item.gapId]} disabled={disabled} onClick={() => toggleDeclined(item.gapId)}
              className={`inline-flex min-h-11 shrink-0 items-center rounded-lg border px-3 text-xs font-medium transition-colors duration-150 ${declined[item.gapId] ? 'border-amber-600 bg-amber-50 text-amber-900' : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400'}`}>{declined[item.gapId] ? '取消「无法提供」' : '无法提供'}</button>
          </div>
          <p className="sr-only">{item.why}</p>
          {item.options?.length ? <div role="group" aria-labelledby={titleId} className="mt-2.5 flex flex-wrap gap-1.5">{item.options.map(option => {
            const selected = selectedOptionId[item.gapId] === option.id;
            return <button key={option.id} type="button" aria-pressed={selected} disabled={disabled} onClick={() => toggleOption(item.gapId, option.id, option.label)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-sm transition-all duration-150 active:translate-y-[1px] ${selected ? 'border-red-600 bg-red-50 font-medium text-red-800 ring-1 ring-red-600' : 'border-stone-300 bg-white text-stone-700 hover:border-stone-400'}`}>
              {selected && <Check className="size-4" aria-hidden="true" />}{option.label}
            </button>;
          })}</div> : null}
          {(!item.options?.length || item.options.some(option => option.label.startsWith('我补充'))) && <input id={'batch-input-' + item.gapId} aria-label={item.requested} placeholder={item.options?.some(o => o.label.startsWith('我补充')) ? '在此输入具体补充内容（如时间、地点、主要亮点）…' : `请输入${item.requested}…`} className="mt-2.5 min-h-11 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm transition-all duration-150 focus:border-red-400 focus:outline-none focus:ring-2 focus:ring-red-100 disabled:bg-stone-100 disabled:text-stone-400" disabled={disabled || declined[item.gapId]} value={values[item.gapId] ?? ''} onChange={event => {
            const next = event.target.value;
            setValues(current => ({ ...current, [item.gapId]: next }));
            if (selectedOptionId[item.gapId]) setSelectedOptionId(current => ({ ...current, [item.gapId]: '' }));
          }} />}
        </li>;
      })}
    </ol>
    <div className="shrink-0 pt-3">
      <button type="button" className="h-11 w-full rounded-xl bg-red-700 px-4 text-sm font-medium text-white shadow-sm transition-all duration-150 hover:bg-red-800 active:translate-y-[1px] disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500 disabled:shadow-none" disabled={disabled || processing || !slots.length} aria-describedby="batch-submit-hint" onClick={() => onSubmit({ batchId: batch.id, slots })}>提交回答</button>
      <p id="batch-submit-hint" className="sr-only">{hint || '提交回答'}</p>
    </div>
  </section>;
}
