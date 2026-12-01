import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Loader2, Plus, Trash2 } from 'lucide-react';

export interface SessionNavItem {
  id: string;
  title: string;
  updatedAt: number;
  status?: 'running' | 'completed' | 'idle';
}
interface Props { sessions: SessionNavItem[]; currentId: string; onNew: () => void; onLoad: (id: string) => void; onDelete: (id: string) => void }

function groupLabel(timestamp: number): string {
  const date = new Date(timestamp), today = new Date();
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = day(today) - day(date);
  if (diff === 0) return '今天';
  if (diff === 86400000) return '昨天';
  return '更早';
}

export default function SessionNav({ sessions, currentId, onNew, onLoad, onDelete }: Props) {
  const groups = ['今天', '昨天', '更早'].flatMap(label => {
    const items = sessions.filter(session => groupLabel(session.updatedAt) === label);
    return items.length ? [{ label, items }] : [];
  });
  return (
    <nav aria-label="会话导航" className="flex max-h-full min-h-0 w-full flex-col bg-stone-50">
      <div className="flex h-14 shrink-0 items-center border-b border-stone-200/80 px-3"><Button className="w-full min-w-0 justify-start bg-red-700 text-white hover:bg-red-800" onClick={onNew}><Plus data-icon="inline-start" />新建会话</Button></div>
      <ScrollArea className={sessions.length ? 'w-full min-w-0 flex-1 px-2 py-3' : 'w-full min-w-0 shrink-0 px-2 py-3'}>
        {!sessions.length && <div className="px-3 py-6 text-sm text-stone-600"><p>还没有历史会话</p><p className="mt-1 text-xs">新会话会自动保存在这里</p></div>}
        {groups.map(group => <section key={group.label} className="mb-4 min-w-0">
          <h2 className="px-2 pb-2 text-xs font-medium text-stone-500">{group.label}</h2>
          <div className="flex min-w-0 flex-col gap-1">{group.items.map(session => <div key={session.id} className={`motion-surface-enter group flex w-full min-w-0 items-center rounded-lg text-sm transition-colors duration-150 ${session.id === currentId ? 'bg-red-50 font-medium text-red-800' : 'text-stone-700 hover:bg-stone-100'}`}>
            <button title={session.title} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left active:scale-[0.99] transition-[background-color,color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500" onClick={() => onLoad(session.id)}>
              {session.status === 'completed' && <span data-testid="session-completed-dot" className="motion-badge-pop size-2 shrink-0 rounded-full bg-blue-500" aria-label="已完成" />}
              <span className="truncate">{session.title}</span>
            </button>
            {session.status === 'running' ? (
              <span data-testid="session-running-indicator" className="mr-1 flex size-8 shrink-0 items-center justify-center text-red-700" role="status" aria-label={`会话 ${session.title} 进行中`}>
                <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" />
              </span>
            ) : (
              <AlertDialog>
                <AlertDialogTrigger
                  className="mr-1 flex size-8 shrink-0 items-center justify-center rounded text-stone-400 opacity-0 transition-opacity duration-150 hover:text-red-700 group-hover:opacity-100 focus-within:opacity-100 focus-visible:opacity-100"
                  aria-label={`删除会话 ${session.title}`}
                >
                  <Trash2 className="h-4 w-4" />
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader><AlertDialogTitle>删除这个会话？</AlertDialogTitle><AlertDialogDescription>「{session.title}」将永久删除，审核与会话记录无法恢复。</AlertDialogDescription></AlertDialogHeader>
                  <AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction className="bg-red-700 text-white" onClick={() => onDelete(session.id)}>确认删除</AlertDialogAction></AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>)}</div>
        </section>)}
      </ScrollArea>
    </nav>
  );
}
