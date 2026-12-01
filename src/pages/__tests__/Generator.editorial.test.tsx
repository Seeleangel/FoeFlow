import {render,screen,fireEvent,waitFor,cleanup} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import JSZip from 'jszip';
import Generator from '../Generator';
import {uiReady} from '@/lib/__tests__/editorialUiFixture';
import type {ComponentProps} from 'react';
import {useEffect,useRef} from 'react';
import type Preview from '@/components/generator/PreviewPanel';
import { setAgentRuntimeMode } from '@/lib/agentRuntimeMode';
const mocks=vi.hoisted(()=>({save:vi.fn(),cas:vi.fn(),load:vi.fn(),all:vi.fn(),execute:vi.fn(),download:vi.fn(),write:vi.fn(),model:vi.fn()}));
function PublicHtml({html}:{html:string}) {
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const parsed=new DOMParser().parseFromString(html,'text/html');
  ref.current?.replaceChildren(...[...parsed.body.childNodes].map(node=>document.importNode(node,true)));
 },[html]);
 return <div data-testid="public" ref={ref}/>;
}
vi.mock('@/lib/platform',()=>({isWebApp:true}));
vi.mock('@/hooks/useDb',()=>({getDb:async()=>({execute:mocks.execute})}));
vi.mock('@/lib/auditStorage',()=>({getAllAuditRecords:async()=>[],updateAuditFeedback:vi.fn()}));
vi.mock('@/lib/browserImage',()=>({downloadBlob:mocks.download}));
vi.mock('@/lib/generatorSessionStorage',()=>({saveGeneratorSession:mocks.save,compareAndSaveEditorialSession:mocks.cas,loadGeneratorSession:mocks.load,getAllGeneratorSessions:mocks.all,deleteGeneratorSession:vi.fn()}));
vi.mock('@/lib/libraryStorage',()=>({getAllTemplates:async()=>[{id:'t',name:'Template',structureJson:{}}]}));
vi.mock('@/lib/editorialAgent',()=>({runEditorialAgent:mocks.model}));
vi.mock('@/lib/agentLoop',()=>({runAgentLoop:mocks.model}));
vi.mock('@/components/generator/ConversationPanel',()=>({default:({inputValue,onInputChange,onSend,messages}:{inputValue:string;onInputChange:(s:string)=>void;onSend:()=>void;messages?:{role:string;content:string}[]})=><><input aria-label="chat" value={inputValue} onChange={e=>onInputChange(e.target.value)}/><button onClick={onSend}>send</button>{messages?.map((m,i)=><div key={i} data-testid={`msg-${m.role}`}>{m.content}</div>)}</>}));
vi.mock('@/components/generator/SessionNav',()=>({default:({sessions,currentId,onNew,onLoad}:{sessions:{id:string;status?:string}[];currentId?:string;onNew:()=>void;onLoad:(id:string)=>void})=><div data-testid="session-nav" data-current-id={currentId}><button onClick={onNew}>new</button>{sessions.map(s=><button key={s.id} data-testid={`nav-${s.id}`} data-status={s.status} onClick={()=>onLoad(s.id)}>{s.id}</button>)}</div>}));
vi.mock('@/components/generator/PreviewPanel',()=>({default:(p:ComponentProps<typeof Preview>)=><><PublicHtml html={p.generatedHtml}/><button disabled={!p.canConfirm} onClick={p.onConfirmFinal}>confirm</button><button disabled={p.outputLocked} onClick={p.onCopyHtml}>copy</button><button disabled={p.outputLocked} onClick={p.onSaveDraft}>save</button><button disabled={p.outputLocked} onClick={p.onExportWord}>word</button></>}));
afterEach(()=>{cleanup();setAgentRuntimeMode('legacy')});
beforeEach(()=>{setAgentRuntimeMode('legacy');vi.clearAllMocks();Object.defineProperty(window,'matchMedia',{value:vi.fn(()=>({matches:true,addEventListener:vi.fn(),removeEventListener:vi.fn()})),configurable:true});const s=uiReady();mocks.all.mockResolvedValue([{id:'s',title:'Public title',updatedAt:1}]);mocks.load.mockResolvedValue({id:'s',state:{messages:[],chatInput:'',generatedText:'',generatedHtml:'',generatedTitle:'',layoutHtml:'',layoutStrategyJson:'',styleSpecJson:'',selectedDirectionJson:'',selectedTemplateId:'t',editorialSession:s}});mocks.save.mockResolvedValue(undefined);mocks.cas.mockResolvedValue(undefined);Object.defineProperty(navigator,'clipboard',{value:{writeText:mocks.write.mockResolvedValue(undefined)},configurable:true})});
it('real handlers stay locked on disk failure then all consume exactly the persisted public snapshot',async()=>{
 render(<Generator/>);await waitFor(()=>expect(screen.getByTestId('nav-s')).toBeInTheDocument());expect(screen.getByTestId('session-nav').getAttribute('data-current-id')).not.toBe('s');fireEvent.click(screen.getByTestId('nav-s'));await waitFor(()=>expect(screen.getByRole('button',{name:'confirm'})).toBeEnabled());expect(screen.getByRole('button',{name:'copy'})).toBeDisabled();mocks.cas.mockRejectedValueOnce(Error('disk'));fireEvent.click(screen.getByRole('button',{name:'confirm'}));await waitFor(()=>expect(mocks.cas).toHaveBeenCalledTimes(1));expect(screen.getByRole('button',{name:'copy'})).toBeDisabled();await waitFor(()=>expect(screen.getByRole('button',{name:'confirm'})).toBeEnabled());fireEvent.click(screen.getByRole('button',{name:'confirm'}));await waitFor(()=>expect(screen.getByRole('button',{name:'copy'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'copy'}));expect(mocks.write.mock.calls[0][0]).toContain('Public body.');expect(mocks.write.mock.calls[0][0]).not.toContain('INTERNAL-NOTE');fireEvent.click(screen.getByRole('button',{name:'save'}));await waitFor(()=>expect(mocks.execute).toHaveBeenCalled());expect(JSON.stringify(mocks.execute.mock.calls)).not.toContain('INTERNAL-NOTE');
 fireEvent.click(screen.getByRole('button',{name:'word'}));await waitFor(()=>expect(mocks.download).toHaveBeenCalled());const blob=mocks.download.mock.calls[0][0] as Blob;const buffer=await new Promise<ArrayBuffer>(r=>{const reader=new FileReader();reader.onload=()=>r(reader.result as ArrayBuffer);reader.readAsArrayBuffer(blob)});const zip=await JSZip.loadAsync(buffer);const xml=await zip.file('word/document.xml')!.async('string');expect(xml).toContain('Public body.');expect(xml).not.toContain('INTERNAL-NOTE');expect(screen.getByTestId('public').innerHTML).toBe(mocks.write.mock.calls[0][0]);
});
it('a late outcome cannot overwrite a new session',async()=>{
 mocks.all.mockResolvedValue([]);let resolve!:(v:unknown)=>void;mocks.model.mockImplementation(()=>new Promise(r=>{resolve=r}));render(<Generator/>);await waitFor(()=>expect(screen.getByRole('button',{name:'send'})).toBeEnabled());fireEvent.change(screen.getByLabelText('chat'),{target:{value:'Please write a public article'}});fireEvent.click(screen.getByRole('button',{name:'send'}));await waitFor(()=>expect(mocks.model).toHaveBeenCalled());const options=mocks.model.mock.calls[0][0];fireEvent.click(screen.getByRole('button',{name:'new'}));await waitFor(()=>expect(options.isCurrent()).toBe(false));resolve({type:'draft',session:{...uiReady(options.session.sessionId),activeRunId:options.runId,revision:100}});await waitFor(()=>expect(screen.queryByTestId('public')).toBeNull());expect(screen.queryByRole('button',{name:'copy'})).toBeNull();expect(mocks.cas).not.toHaveBeenCalled();
});

it('persistence conflict preserves the local candidate, exposes reconciliation and never unlocks confirmation/output',async()=>{
 render(<Generator/>);await waitFor(()=>expect(screen.getByTestId('nav-s')).toBeInTheDocument());fireEvent.click(screen.getByTestId('nav-s'));await waitFor(()=>expect(screen.getByRole('button',{name:'confirm'})).toBeEnabled());const html=screen.getByTestId('public').innerHTML;mocks.save.mockRejectedValueOnce(Error('stale_persistence'));fireEvent.click(screen.getByRole('button',{name:'confirm'}));await waitFor(()=>expect(screen.getByRole('alertdialog')).toHaveTextContent('本地候选仍保留'));expect(screen.getByTestId('public').innerHTML).toBe(html);expect(screen.getByRole('button',{name:'confirm',hidden:true})).toBeDisabled();expect(screen.getByRole('button',{name:'copy',hidden:true})).toBeDisabled();expect(mocks.cas).not.toHaveBeenCalled();
});

it('uses loop only for new runs and keeps real replies without a template summary', async () => {
 setAgentRuntimeMode('loop');mocks.all.mockResolvedValue([]);mocks.model.mockImplementation(async options=>({type:'draft',session:{...options.session,lastRun:{runId:options.runId,startedAt:'',endedAt:'',outcome:'needs_editor',modelCalls:[],agentDiagnostics:[],timeline:[{seq:1,type:'text.delta',payload:{text:'真实回复'}}]}}}));
 render(<Generator/>);await waitFor(()=>expect(screen.getByRole('button',{name:'send'})).toBeEnabled());fireEvent.change(screen.getByLabelText('chat'),{target:{value:'Please write a public article'}});fireEvent.click(screen.getByRole('button',{name:'send'}));await waitFor(()=>expect(mocks.model).toHaveBeenCalledTimes(1));expect(mocks.model.mock.calls[0][0].workflow).toBe('authoring');expect(screen.queryByText('待你确认成稿')).toBeNull();setAgentRuntimeMode('legacy');
});
it('asks before locking an audit-only request and preserves the user artifact',async()=>{
 mocks.all.mockResolvedValue([]);mocks.model.mockImplementation(async options=>({type:'incomplete',session:options.session,reason:'done'}));render(<Generator/>);await waitFor(()=>expect(screen.getByRole('button',{name:'send'})).toBeEnabled());fireEvent.change(screen.getByLabelText('chat'),{target:{value:'只审核，不改动原文\n# 原稿\n正文'}});fireEvent.click(screen.getByRole('button',{name:'send'}));fireEvent.click(await screen.findByRole('button',{name:'只审核，不改原文'}));await waitFor(()=>expect(mocks.model).toHaveBeenCalledTimes(1));const options=mocks.model.mock.calls[0][0];expect(options.session.mode).toBe('audit_only');expect(options.session.candidate.origin).toBe('user');const original=options.session.candidate.bodyMarkdown;fireEvent.change(screen.getByLabelText('chat'),{target:{value:'请改写成正式通知'}});fireEvent.click(screen.getByRole('button',{name:'send'}));await waitFor(()=>expect(mocks.model).toHaveBeenCalledTimes(2));const writing=mocks.model.mock.calls[1][0];expect(writing.session.mode).toBeUndefined();expect(writing.session.candidate.bodyMarkdown).toBe(original);
});
it('marks a session completed only when finished in background and clears it upon viewing',async()=>{
 const s1=uiReady('s1'),s2=uiReady('s2');
 mocks.all.mockResolvedValue([{id:'s1',title:'S1',updatedAt:2},{id:'s2',title:'S2',updatedAt:1}]);
 mocks.load.mockImplementation(async(id:string)=>({id,state:{messages:[{role:'assistant',content:'historic',timestamp:new Date().toISOString()}],chatInput:'',generatedText:'text',generatedHtml:'<p>text</p>',generatedTitle:'T',layoutHtml:'',layoutStrategyJson:'',styleSpecJson:'',selectedDirectionJson:'',selectedTemplateId:'t',editorialSession:id==='s1'?s1:s2}}));
 let resolveBg!:(v:unknown)=>void;
 mocks.model.mockImplementationOnce(async options=>({type:'draft',session:{...options.session,revision:options.session.revision+1}})).mockImplementationOnce(()=>new Promise(r=>{resolveBg=r}));
 render(<Generator/>);
 await waitFor(()=>expect(screen.getByTestId('nav-s1')).toHaveAttribute('data-status','idle'));
 expect(screen.getByTestId('nav-s2')).toHaveAttribute('data-status','idle');
 expect(screen.getByTestId('session-nav').getAttribute('data-current-id')).not.toBe('s1');
 fireEvent.click(screen.getByTestId('nav-s1'));
 await waitFor(()=>expect(screen.getByTestId('session-nav')).toHaveAttribute('data-current-id','s1'));
 fireEvent.change(screen.getByLabelText('chat'),{target:{value:'Foreground run'}});
 fireEvent.click(screen.getByRole('button',{name:'send'}));
 await waitFor(()=>expect(mocks.model).toHaveBeenCalledTimes(1));
 await waitFor(()=>expect(screen.getByTestId('nav-s1')).toHaveAttribute('data-status','idle'));
 fireEvent.change(screen.getByLabelText('chat'),{target:{value:'Background run'}});
 fireEvent.click(screen.getByRole('button',{name:'send'}));
 await waitFor(()=>expect(mocks.model).toHaveBeenCalledTimes(2));
 expect(screen.getByTestId('nav-s1')).toHaveAttribute('data-status','running');
 fireEvent.click(screen.getByRole('button',{name:'new'}));
 await waitFor(()=>expect(mocks.model.mock.calls[1][0].isCurrent()).toBe(false));
 const bgOpts=mocks.model.mock.calls[1][0];
 resolveBg({type:'draft',session:{...bgOpts.session,revision:bgOpts.session.revision+1}});
 await waitFor(()=>expect(screen.getByTestId('nav-s1')).toHaveAttribute('data-status','completed'));
 fireEvent.click(screen.getByTestId('nav-s1'));
 await waitFor(()=>expect(screen.getByTestId('nav-s1')).toHaveAttribute('data-status','idle'));
});
it('appends and persists a concluding assistant message after confirmFinal delivery completes',async()=>{
 const unconfirmed=uiReady('s-delivery');
 unconfirmed.phase='writing';
 mocks.all.mockResolvedValue([{id:'s-delivery',title:'Delivery title',updatedAt:1}]);
 mocks.load.mockResolvedValue({id:'s-delivery',state:{messages:[],chatInput:'',generatedText:'',generatedHtml:'',generatedTitle:'',layoutHtml:'',layoutStrategyJson:'',styleSpecJson:'',selectedDirectionJson:'',selectedTemplateId:'t',editorialSession:unconfirmed}});
 mocks.model.mockImplementation(async options=>{
  const readySession={...uiReady(options.session.sessionId),activeRunId:options.runId,phase:'pending_confirmation' as const,revision:options.session.revision+1};
  return {type:'draft',session:readySession,artifact:readySession.candidate,handoff:{status:'pending'},assistantMessage:'已完成问题修复，并通过审核复检、交付检查与秀米排版。当前成稿（第 1 版）已确认，可在右侧预览、复制 HTML 或导出 Word。'};
 });
 render(<Generator/>);
 await waitFor(()=>expect(screen.getByTestId('nav-s-delivery')).toBeInTheDocument());
 fireEvent.click(screen.getByTestId('nav-s-delivery'));
 await waitFor(()=>expect(screen.getByRole('button',{name:'confirm'})).toBeEnabled());
 fireEvent.click(screen.getByRole('button',{name:'confirm'}));
 await waitFor(()=>expect(screen.getByTestId('msg-assistant')).toHaveTextContent('已完成问题修复，并通过审核复检、交付检查与秀米排版'));
 expect(mocks.cas).toHaveBeenCalledTimes(1);
 const savedState=mocks.save.mock.calls[mocks.save.mock.calls.length-1]?.[1];
 expect(savedState?.messages?.some((m:{role:string;content:string})=>m.role==='assistant'&&m.content.includes('当前成稿（第 1 版）已确认'))).toBe(true);
});
