import { useState, useEffect, Component, type ReactNode } from 'react';
import { initDb, getDb } from '@/hooks/useDb';
import { track, APP_VERSION } from '@/lib/analytics';
import Layout from '@/components/Layout';
import Dashboard from '@/pages/Dashboard';
import Settings from '@/pages/Settings';
import Library from '@/pages/Library';
import Generator from '@/pages/Generator';
import WebInbox from '@/pages/WebInbox';
import WebAccountGate, { type WebAccount } from '@/components/WebAccountGate';
import Toaster from '@/components/ui/toaster';

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: string }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: '' };
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message + '\n' + (error.stack || '') };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-6 text-red-700 bg-red-50 h-full overflow-auto">
          <h2 className="text-lg font-bold mb-2">页面渲染出错</h2>
          <pre className="text-xs whitespace-pre-wrap">{this.state.error}</pre>
        </div>
      );
    }
    return this.props.children;
  }
}

function Workspace({ account }: { account?: WebAccount }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState<Parameters<typeof Layout>[0]['current']>(() => window.location.hash === '#mail' ? 'inbox' : 'dashboard');
  const [auditOnlyLaunch, setAuditOnlyLaunch] = useState(false);

  // Page transition state
  const [displayPage, setDisplayPage] = useState(page);
  const [generatorVisited, setGeneratorVisited] = useState(() => displayPage === 'generator');

  useEffect(() => {
    if (displayPage === 'generator') setGeneratorVisited(true);
  }, [displayPage]);
  const navigateTo = (newPage: Parameters<typeof Layout>[0]['current']) => {
    if (newPage === displayPage) return;
    if (newPage !== 'generator') setAuditOnlyLaunch(false);
    setPage(newPage);
    setDisplayPage(newPage);
    void track('page_viewed', { page: newPage }).catch(console.error);
    const nextHash = newPage === 'inbox' ? '#mail' : '';
    if (newPage === 'inbox' || window.location.hash === '#mail') {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + nextHash);
    }
  };

  useEffect(() => {
    const initialPage = window.location.hash === '#mail' ? 'inbox' : 'dashboard';
    initDb()
      .then(() => import('@/lib/browserDb').then(({ scrubLocalApiKeys }) => scrubLocalApiKeys()))
      .then(() => {
        void track('app_opened', { appVersion: APP_VERSION }).catch(console.error);
        void track('page_viewed', { page: initialPage }).catch(console.error);
        setReady(true);
        void getDb().then(db => db.sync?.()).catch(() => {});
      })
      .catch((err) => {
        console.error('Failed to initialize app:', err);
        setError(String(err));
      });
  }, []);

  useEffect(() => {
    const sync = () => { void getDb().then(db => db.sync?.()).catch(() => {}); };
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, []);

  if (error) {
    return (
      <div className="p-4 text-red-600">
        <h2 className="text-lg font-bold mb-2">初始化失败</h2>
        <p className="text-sm">{error}</p>
      </div>
    );
  }

  if (!ready) return <div className="p-4">初始化中...</div>;

  return (
    <>
      <Layout current={page} onNavigate={navigateTo} account={account}>
        <ErrorBoundary>
          <div className="h-full">
            {displayPage !== 'generator' && (
              <div key={displayPage} className="motion-surface-enter h-full">
                {displayPage === 'dashboard' && <Dashboard onNavigate={(p) => navigateTo(p)} onAuditOnly={() => { setAuditOnlyLaunch(true); navigateTo('generator'); }} />}
                {displayPage === 'settings' && <Settings onOpenMailbox={() => navigateTo('inbox')} />}
                {displayPage === 'library' && (
                  <Library
                    onNavigate={(p) => navigateTo(p as Parameters<typeof Layout>[0]['current'])}
                  />
                )}
                {displayPage === 'inbox' && <WebInbox />}
              </div>
            )}
            {(generatorVisited || displayPage === 'generator') && (
              <div className={displayPage === 'generator' ? 'motion-surface-enter h-full' : 'hidden'} hidden={displayPage !== 'generator'}>
                <Generator auditOnlyLaunch={auditOnlyLaunch} activePage={displayPage === 'generator'} />
              </div>
            )}
          </div>
        </ErrorBoundary>
      </Layout>
      <Toaster />
    </>
  );
}

export default function App() {
  return <WebAccountGate>{(account) => <Workspace account={account} />}</WebAccountGate>;
}
