import React, { useEffect, useState } from 'react';
import { Cloud, Copy, Check, Eye, EyeOff, KeyRound, Sparkles, UserPlus } from 'lucide-react';
import type { CoupleInfo, UserProfile } from '../shared/types';
import { apiFetch, setAuthToken } from '../utils/api';
import { TwinlightLogo } from './AmbientBackdrop';
import { useFirebase } from './FirebaseProvider';

interface AuthPayload {
  token?: string;
  isNewAccount?: boolean;
  recoveryCode?: string | null;
  newRecoveryCode?: string | null;
  user: UserProfile;
  couple: CoupleInfo | null;
}

interface AuthViewProps {
  onAuthenticated: (payload: AuthPayload) => void;
}

function modeFromPathname(pathname: string): 'login' | 'signup' | 'recover' {
  const clean = pathname.toLowerCase();
  if (clean === '/signup' || clean === '/register') return 'signup';
  if (clean === '/recover' || clean === '/forgot-password') return 'recover';
  return 'login';
}

export const AuthView: React.FC<AuthViewProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup' | 'recover'>(() =>
    typeof window !== 'undefined' ? modeFromPathname(window.location.pathname) : 'login'
  );
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [profession, setProfession] = useState('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const { firebaseUser, cloudBusy, cloudError, signInWithGoogle, signOutFirebase } = useFirebase();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setMode(modeFromPathname(window.location.pathname));
      setError(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const intent = mode === 'signup' ? 'signup' : 'login';
      const data = await apiFetch<AuthPayload>('/api/auth/enter', {
        method: 'POST',
        body: JSON.stringify({
          username,
          password,
          profession: mode === 'signup' ? profession : undefined,
          intent,
        }),
      });
      if (data.token) setAuthToken(data.token);
      if (typeof window !== 'undefined' && ['/login', '/signup', '/register', '/recover', '/forgot-password'].includes(window.location.pathname.toLowerCase())) {
        window.history.replaceState(null, '', '/');
      }
      onAuthenticated(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const data = await apiFetch<AuthPayload>('/api/auth/recover', {
        method: 'POST',
        body: JSON.stringify({
          username,
          recoveryCode: recoveryCodeInput,
          newPassword,
        }),
      });
      if (data.token) setAuthToken(data.token);
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/');
      }
      onAuthenticated({
        ...data,
        recoveryCode: data.newRecoveryCode ?? null,
      });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const quickDemoLogin = async (demoUsername: string) => {
    setError(null);
    setBusy(true);
    try {
      const data = await apiFetch<AuthPayload>('/api/auth/enter', {
        method: 'POST',
        body: JSON.stringify({ username: demoUsername, password: 'twilight24', intent: 'login' }),
      });
      if (data.token) setAuthToken(data.token);
      if (typeof window !== 'undefined' && ['/login', '/signup', '/register', '/recover'].includes(window.location.pathname.toLowerCase())) {
        window.history.replaceState(null, '', '/');
      }
      onAuthenticated(data);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const completeGoogleLogin = async (fbUser: { getIdToken: () => Promise<string> }) => {
    setError(null);
    setBusy(true);
    try {
      const idToken = await fbUser.getIdToken();
      const data = await apiFetch<AuthPayload>('/api/auth/firebase', {
        method: 'POST',
        body: JSON.stringify({ idToken }),
      });
      if (data.token) setAuthToken(data.token);
      if (typeof window !== 'undefined' && ['/login', '/signup', '/register', '/recover', '/forgot-password'].includes(window.location.pathname.toLowerCase())) {
        window.history.replaceState(null, '', '/');
      }
      onAuthenticated(data);
    } catch (err) {
      setError((err as Error).message || 'Could not finish Google sign-in.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    const fbUser = await signInWithGoogle();
    if (fbUser) {
      await completeGoogleLogin(fbUser);
    }
  };

  const switchMode = (next: 'login' | 'signup' | 'recover') => {
    setMode(next);
    setError(null);
    if (typeof window !== 'undefined') {
      const targetPath = next === 'signup' ? '/signup' : next === 'recover' ? '/recover' : '/login';
      if (window.location.pathname !== targetPath) {
        window.history.pushState(null, '', targetPath);
      }
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl items-center px-4 py-10 sm:px-8">
      <div className="grid w-full items-stretch gap-8 lg:grid-cols-12">
        {/* Left romantic showcase panel */}
        <section className="relative flex flex-col justify-between overflow-hidden rounded-3xl border border-[var(--tl-border)] lg:col-span-7">
          <img
            src="/src/assets/images/couple_banner_twilight_1797596326834.jpg"
            alt="Coastal lighthouse glowing at dusk under a plum starry sky"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#140a24]/95 via-[#1a0c30]/55 to-[#140a24]/30" />
          <div className="relative z-10 flex items-center gap-3 p-7 sm:p-10">
            <TwinlightLogo size={52} />
            <div>
              <span className="font-display text-2xl font-semibold tracking-tight text-white">
                Twinlight
              </span>
              <p className="text-xs text-[#e5d4f0]">For two hearts keeping watch across the miles</p>
            </div>
          </div>

          <div className="relative z-10 space-y-4 p-7 pt-24 sm:p-10">
            <h1 className="font-display text-3xl font-semibold leading-tight text-white sm:text-5xl">
              Two lights meeting in the dark.
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-[#ece0f5] sm:text-base">
              Guide each other through The Lighthouse puzzle, share secret Love Notes, compete together
              in Couples Arena, talk by voice, and keep every late-night answer in your timeline.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-2 text-xs text-[#ffd37a]">
              <span>No email required</span>
              <span aria-hidden="true">·</span>
              <span>90-day private sessions</span>
              <span aria-hidden="true">·</span>
              <span>Live WebSocket sync</span>
            </div>
          </div>
        </section>

        {/* Right Log In / Sign Up glass card */}
        <section className="tl-glass-strong flex flex-col justify-between rounded-3xl p-7 sm:p-9 lg:col-span-5">
          <div>
            {mode !== 'recover' ? (
              <div
                role="tablist"
                aria-label="Authentication page"
                className="mb-6 grid grid-cols-2 gap-1.5 rounded-2xl border border-[var(--tl-border)] bg-black/10 p-1.5 dark:bg-black/30"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  className={`min-h-[42px] rounded-xl px-4 py-2 text-xs font-extrabold tracking-wide transition-shadow whitespace-nowrap ${
                    mode === 'login'
                      ? 'bg-gradient-to-r from-[#ff7aa8] to-[#ffd37a] text-[#140a24] shadow-md'
                      : 'text-[var(--tl-ink-soft)] hover:text-[var(--tl-ink)]'
                  }`}
                >
                  Log In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`min-h-[42px] rounded-xl px-4 py-2 text-xs font-extrabold tracking-wide transition-shadow whitespace-nowrap ${
                    mode === 'signup'
                      ? 'bg-gradient-to-r from-[#ff7aa8] to-[#ffd37a] text-[#140a24] shadow-md'
                      : 'text-[var(--tl-ink-soft)] hover:text-[var(--tl-ink)]'
                  }`}
                >
                  Sign Up
                </button>
              </div>
            ) : null}

            <div className="mb-5 flex items-center justify-between gap-2">
              <h2 className="font-display text-2xl font-semibold">
                {mode === 'login'
                  ? 'Log in to Twinlight'
                  : mode === 'signup'
                    ? 'Create your account'
                    : 'Reset with recovery code'}
              </h2>
              <button
                type="button"
                onClick={() => switchMode(mode === 'recover' ? 'login' : 'recover')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--tl-rose)] hover:underline whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {mode === 'recover' ? 'Back to Log In' : 'Forgot password?'}
              </button>
            </div>

            {mode !== 'recover' ? (
              <form onSubmit={handleAuthSubmit} className="space-y-4" noValidate>
                <p className="text-xs leading-relaxed text-[var(--tl-ink-muted)]">
                  {mode === 'login'
                    ? 'Welcome back. Enter your existing username and password to sign into your couple space.'
                    : 'New here? Pick a username and password — you will receive a one-time recovery code and a pairing code for your partner.'}
                </p>

                <div>
                  <label htmlFor="tl-username" className="mb-1.5 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                    Username
                  </label>
                  <input
                    id="tl-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={mode === 'login' ? 'e.g. maya_lin' : 'e.g. clara_moon'}
                    required
                    className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 text-sm text-[var(--tl-ink)] placeholder:text-[var(--tl-ink-muted)] focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                  />
                  {mode === 'signup' && (
                    <span className="mt-1 block text-[11px] text-[var(--tl-ink-muted)]">
                      3–20 letters, numbers, or underscores
                    </span>
                  )}
                </div>

                <div>
                  <label htmlFor="tl-password" className="mb-1.5 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="tl-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'login' ? 'Enter your password' : 'At least 6 characters'}
                      required
                      className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 pr-11 text-sm text-[var(--tl-ink)] placeholder:text-[var(--tl-ink-muted)] focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--tl-ink-muted)] hover:text-[var(--tl-ink)]"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {mode === 'signup' && (
                  <div>
                    <label htmlFor="tl-profession" className="mb-1.5 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                      What do you do? <span className="font-normal text-[var(--tl-ink-muted)]">(optional)</span>
                    </label>
                    <input
                      id="tl-profession"
                      type="text"
                      value={profession}
                      onChange={(e) => setProfession(e.target.value)}
                      placeholder="e.g. Nurse, Architect, Teacher, Musician"
                      className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 text-sm text-[var(--tl-ink)] placeholder:text-[var(--tl-ink-muted)] focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                    />
                  </div>
                )}

                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#ff7aa8]/45 bg-[#ff7aa8]/12 px-4 py-2.5 text-xs font-semibold text-[#be185d] dark:text-[#ff9ec1]"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="tl-btn-primary mt-2 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-2xl px-6 py-3 text-sm"
                >
                  {busy
                    ? mode === 'login'
                      ? 'Logging in…'
                      : 'Creating account…'
                    : mode === 'login'
                      ? 'Log In'
                      : 'Sign Up'}
                </button>

                <p className="pt-1 text-center text-xs text-[var(--tl-ink-muted)]">
                  {mode === 'login' ? (
                    <>
                      Don&apos;t have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('signup')}
                        className="font-bold text-[var(--tl-rose)] hover:underline"
                      >
                        Sign up
                      </button>
                    </>
                  ) : (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-bold text-[var(--tl-rose)] hover:underline"
                      >
                        Log in
                      </button>
                    </>
                  )}
                </p>
              </form>
            ) : (
              <form onSubmit={handleRecover} className="space-y-4" noValidate>
                <p className="text-xs leading-relaxed text-[var(--tl-ink-muted)]">
                  Enter the one-time recovery code saved when you first created your account.
                </p>
                <div>
                  <label htmlFor="tl-rec-user" className="mb-1.5 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                    Username
                  </label>
                  <input
                    id="tl-rec-user"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Your username"
                    required
                    className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                  />
                </div>
                <div>
                  <label htmlFor="tl-rec-code" className="mb-1.5 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                    Recovery code
                  </label>
                  <input
                    id="tl-rec-code"
                    type="text"
                    value={recoveryCodeInput}
                    onChange={(e) => setRecoveryCodeInput(e.target.value)}
                    placeholder="TWLN-XXXX-XXXX"
                    required
                    className="font-mono w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 text-sm uppercase focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                  />
                </div>
                <div>
                  <label htmlFor="tl-rec-pass" className="mb-1.5 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                    New password
                  </label>
                  <input
                    id="tl-rec-pass"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 6 characters"
                    required
                    className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                  />
                </div>
                {error && (
                  <div
                    role="alert"
                    className="rounded-xl border border-[#ff7aa8]/45 bg-[#ff7aa8]/12 px-4 py-2.5 text-xs font-semibold text-[#be185d] dark:text-[#ff9ec1]"
                  >
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="tl-btn-primary mt-2 flex min-h-[48px] w-full items-center justify-center rounded-2xl px-6 py-3 text-sm"
                >
                  {busy ? 'Resetting…' : 'Reset password & log in'}
                </button>
              </form>
            )}
          </div>

          <div className="mt-8 border-t border-[var(--tl-border)] pt-5 space-y-4">
            <div>
              {firebaseUser ? (
                <div className="space-y-2">
                  <button
                    type="button"
                    disabled={busy || cloudBusy}
                    onClick={() => void completeGoogleLogin(firebaseUser)}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--tl-mint)]/45 bg-[#8cf5d2]/12 px-4 py-2 text-xs font-bold text-[var(--tl-ink)] transition-colors hover:bg-[#8cf5d2]/20 disabled:opacity-50"
                  >
                    <Cloud className="h-4 w-4 text-[var(--tl-mint)]" />
                    <span className="truncate">
                      {busy ? 'Signing in…' : `Continue as ${firebaseUser.displayName || firebaseUser.email}`}
                    </span>
                  </button>
                  <div className="flex items-center justify-between px-1 text-[11px] text-[var(--tl-ink-muted)]">
                    <span className="truncate">Google: {firebaseUser.email}</span>
                    <button
                      type="button"
                      onClick={signOutFirebase}
                      className="shrink-0 font-semibold text-[var(--tl-ink)] hover:underline"
                    >
                      Use another account
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busy || cloudBusy}
                  onClick={() => void handleGoogleSignIn()}
                  className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--tl-violet)]/45 bg-[#8b6cff]/10 px-4 py-2 text-xs font-bold text-[var(--tl-ink)] transition-colors hover:bg-[#8b6cff]/20 disabled:opacity-50"
                >
                  <Cloud className="h-4 w-4 text-[var(--tl-violet)]" />
                  {cloudBusy || busy ? 'Signing in with Google…' : 'Continue with Google'}
                </button>
              )}
              {cloudError && (
                <p role="alert" className="mt-2 text-xs font-semibold text-[#be185d] dark:text-[#ff9ec1]">
                  {cloudError}
                </p>
              )}
            </div>

            <div>
              <p className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-[var(--tl-ink-muted)]">
                <Sparkles className="h-3.5 w-3.5 text-[var(--tl-gold)]" />
                Instant demo login (already paired)
              </p>
              <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => quickDemoLogin('maya_lin')}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--tl-border)] bg-black/5 px-3 py-2 text-xs font-semibold text-[var(--tl-ink)] transition-colors hover:border-[var(--tl-rose)]/60 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
              >
                Maya (Dials)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => quickDemoLogin('liam_hart')}
                className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--tl-border)] bg-black/5 px-3 py-2 text-xs font-semibold text-[var(--tl-ink)] transition-colors hover:border-[var(--tl-gold)]/60 hover:bg-black/10 dark:bg-white/5 dark:hover:bg-white/10"
              >
                Liam (Clues)
              </button>
            </div>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
};

interface PairingViewProps {
  user: UserProfile;
  couple: CoupleInfo | null;
  recoveryCode: string | null;
  onDismissRecoveryCode: () => void;
  onPaired: (payload: { couple: CoupleInfo }) => void;
  onRefreshBootstrap: () => Promise<void>;
  onSignOut: () => void;
}

export const PairingView: React.FC<PairingViewProps> = ({
  user,
  couple,
  recoveryCode,
  onDismissRecoveryCode,
  onPaired,
  onRefreshBootstrap,
  onSignOut,
}) => {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [copiedRec, setCopiedRec] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const createInvite = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ couple: CoupleInfo }>('/api/couple/create', { method: 'POST' });
      onPaired({ couple: res.couple });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const joinInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await apiFetch('/api/couple/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: joinCode }),
      });
      await onRefreshBootstrap();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async (text: string, isRec = false) => {
    try {
      await navigator.clipboard.writeText(text);
      if (isRec) {
        setCopiedRec(true);
        setTimeout(() => setCopiedRec(false), 2000);
      } else {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-4 py-10">
      {recoveryCode && (
        <div
          role="dialog"
          aria-label="Save your recovery code"
          className="tl-glass-strong mb-6 rounded-3xl border-[#ffd37a]/40 p-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-xl font-semibold text-[var(--tl-gold)]">
                Save your one-time recovery code
              </h2>
              <p className="text-xs leading-relaxed text-[var(--tl-ink-soft)]">
                Twinlight does not ask for your email. Keep this code somewhere safe — it is the only
                way to reset your password later.
              </p>
            </div>
            <button
              type="button"
              onClick={() => copyCode(recoveryCode, true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[var(--tl-gold)]/40 bg-[#ffd37a]/10 px-4 py-2 font-mono text-sm font-semibold text-[var(--tl-gold)]"
            >
              {recoveryCode}
              {copiedRec ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={onDismissRecoveryCode}
              className="rounded-xl bg-white/10 px-4 py-2 text-xs font-semibold hover:bg-white/15"
            >
              I saved it safely
            </button>
          </div>
        </div>
      )}

      <div className="tl-glass-strong rounded-3xl p-7 sm:p-10">
        <div className="mb-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <TwinlightLogo size={44} />
            <div>
              <h1 className="font-display text-2xl font-semibold sm:text-3xl">
                Pair with your partner, {user.displayName}
              </h1>
              <p className="text-xs text-[var(--tl-ink-muted)]">
                Signed in as @{user.username} · {user.profession}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSignOut}
            className="min-h-[40px] rounded-xl border border-[var(--tl-border)] px-3.5 py-2 text-xs font-semibold text-[var(--tl-ink-soft)] hover:bg-white/10 whitespace-nowrap"
          >
            Sign out
          </button>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-6">
            <h2 className="font-display text-lg font-semibold">1. Create an invite code</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--tl-ink-muted)]">
              Generate a private pairing code and send it to your partner. As soon as they join,
              your Lighthouse, chats, and timeline light up.
            </p>
            {couple?.inviteCode ? (
              <div className="mt-5 space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-[var(--tl-rose)]/40 bg-[#ff7aa8]/10 px-4 py-3">
                  <span className="font-mono text-xl font-bold tracking-widest text-[var(--tl-rose)]">
                    {couple.inviteCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyCode(couple.inviteCode)}
                    aria-label="Copy invite code"
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-white/10 px-3 py-1.5 text-xs font-semibold hover:bg-white/15"
                  >
                    {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
                <p className="text-xs text-[var(--tl-ink-muted)]">
                  Waiting for your partner to enter this code…
                </p>
              </div>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={createInvite}
                className="tl-btn-primary mt-5 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm"
              >
                <UserPlus className="h-4 w-4" />
                Generate invite code
              </button>
            )}
          </div>

          <form
            onSubmit={joinInvite}
            className="flex flex-col justify-between rounded-2xl border border-[var(--tl-border)] bg-white/5 p-6"
          >
            <div>
              <h2 className="font-display text-lg font-semibold">2. Join with partner’s code</h2>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--tl-ink-muted)]">
                Already received a code from your partner? Paste it below to link your lights.
              </p>
              <label htmlFor="tl-pair-code" className="sr-only">
                Partner invite code
              </label>
              <input
                id="tl-pair-code"
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="e.g. TWIN-7K4M"
                className="font-mono mt-4 w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 text-sm uppercase tracking-wider text-[var(--tl-ink)] focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
              />
            </div>
            <button
              type="submit"
              disabled={busy || !joinCode.trim()}
              className="mt-4 flex min-h-[46px] w-full items-center justify-center rounded-xl border border-[var(--tl-rose)]/60 bg-[#ff7aa8]/15 px-4 py-2.5 text-sm font-bold text-[var(--tl-ink)] transition-colors hover:bg-[#ff7aa8]/25 disabled:opacity-50"
            >
              Link with partner
            </button>
          </form>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-5 rounded-xl border border-[#ff7aa8]/45 bg-[#ff7aa8]/12 px-4 py-2.5 text-xs font-semibold text-[#be185d] dark:text-[#ff9ec1]"
          >
            {error}
          </div>
        )}
      </div>
    </main>
  );
};
