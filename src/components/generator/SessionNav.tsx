import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Plus, Trash2 } from 'lucide-react';

interface Session { id: string; title: string; updatedAt: number }
interface Props { sessions: Session[]; currentId: string; onNew: () => void; onLoad: (id: string) => void; onDelete: (id: string) => void }

function groupLabel(timestamp: number): string {
  const date = new Date(timestamp), today = new Date();
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = day(today) - day(date);
  return diff === 0 ? '今天' : diff === 86400000 ? '昨天' : '更早';
}

export default function SessionNav({ sessions, currentId, onNew, onLoad, onDelete }: Props) {
  const groups = ['今天', '昨天', '更早'].flatMap(label => {
    const items = sessions.filter(session => groupLabel(session.updatedAt) === label);
    return items.length ? [{ label, items }] : [];
  });
  return (
    <nav aria-label="会话导航" className="flex max-h-full min-h-0 w-full flex-col bg-stone-50">
      <div className="shrink-0 border-b border-stone-200 p-3"><Button className="w-full min-w-0 justify-start bg-red-700 text-white hover:bg-red-800" onClick={onNew}><Plus data-icon="inline-start" />新建会话</Button></div>
      <ScrollArea className={sessions.length ? 'w-full min-w-0 flex-1 px-2 py-3' : 'w-full min-w-0 shrink-0 px-2 py-3'}>
        {!sessions.length && <div className="px-3 py-6 text-sm text-stone-600"><p>还没有历史会话</p><p className="mt-1 text-xs">新会话会自动保存在这里</p></div>}
        {groups.map(group => <section key={group.label} className="mb-4 min-w-0">
          <h2 className="px-2 pb-2 text-xs font-medium text-stone-500">{group.label}</h2>
          <div className="flex min-w-0 flex-col gap-1">{group.items.map(session => <div key={session.id} className={`group flex w-full min-w-0 items-center rounded-lg text-sm ${session.id === currentId ? 'bg-red-50 text-red-800' : 'text-stone-700 hover:bg-stone-100'}`}>
            <button title={session.title} className="min-w-0 flex-1 truncate px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500" onClick={() => onLoad(session.id)}>{session.title}</button>
            <AlertDialog>
              <AlertDialogTrigger className="mr-1 shrink-0 rounded p-2 text-stone-500 opacity-60 hover:text-red-700 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`删除会话 ${session.title}`}><Trash2 className="h-4 w-4" /></AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader><AlertDialogTitle>删除这个会话？</AlertDialogTitle><AlertDialogDescription>「{session.title}」将永久删除，审核与会话记录无法恢复。</AlertDialogDescription></AlertDialogHeader>
                <AlertDialogFooter><AlertDialogCancel>取消</AlertDialogCancel><AlertDialogAction className="bg-red-700 text-white" onClick={() => onDelete(session.id)}>确认删除</AlertDialogAction></AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>)}</div>
        </section>)}
      </ScrollArea>
    </nav>
  );
}
