import {render,screen,fireEvent,cleanup} from '@testing-library/react';
import {afterEach,expect,it,vi} from 'vitest';
import PreviewPanel from '@/components/generator/PreviewPanel';
import { EditorialStatusPanel } from '@/components/generator/EditorialStatusPanel';
import { createFreeLayoutStamp } from '@/lib/freeLayout';
import { parseDraftArtifact } from '@/lib/editorialDocument';
import { uiReady } from '@/lib/__tests__/editorialUiFixture';
afterEach(cleanup);
const props={articleStage:null,articleSpec:null,articleDirections:[],articleReview:null,articleFixRounds:0,onArticleDirectionSelect:vi.fn(),onArticleCancel:vi.fn(),onArticleAdjustStyle:vi.fn(),onArticleBackToStyle:vi.fn(),layoutStage:null,styleSpec:null,layoutDirections:[],selectedDirection:null,specLoading:false,layoutError:null,layoutStrategy:null,layoutHtml:'',onLayoutAnalyze:vi.fn(),onLayoutDirectionSelect:vi.fn(),onStyleSpecChange:vi.fn(),generatedHtml:'',generatedText:'',generatedTitle:'',selectedTemplateName:'',selectedTemplateId:'',canConfirm:false,outputLocked:true,onConfirmFinal:vi.fn(),onStopAction:vi.fn(),onCopyHtml:vi.fn(),onSaveDraft:vi.fn(),onExportWord:vi.fn()};
it('shows a specific stop and gaps even without HTML, not an empty result',()=>{const s=uiReady();delete s.layout;s.phase='waiting_input';s.lastStop={code:'model_budget_exhausted',unresolvedIds:['g'],nextActions:['补充来源后继续']};s.gaps=[{id:'g',requirementId:'q',selector:{scopeId:'a',predicate:'license'},kind:'permission',label:'素材授权',reason:'等待编辑授权',state:'open',blocking:true,alternatives:[],resolutionClaimIds:[]}];render(<EditorialStatusPanel session={s} onStopAction={vi.fn()}/>);expect(screen.getByText(/模型调用预算已用尽/)).toBeInTheDocument();expect(screen.getByText(/素材授权/)).toBeInTheDocument();expect(screen.queryByText('暂无生成内容')).not.toBeInTheDocument();expect(screen.queryByRole('button',{name:'确认成稿'})).not.toBeInTheDocument()});
it('notes and waivers are sidebar-only; incomplete candidate cannot confirm and handlers stay disabled',()=>{const s=uiReady();s.task.sourceWaivers=[{sourceRequirementId:'src',actor:'editor',reason:'编辑已允许缺源继续',refs:[]}];render(<><EditorialStatusPanel session={s} onStopAction={vi.fn()}/><PreviewPanel {...props} generatedHtml={s.layout!.html} editorialSession={s} editorial={{status:'pending',notes:[],sources:[]}}/></>);expect(screen.getByText('INTERNAL-NOTE')).toBeInTheDocument();expect(screen.getByText(/编辑已允许缺源继续/)).toBeInTheDocument();expect(screen.getByRole('button',{name:'确认成稿'})).toBeDisabled();fireEvent.click(screen.getByRole('button',{name:'复制 HTML'}));expect(props.onCopyHtml).not.toHaveBeenCalled()});

it('marks the preserved candidate revision during a failure and uses accessible empty-state contrast',()=>{const s=uiReady();s.lastRun={runId:'r',startedAt:'',endedAt:'',outcome:'stopped',modelCalls:[],agentDiagnostics:[],stop:{code:'invalid_artifact',class:'internal',stage:'write',retryable:true,headline:'生成的正文未通过校验',detail:'内部校验失败',actions:['retry','report'],traceId:'trace',preserved:{candidateRevision:3}}};render(<PreviewPanel {...props} generatedHtml={s.layout!.html} editorialSession={s}/>);expect(screen.getByText('第 3 版 · 本次失败未修改')).toBeInTheDocument();cleanup();render(<PreviewPanel {...props}/>);const empty=screen.getByText(/预览(会|将)显示在这里/);expect(empty.className).toContain('text-stone-600');expect(empty.className).not.toContain('text-stone-400')});

it('shows when free generation fell back to the template renderer',()=>{const s=uiReady();s.layout={...s.layout!,fallbackReason:'layout_model_failed'};render(<PreviewPanel {...props} generatedHtml={s.layout.html} editorialSession={s}/>);expect(screen.getByText(/自由排版模型调用失败，已回退模板/)).toBeInTheDocument()});

it('omits manual color palette toolbar and image buttons while preserving live DOM node and sticker decor across inline edits',()=>{
  const s=uiReady();
  s.candidate=parseDraftArtifact(JSON.stringify({title:'冬日晴空',bodyMarkdown:'## 一、暖冬序曲\n\n第一段正文。'}),{id:'d',revision:1}).artifact!;
  const source={title:s.candidate.title,bodyMarkdown:s.candidate.bodyMarkdown,blocks:s.candidate.blocks,assets:[],contentHash:s.candidate.contentHash};
  s.layout=createFreeLayoutStamp('<article></article>',source,{preset:'academic',forcePreset:true}).layout;
  const onUpdate=vi.fn();
  const {container,rerender}=render(<PreviewPanel {...props} generatedHtml={s.layout.html} editorialSession={s} onUpdateCandidateText={onUpdate}/>);
  expect(screen.queryByRole('group',{name:'秀米排版主题'})).not.toBeInTheDocument();
  for(const label of ['雅红','学院蓝','节气绿','活力橙','插入配图','移除配图','图片库','上传配图']){
    expect(screen.queryByRole('button',{name:label})).not.toBeInTheDocument();
  }
  const decorNodes=container.querySelectorAll<HTMLElement>('[data-xiumi-decor="true"]');
  expect(decorNodes.length).toBeGreaterThan(0);
  for(const decor of decorNodes){
    expect(decor.getAttribute('contenteditable')).toBe('false');
  }
  expect(container.querySelector('svg[data-xiumi-decor="true"]')).not.toBeNull();
  const pNode=container.querySelector('p[data-editorial-block]')!;
  expect(pNode).not.toBeNull();
  pNode.textContent='修订后的段落正文。';
  fireEvent.input(pNode);
  expect(onUpdate).toHaveBeenCalledWith({blockUpdates:{[s.candidate.blocks[1].id]:'修订后的段落正文。'}});
  const nextBlocks=[s.candidate.blocks[0],{...s.candidate.blocks[1],id:'b-new-2',text:'修订后的段落正文。'}];
  const nextSession={...s,candidate:{...s.candidate,revision:s.candidate.revision+1,blocks:nextBlocks},layout:{...s.layout,html:s.layout.html.replace(s.candidate.blocks[1].id,'b-new-2').replace(s.candidate.blocks[1].text,'修订后的段落正文。')}};
  rerender(<PreviewPanel {...props} generatedHtml={nextSession.layout.html} editorialSession={nextSession} onUpdateCandidateText={onUpdate}/>);
  expect(pNode.isConnected).toBe(true);
  expect(pNode.getAttribute('data-editorial-block')).toBe('b-new-2');
});

it('swaps copy icon to animated checkmark while preserving button text and DOM node during width toggle',()=>{
  const s=uiReady();
  const onCopy=vi.fn();
  const {container}=render(<PreviewPanel {...props} outputLocked={false} onCopyHtml={onCopy} generatedHtml={s.layout?.html ?? ''} editorialSession={s}/>);
  const pNode=container.querySelector('p[data-editorial-block]');
  expect(pNode).not.toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'适应宽度'}));
  expect(pNode?.isConnected).toBe(true);
  const copyBtn=screen.getByRole('button',{name:'复制 HTML'});
  fireEvent.click(copyBtn);
  expect(onCopy).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button',{name:'复制 HTML'})).toBeInTheDocument();
  expect(copyBtn.querySelector('.motion-check-draw')).not.toBeNull();
});
