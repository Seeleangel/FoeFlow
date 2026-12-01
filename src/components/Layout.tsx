import { useState } from 'react';
import type { WebAccount } from '@/components/WebAccountGate';
import { showToast } from '@/components/ui/toaster';
import { isWebApp, publicAsset } from '@/lib/platform';
import { PenTool, Library, Settings, Home, Mail, LogOut } from 'lucide-react';

interface LayoutProps {
  current: 'dashboard' | 'generator' | 'library' | 'settings' | 'inbox';
  onNavigate: (page: LayoutProps['current']) => void;
  children: React.ReactNode;
  account?: WebAccount;
}

const NAV_ITEMS = [
  { id: 'dashboard', label: '仪表盘', icon: Home },
  { id: 'inbox', label: '邮件箱', icon: Mail },
  { id: 'generator', label: '创作 Agent', icon: PenTool },

  { id: 'library', label: '工作台', icon: Library },
  { id: 'settings', label: '设置', icon: Settings },
] as const;

export default function Layout({ current, onNavigate, children, account }: LayoutProps) {
  const [signingOut, setSigningOut] = useState(false);
  const compactGenerator = isWebApp && current === 'generator';
  const webSidebarWidthClass = compactGenerator ? 'sm:w-16 min-[1536px]:w-56' : 'sm:w-56';
  const sidebarLayoutClass = isWebApp
    ? `w-full border-b sm:h-full sm:border-r ${webSidebarWidthClass}`
    : 'w-64 h-screen border-r';
  const webNavItemLayoutClass = compactGenerator
    ? 'sm:justify-center sm:gap-0 sm:px-2 min-[1536px]:justify-start min-[1536px]:gap-3 min-[1536px]:px-3'
    : 'sm:justify-start sm:gap-3 sm:px-3';
  const navItemLayoutClass = isWebApp
    ? `flex-col justify-center gap-1 px-1 text-xs sm:flex-row sm:text-sm ${webNavItemLayoutClass}`
    : 'gap-3 px-3';
  let accountFooterVisibilityClass = '';
  if (isWebApp) {
    accountFooterVisibilityClass = compactGenerator ? 'hidden min-[1536px]:block' : 'hidden sm:block';
  }
  async function signOut() {
    if (!account || signingOut) return;
    setSigningOut(true);
    try { await account.signOut(); } catch {
      setSigningOut(false);
      showToast('未能退出，请稍后再试。', 'error');
    }
  }
  return (
    <div className={`flex h-screen w-full overflow-hidden ${isWebApp ? 'h-dvh flex-col sm:flex-row foe-web' : ''}`} style={{ backgroundColor: '#FAF9F6' }}>
      {/* 侧边导航 */}
      <aside className={`bg-white border-stone-200 flex flex-col shadow-sm flex-shrink-0 transition-[width] duration-240 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${sidebarLayoutClass}`}>
        {/* 品牌区域 - 固定高度 */}
        <div className={`h-16 px-5 border-b border-stone-100 flex items-center gap-3 flex-shrink-0 ${compactGenerator ? 'sm:px-4 min-[1536px]:px-5' : ''}`}>
          <img
            src={publicAsset('logo.png')}
            alt="未来教育引领者"
            className="w-8 h-8 rounded-lg object-cover shadow-sm"
            draggable={false}
          />
          <div className={compactGenerator ? 'min-w-0 sm:hidden min-[1536px]:block' : 'min-w-0'}>
            <div className="text-sm font-semibold text-stone-900 leading-none truncate">{isWebApp ? 'FoeFlow' : '未来教育引领者'}</div>
          </div>
          {account && <div className="ml-auto flex min-w-0 items-center gap-1 sm:hidden">
            <span className="max-w-20 truncate text-xs text-stone-600">{account.username}</span>
            <button type="button" title="退出登录" aria-label="退出登录" disabled={signingOut} onClick={signOut} className="rounded p-2 text-stone-700 hover:bg-stone-100"><LogOut className="size-4" /></button>
          </div>}
        </div>

        {/* 导航菜单 - 可滚动 */}
        <nav aria-label="工作区导航" className={isWebApp ? "grid grid-cols-5 gap-1 p-2 sm:block sm:flex-1 sm:p-3 sm:space-y-1 sm:overflow-y-auto" : "flex-1 p-3 space-y-1 overflow-y-auto"}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = current === item.id;
            return (
              <button
                key={item.id}
                aria-current={isActive ? 'page' : undefined}
                aria-label={compactGenerator ? item.label : undefined}
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center py-2.5 rounded-lg text-left ${navItemLayoutClass} active:scale-[0.98] transition-[background-color,color,transform,box-shadow] duration-160 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none group ${
                  isActive
                    ? 'bg-red-50 text-red-700 font-medium shadow-sm'
                    : 'text-stone-600 hover:bg-stone-50 hover:text-stone-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 transition-colors flex-shrink-0 ${
                    isActive ? 'text-red-600' : 'text-stone-400 group-hover:text-stone-600'
                  }`}
                />
                <span className={compactGenerator ? 'truncate sm:hidden min-[1536px]:block' : 'truncate'}>{item.label}</span>
                {isActive && !isWebApp && <div className="ml-auto w-1.5 h-1.5 rounded-full bg-red-600 flex-shrink-0" />}
              </button>
            );
          })}
        </nav>

        {/* 底部信息 - 固定 */}
        {account && (
          <div className={`p-4 border-t border-stone-200/80 flex-shrink-0 ${accountFooterVisibilityClass}`}>
            <div className="flex items-center justify-between gap-2 text-xs text-stone-600">
              <span className="min-w-0 truncate">{account.username}</span>
              <button type="button" disabled={signingOut} onClick={signOut} className="flex shrink-0 items-center gap-1 rounded p-1 hover:bg-stone-100"><LogOut className="size-4" />退出登录</button>
            </div>
          </div>
        )}
      </aside>

      {/* 主内容区 */}
      <main className="flex-1 min-w-0 min-h-0 overflow-auto h-full scrollbar-hide">
        <div className="h-full">
          {children}
        </div>
      </main>
    </div>
  );
}
