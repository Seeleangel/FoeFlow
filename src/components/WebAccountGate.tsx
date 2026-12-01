import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { publicAsset } from '@/lib/platform';
import { mailRequest, type MailSession } from '@/lib/webMail';
import { activateWebWorkspace, reloadForSessionChange, SESSION_CHANGE_KEY } from '@/lib/webWorkspace';

export type WebAccount = { username: string; signOut: () => Promise<void> };

function SealTickSvg() {
  return (
    <svg viewBox="0 0 14 14" fill="none" aria-hidden="true" className="size-3.5 shrink-0">
      <circle cx="7" cy="7" r="6" fill="#9E1B32" fillOpacity="0.12" stroke="#9E1B32" strokeWidth="1.2" />
      <path d="M4.3 7.1L6.2 9L9.8 5.2" stroke="#9E1B32" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function EditorialShowcasePanel() {
  return (
    <aside aria-label="学部内容工作台" className="hidden lg:col-span-7 lg:block lg:pr-10">
      <div className="flex items-center gap-3">
        <img src={publicAsset('logo.png')} alt="" className="size-8 rounded-full" />
        <div>
          <p className="text-sm font-medium text-stone-800">华东师范大学教育学部</p>
          <p className="text-xs text-stone-500">FoeFlow 内容工作台</p>
        </div>
      </div>
      <h2 className="mt-12 max-w-lg font-serif text-3xl leading-[1.35] font-semibold tracking-tight text-stone-900">
        从素材到定版，<br />让每一篇校园推文有据可依。
      </h2>
    </aside>
  );
}

interface AccountAuthFormProps {
  mode: 'login' | 'register';
  busy: boolean;
  username: string;
  password: string;
  showPassword: boolean;
  onUsernameChange: (val: string) => void;
  onPasswordChange: (val: string) => void;
  onToggleShowPassword: () => void;
  onToggleMode: () => void;
  onSubmit: (event: SyntheticEvent<HTMLFormElement>) => void;
}

function resolvePasswordBarColor(passwordValid: boolean, passwordLen: number): string {
  if (passwordValid) return 'bg-[#9E1B32]';
  if (passwordLen >= 6) return 'bg-[#B4945A]';
  return 'bg-stone-400';
}

function PasswordStrengthMeter({ passwordLen }: { passwordLen: number }) {
  const passwordValid = passwordLen >= 12;
  const passwordProgress = Math.min(100, Math.round((passwordLen / 12) * 100));
  const widthPct = passwordLen === 0 ? 0 : Math.max(12, passwordProgress);
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-stone-200/75" aria-hidden="true">
      <div
        className={`h-full rounded-full transition-[width] duration-200 ${resolvePasswordBarColor(passwordValid, passwordLen)}`}
        style={{ width: `${widthPct}%` }}
      />
    </div>
  );
}

function UsernameField({
  signup,
  username,
  onUsernameChange,
}: {
  signup: boolean;
  username: string;
  onUsernameChange: (val: string) => void;
}) {
  const usernameLen = username.trim().length;
  const usernameValid = usernameLen >= 3 && usernameLen <= 32;
  const badgeTone = usernameValid ? 'text-[#9E1B32] font-medium' : 'text-stone-500';
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label htmlFor="workspace-username" className="text-xs font-semibold text-stone-800">用户名</Label>
        {signup && (
          <span className={`inline-flex items-center gap-1 text-[11px] transition-colors ${badgeTone}`}>
            {usernameValid && <SealTickSvg />}
            3–32 位字符
          </span>
        )}
      </div>
      <Input
        id="workspace-username"
        name="username"
        value={username}
        onChange={(e) => onUsernameChange(e.target.value)}
        autoComplete="username"
        autoCapitalize="none"
        required
        minLength={3}
        maxLength={32}
        className="foe-auth-input h-10 rounded-lg border-stone-200/95 bg-[#FDFCFB] px-3.5 text-sm text-stone-900 shadow-2xs transition-all focus-visible:border-[#9E1B32]/55 focus-visible:ring-[#9E1B32]/15"
      />
      {signup && <p className="text-xs text-stone-500">字母、数字、下划线或连字符</p>}
    </div>
  );
}

function PasswordField({
  signup,
  password,
  showPassword,
  onPasswordChange,
  onToggleShowPassword,
}: {
  signup: boolean;
  password: string;
  showPassword: boolean;
  onPasswordChange: (val: string) => void;
  onToggleShowPassword: () => void;
}) {
  const passwordLen = password.length;
  const passwordValid = passwordLen >= 12;
  const badgeTone = passwordValid ? 'text-[#9E1B32] font-medium' : 'text-stone-500';
  const countText = passwordLen > 0 ? `已输入 ${passwordLen} / 12 位` : '至少 12 位';
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label htmlFor="workspace-password" className="text-xs font-semibold text-stone-800">密码</Label>
        {signup && (
          <span className={`inline-flex items-center gap-1 text-[11px] transition-colors ${badgeTone}`}>
            {passwordValid && <SealTickSvg />}
            {countText}
          </span>
        )}
      </div>
      <div className="relative">
        <Input
          id="workspace-password"
          name="password"
          type={showPassword ? 'text' : 'password'}
          value={password}
          onChange={(e) => onPasswordChange(e.target.value)}
          autoComplete={signup ? 'new-password' : 'current-password'}
          required
          minLength={12}
          maxLength={128}
          className="foe-auth-input h-10 rounded-lg border-stone-200/95 bg-[#FDFCFB] pr-10 pl-3.5 text-sm text-stone-900 shadow-2xs transition-all focus-visible:border-[#9E1B32]/55 focus-visible:ring-[#9E1B32]/15"
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label={showPassword ? '隐藏输入内容' : '显示输入内容'}
          onClick={onToggleShowPassword}
          className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-stone-400 transition-colors hover:bg-stone-100 hover:text-stone-700"
        >
          {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      </div>
      {signup && <PasswordStrengthMeter passwordLen={passwordLen} />}
    </div>
  );
}

function AccountAuthForm({
  mode,
  busy,
  username,
  password,
  showPassword,
  onUsernameChange,
  onPasswordChange,
  onToggleShowPassword,
  onToggleMode,
  onSubmit,
}: AccountAuthFormProps) {
  const signup = mode === 'register';
  return (
    <form key={mode} className="foe-auth-mode-enter mt-6 space-y-4" onSubmit={onSubmit}>
      <UsernameField signup={signup} username={username} onUsernameChange={onUsernameChange} />
      <PasswordField
        signup={signup}
        password={password}
        showPassword={showPassword}
        onPasswordChange={onPasswordChange}
        onToggleShowPassword={onToggleShowPassword}
      />
      <div className="pt-1">
        <Button type="submit" disabled={busy} className="foe-auth-submit h-10 w-full rounded-lg text-sm font-medium text-white">
          {busy && <Loader2 className="size-4 animate-spin" />}
          {signup ? '注册' : '登录'}
        </Button>
      </div>
      <Button
        type="button"
        variant="ghost"
        disabled={busy}
        className="h-9 w-full rounded-lg text-xs font-medium text-stone-600 hover:bg-stone-100/80 hover:text-stone-900"
        onClick={onToggleMode}
      >
        {signup ? '已有账号，返回登录' : '创建账号'}
      </Button>
    </form>
  );
}

function AccountGateCard({ signup, error, children }: { signup: boolean; error: string; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md lg:col-span-5">
      <div className="mb-6 flex items-center gap-3 lg:hidden">
        <img src={publicAsset('logo.png')} alt="" className="size-10 rounded-xl shadow-2xs" />
        <div>
          <p className="font-semibold text-stone-900">FoeFlow</p>
          <p className="text-xs text-stone-600">华东师大教育学部内容工作台</p>
        </div>
      </div>
      <section className="foe-auth-card rounded-2xl p-6 sm:p-8">
        <h1 className="font-serif text-2xl font-semibold tracking-tight text-stone-900">
          {signup ? '创建 FoeFlow 账号' : '登录 FoeFlow'}
        </h1>
        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-red-200/80 bg-red-50/90 px-3.5 py-2.5 text-xs font-medium text-red-800">
            {error}
          </p>
        )}
        {children}
      </section>
    </div>
  );
}

function SessionPendingState({ hasError }: { hasError: boolean }) {
  if (hasError) {
    return <Button className="mt-5 w-full" variant="outline" onClick={() => window.location.reload()}>重试</Button>;
  }
  return (
    <div role="status" className="mt-6 flex items-center gap-2.5 rounded-xl border border-stone-200/70 bg-stone-50/70 px-4 py-3 text-sm text-stone-600">
      <Loader2 className="size-4 animate-spin text-[#9E1B32]" />
      <span>正在检查登录状态…</span>
    </div>
  );
}

function useAccountSession(onError: (msg: string) => void): MailSession | undefined {
  const [session, setSession] = useState<MailSession>();
  useEffect(() => {
    const controller = new AbortController();
    const handleSessionChange = (event: StorageEvent) => {
      if (event.key === SESSION_CHANGE_KEY) window.location.reload();
    };
    window.addEventListener('storage', handleSessionChange);
    mailRequest<MailSession>('session', { signal: controller.signal }).then((current) => {
      if (controller.signal.aborted) return;
      if (current.username && current.workspaceId) activateWebWorkspace(current.workspaceId);
      setSession(current);
    }).catch(() => {
      if (!controller.signal.aborted) onError('暂时无法检查登录状态，请重试。');
    });
    return () => {
      controller.abort();
      window.removeEventListener('storage', handleSessionChange);
    };
  }, [onError]);
  return session;
}

export default function WebAccountGate({ children }: { children: (account: WebAccount) => ReactNode }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const session = useAccountSession(setError);

  async function submit(event: SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      await mailRequest(mode, { method: 'POST', body: {
        username: String(fields.get('username') ?? username).trim(),
        password: String(fields.get('password') ?? password),
      } });
      reloadForSessionChange();
    } catch (err) {
      setError(err instanceof Error ? err.message : '暂时无法登录，请重试。');
      setBusy(false);
    }
  }

  async function signOut() {
    await mailRequest('logout', { method: 'POST' });
    reloadForSessionChange();
  }

  if (session?.username && session.workspaceId) return children({ username: session.username, signOut });

  const signup = mode === 'register';
  const nextMode = signup ? 'login' : 'register';
  const gateBody = session === undefined ? (
    <SessionPendingState hasError={Boolean(error)} />
  ) : (
    <AccountAuthForm
      mode={mode}
      busy={busy}
      username={username}
      password={password}
      showPassword={showPassword}
      onUsernameChange={setUsername}
      onPasswordChange={setPassword}
      onToggleShowPassword={() => setShowPassword((prev) => !prev)}
      onToggleMode={() => {
        setMode(nextMode);
        setError('');
      }}
      onSubmit={submit}
    />
  );

  return (
    <main className="foe-auth-canvas flex min-h-dvh items-center justify-center px-5 py-10 sm:px-8 lg:py-14">
      <div className="mx-auto grid w-full max-w-5xl items-center gap-10 lg:grid-cols-12">
        <EditorialShowcasePanel />
        <AccountGateCard signup={signup} error={error}>{gateBody}</AccountGateCard>
      </div>
    </main>
  );
}
