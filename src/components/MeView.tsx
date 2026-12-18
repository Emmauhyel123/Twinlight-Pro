import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bell,
  CalendarHeart,
  Camera,
  Download,
  Globe,
  KeyRound,
  LogOut,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  Wrench,
} from 'lucide-react';
import { calculateAnniversaryStats } from '../shared/rules';
import type {
  AppLanguage,
  ChatReport,
  CoupleInfo,
  DifficultyLevel,
  QuestionBankItem,
  SessionInfo,
  ThemeMode,
  UserProfile,
} from '../shared/types';
import { apiFetch, formatRelativeTime, resizeImageFileToJpeg } from '../utils/api';
import { Avatar } from './Avatar';
import { CloudSyncCard } from './CloudSyncCard';

interface MeViewProps {
  user: UserProfile;
  couple: CoupleInfo | null;
  theme: ThemeMode;
  language: AppLanguage;
  canInstallPwa: boolean;
  onTriggerInstallPwa: () => void;
  onChangeTheme: (theme: ThemeMode) => void;
  onChangeLanguage: (lang: AppLanguage) => void;
  onProfileUpdated: (user: UserProfile) => void;
  onCoupleUpdated: (couple: CoupleInfo) => void;
  onSignOut: () => void;
}

export const MeView: React.FC<MeViewProps> = ({
  user,
  couple,
  theme,
  language,
  canInstallPwa,
  onTriggerInstallPwa,
  onChangeTheme,
  onChangeLanguage,
  onProfileUpdated,
  onCoupleUpdated,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(user.displayName);
  const [petName, setPetName] = useState(user.petName);
  const [profession, setProfession] = useState(user.profession);
  const [mood, setMood] = useState(user.mood);
  const [startDate, setStartDate] = useState(couple?.relationshipStartDate ?? '');
  const [prefs, setPrefs] = useState(user.notificationPrefs);
  const [notifStatus, setNotifStatus] = useState<string>(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Admin question bank & moderation
  const [showAdmin, setShowAdmin] = useState(false);
  const [questions, setQuestions] = useState<QuestionBankItem[]>([]);
  const [reports, setReports] = useState<ChatReport[]>([]);
  const [newQText, setNewQText] = useState('');
  const [newQCat, setNewQCat] = useState<QuestionBankItem['category']>('cross_disciplinary');
  const [newQDiff, setNewQDiff] = useState<DifficultyLevel>('Gentle');

  const avatarInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const anniv = calculateAnniversaryStats(startDate || null);

  const loadSessions = useCallback(async () => {
    try {
      const data = await apiFetch<{ sessions: SessionInfo[] }>('/api/auth/sessions');
      setSessions(data.sessions);
    } catch {
      // Ignore
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const loadAdminData = async () => {
    const data = await apiFetch<{ questions: QuestionBankItem[]; reports: ChatReport[] }>(
      '/api/admin/questions'
    );
    setQuestions(data.questions);
    setReports(data.reports);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify({ displayName, petName, profession, mood, notificationPrefs: prefs }),
      });
      onProfileUpdated(res.user);
      if (couple && startDate !== (couple.relationshipStartDate ?? '')) {
        const cRes = await apiFetch<{ couple: CoupleInfo }>('/api/couple/anniversary', {
          method: 'PATCH',
          body: JSON.stringify({ relationshipStartDate: startDate }),
        });
        onCoupleUpdated(cRes.couple);
      }
      setStatusMsg('Profile & sanctuary preferences saved.');
      setTimeout(() => setStatusMsg(null), 2600);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAvatar = async (file: File | undefined) => {
    if (!file) return;
    const { dataUrl } = await resizeImageFileToJpeg(file, 256, 256, 0.86);
    const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ avatarDataUrl: dataUrl }),
    });
    onProfileUpdated(res.user);
    setStatusMsg('Avatar updated (shrunk to 256px JPEG).');
    setTimeout(() => setStatusMsg(null), 2600);
  };

  const handleUploadBanner = async (file: File | undefined) => {
    if (!file) return;
    const { dataUrl } = await resizeImageFileToJpeg(file, 900, 300, 0.85);
    const res = await apiFetch<{ user: UserProfile }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify({ bannerDataUrl: dataUrl }),
    });
    onProfileUpdated(res.user);
    setStatusMsg('Profile banner updated (900×300 JPEG).');
    setTimeout(() => setStatusMsg(null), 2600);
  };

  const requestPushPermission = async () => {
    if (typeof Notification === 'undefined') {
      setNotifStatus('unsupported');
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifStatus(perm);
    if (perm === 'granted') {
      setStatusMsg('Notifications enabled for Twinlight!');
      setTimeout(() => setStatusMsg(null), 2600);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setStatusMsg('Password updated.');
      setTimeout(() => setStatusMsg(null), 2600);
    } catch (err) {
      setErrorMsg((err as Error).message);
    }
  };

  const handleRevokeSession = async (id: string) => {
    await apiFetch(`/api/auth/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadSessions();
  };

  const handleExportData = async () => {
    const data = await apiFetch('/api/account/export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `twinlight-${user.username}-export.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDeleteAccount = async () => {
    await apiFetch('/api/account', { method: 'DELETE' });
    onSignOut();
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQText.trim()) return;
    await apiFetch('/api/admin/questions', {
      method: 'POST',
      body: JSON.stringify({ category: newQCat, difficulty: newQDiff, text: newQText }),
    });
    setNewQText('');
    await loadAdminData();
  };

  const handleToggleRetire = async (q: QuestionBankItem) => {
    await apiFetch(`/api/admin/questions/${encodeURIComponent(q.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ retired: !q.retired }),
    });
    await loadAdminData();
  };

  const handleResolveReport = async (reportId: string, removeMessage: boolean) => {
    await apiFetch(`/api/admin/reports/${encodeURIComponent(reportId)}/resolve`, {
      method: 'POST',
      body: JSON.stringify({ removeMessage }),
    });
    await loadAdminData();
  };

  return (
    <div className="space-y-6">
      {/* Banner + Avatar + Anniversary Hero Card */}
      <section className="tl-glass overflow-hidden rounded-3xl">
        <div className="relative h-40 sm:h-52">
          <img
            src={user.bannerUrl || '/src/assets/images/couple_banner_twilight_1797596326834.jpg'}
            alt="Profile banner"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#140a24]/90 via-transparent to-black/20" />
          <input
            ref={bannerInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleUploadBanner(e.target.files?.[0])}
          />
          <input
            ref={avatarInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => handleUploadAvatar(e.target.files?.[0])}
          />
          <button
            type="button"
            onClick={() => bannerInputRef.current?.click()}
            className="absolute right-4 top-4 inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-black/55 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur-md hover:bg-black/75"
          >
            <Camera className="h-3.5 w-3.5" />
            Change banner
          </button>
        </div>

        <div className="flex flex-wrap items-end justify-between gap-4 px-6 pb-6 -mt-10 relative z-10">
          <div className="flex items-end gap-4">
            <div className="relative">
              <Avatar src={user.avatarUrl} name={user.displayName} size="xl" online />
              <button
                type="button"
                aria-label="Upload new profile photo"
                onClick={() => avatarInputRef.current?.click()}
                className="absolute bottom-0 right-0 flex h-8 w-8 items-center justify-center rounded-full bg-[#ff7aa8] text-[#1a0a2c] shadow-lg hover:brightness-110"
              >
                <Camera className="h-4 w-4" />
              </button>
            </div>
            <div className="pb-1">
              <h1 className="font-display text-2xl font-semibold">{user.displayName}</h1>
              <p className="text-xs text-[var(--tl-ink-muted)]">
                @{user.username} · Called “{user.petName}” · {user.profession}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {user.isAdmin && (
              <button
                type="button"
                onClick={() => {
                  const next = !showAdmin;
                  setShowAdmin(next);
                  if (next) loadAdminData();
                }}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tl-gold)]/45 bg-[#ffd37a]/10 px-3.5 py-2 text-xs font-bold text-[var(--tl-gold)] hover:bg-[#ffd37a]/20"
              >
                <Wrench className="h-3.5 w-3.5" />
                {showAdmin ? 'Close Admin' : 'Question & Mod Admin'}
              </button>
            )}
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-4 py-2 text-xs font-semibold hover:bg-white/10"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>

        {/* Relationship Anniversary Counter Strip (C8) */}
        {anniv && (
          <div className="grid grid-cols-3 border-t border-[var(--tl-border)] bg-white/5 px-6 py-4 text-center">
            <div>
              <p className="font-mono text-xl font-bold text-[var(--tl-rose)]">{anniv.daysTogether}</p>
              <p className="text-[11px] text-[var(--tl-ink-muted)]">Days together</p>
            </div>
            <div>
              <p className="font-mono text-xl font-bold text-[var(--tl-gold)]">{anniv.yearsCompleted}</p>
              <p className="text-[11px] text-[var(--tl-ink-muted)]">Years completed</p>
            </div>
            <div>
              <p className="font-mono text-xl font-bold text-[#8cf5d2]">
                {anniv.daysUntilNextAnniversary === 0 ? 'Today!' : `${anniv.daysUntilNextAnniversary}d`}
              </p>
              <p className="text-[11px] text-[var(--tl-ink-muted)]">Until next anniversary</p>
            </div>
          </div>
        )}
      </section>

      {statusMsg && (
        <div className="rounded-2xl border border-[#8cf5d2]/45 bg-[#8cf5d2]/10 px-4 py-3 text-xs font-semibold text-[#8cf5d2]">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-2xl border border-[#ff7aa8]/45 bg-[#ff7aa8]/10 px-4 py-3 text-xs font-semibold text-[#ff9ec1]">
          {errorMsg}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Profile & Notifications Form */}
        <form onSubmit={handleSaveProfile} className="tl-glass space-y-5 rounded-3xl p-6 lg:col-span-7">
          <h2 className="font-display text-xl font-semibold">Profile &amp; Couple Details</h2>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="me-display" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                Profile name
              </label>
              <input
                id="me-display"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 py-2.5 text-sm dark:bg-white/5"
              />
            </div>
            <div>
              <label htmlFor="me-pet" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                Pet name your lover calls you
              </label>
              <input
                id="me-pet"
                type="text"
                value={petName}
                onChange={(e) => setPetName(e.target.value)}
                className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 py-2.5 text-sm dark:bg-white/5"
              />
            </div>
            <div>
              <label htmlFor="me-prof" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                Profession
              </label>
              <input
                id="me-prof"
                type="text"
                value={profession}
                onChange={(e) => setProfession(e.target.value)}
                className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 py-2.5 text-sm dark:bg-white/5"
              />
            </div>
            <div>
              <label htmlFor="me-anniv" className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--tl-ink-soft)]">
                <CalendarHeart className="h-3.5 w-3.5 text-[var(--tl-rose)]" />
                Relationship start date
              </label>
              <input
                id="me-anniv"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 py-2.5 text-sm dark:bg-white/5"
              />
            </div>
          </div>

          <div>
            <label htmlFor="me-mood" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
              Mood or status line
            </label>
            <input
              id="me-mood"
              type="text"
              value={mood}
              onChange={(e) => setMood(e.target.value)}
              placeholder="What is on your heart today?"
              className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 py-2.5 text-sm dark:bg-white/5"
            />
          </div>

          {/* Notification Settings (B11 + C3) */}
          <div className="border-t border-[var(--tl-border)] pt-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-lg font-semibold">
                <Bell className="h-4 w-4 text-[var(--tl-gold)]" />
                Notifications
              </h3>
              <button
                type="button"
                onClick={requestPushPermission}
                className="rounded-xl border border-[var(--tl-rose)]/50 bg-[#ff7aa8]/15 px-3.5 py-1.5 text-xs font-bold hover:bg-[#ff7aa8]/25"
              >
                {notifStatus === 'granted' ? 'Browser alerts active' : 'Enable notifications'}
              </button>
            </div>
            <p className="text-[11px] text-[var(--tl-ink-muted)]">
              On iPhone: tap Share → Add to Home Screen first to enable web push alerts.
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {(
                [
                  ['coupleMessages', 'Couple chat messages'],
                  ['groupMessages', 'Couples group messages'],
                  ['incomingCalls', 'Incoming voice calls'],
                  ['duoGameNudges', 'Gentle duo game nudges (max 1 / 90s)'],
                  ['puzzleEvents', 'Lighthouse round & solve alerts'],
                  ['arenaEvents', 'Couples Arena updates'],
                  ['dailyLighthouseReminder', 'Daily Lighthouse reminder'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 py-2.5 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[key])}
                    onChange={(e) => setPrefs((p) => ({ ...p, [key]: e.target.checked }))}
                    className="h-4 w-4 accent-[#ff7aa8]"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="tl-btn-primary min-h-[46px] rounded-2xl px-6 py-2.5 text-sm"
          >
            {busy ? 'Saving…' : 'Save changes'}
          </button>
        </form>

        {/* Appearance, Language, Install & Account Safety (C6 + C12) */}
        <div className="space-y-6 lg:col-span-5">
          <CloudSyncCard
            user={user}
            couple={couple}
            theme={theme}
            language={language}
            onChangeTheme={onChangeTheme}
            onChangeLanguage={onChangeLanguage}
            onRestoreStartDate={(date) => setStartDate(date)}
          />

          <section className="tl-glass space-y-4 rounded-3xl p-6">
            <h2 className="font-display text-xl font-semibold">Look &amp; Language</h2>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-[var(--tl-ink-soft)]">Theme</span>
              <div className="inline-flex rounded-xl border border-[var(--tl-border)] bg-black/5 p-1 dark:bg-black/20">
                <button
                  type="button"
                  onClick={() => onChangeTheme('dark')}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold ${
                    theme === 'dark' ? 'bg-[#8b6cff]/35 text-white' : 'text-[var(--tl-ink-muted)]'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  Night Plum
                </button>
                <button
                  type="button"
                  onClick={() => onChangeTheme('light')}
                  className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-bold ${
                    theme === 'light' ? 'bg-[#ff7aa8]/30 text-[#221036]' : 'text-[var(--tl-ink-muted)]'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  Dawn Rose
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="me-lang" className="flex items-center gap-1.5 text-xs font-semibold text-[var(--tl-ink-soft)]">
                <Globe className="h-3.5 w-3.5" />
                Language
              </label>
              <select
                id="me-lang"
                value={language}
                onChange={(e) => onChangeLanguage(e.target.value as AppLanguage)}
                className="rounded-xl border border-[var(--tl-border)] bg-white/85 px-3 py-2 text-xs font-semibold dark:bg-white/5"
              >
                <option value="en">English</option>
                <option value="fr">Français</option>
                <option value="es">Español</option>
              </select>
            </div>

            {canInstallPwa && (
              <button
                type="button"
                onClick={onTriggerInstallPwa}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[var(--tl-gold)]/45 bg-[#ffd37a]/10 px-4 py-2 text-xs font-bold text-[var(--tl-gold)] hover:bg-[#ffd37a]/20"
              >
                <Smartphone className="h-4 w-4" />
                Install Twinlight to Home Screen
              </button>
            )}
          </section>

          <section className="tl-glass space-y-4 rounded-3xl p-6">
            <h2 className="flex items-center gap-2 font-display text-xl font-semibold">
              <ShieldCheck className="h-5 w-5 text-[#8cf5d2]" />
              Account Safety
            </h2>

            <form onSubmit={handleChangePassword} className="space-y-2.5">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--tl-ink-soft)]">
                <KeyRound className="h-3.5 w-3.5" />
                Change password
              </p>
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                aria-label="Current password"
                className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-3.5 py-2 text-xs dark:bg-white/5"
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 6 chars)"
                aria-label="New password"
                className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-3.5 py-2 text-xs dark:bg-white/5"
              />
              <button
                type="submit"
                className="min-h-[38px] rounded-xl border border-[var(--tl-border)] bg-white/8 px-4 py-1.5 text-xs font-bold hover:bg-white/15"
              >
                Update password
              </button>
            </form>

            {/* Active Sessions */}
            <div className="border-t border-[var(--tl-border)] pt-3 space-y-2">
              <p className="text-xs font-semibold text-[var(--tl-ink-soft)]">
                Active sessions ({sessions.length})
              </p>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 py-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold">
                      {s.isCurrent ? 'This browser' : s.userAgent.slice(0, 32)}
                    </p>
                    <p className="text-[var(--tl-ink-muted)]">
                      Active {formatRelativeTime(s.lastUsedAt)}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRevokeSession(s.id)}
                      className="rounded-lg px-2 py-1 text-[#ff7aa8] hover:bg-white/10"
                    >
                      End
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2 border-t border-[var(--tl-border)] pt-4">
              <button
                type="button"
                onClick={handleExportData}
                className="inline-flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 py-2 text-xs font-semibold hover:bg-white/10"
              >
                <Download className="h-3.5 w-3.5" />
                Export my data
              </button>
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#ff7aa8]/40 bg-[#ff7aa8]/10 px-3 py-2 text-xs font-semibold text-[#ff9ec1] hover:bg-[#ff7aa8]/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete account
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDeleteAccount}
                  className="min-h-[40px] rounded-xl bg-[#ff4d84] px-3.5 py-2 text-xs font-bold text-white"
                >
                  Confirm permanent delete
                </button>
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Admin Panel: Question Bank & General Chat Moderation (C5 + C7) */}
      {showAdmin && user.isAdmin && (
        <section className="tl-glass space-y-5 rounded-3xl p-6">
          <h2 className="font-display text-xl font-semibold">
            Question Bank ({questions.length} prompts) &amp; Moderation
          </h2>
          <form onSubmit={handleAddQuestion} className="grid gap-3 sm:grid-cols-12">
            <select
              aria-label="Prompt category"
              value={newQCat}
              onChange={(e) => setNewQCat(e.target.value as QuestionBankItem['category'])}
              className="rounded-xl border border-[var(--tl-border)] bg-white/85 px-3 py-2.5 text-xs sm:col-span-3 dark:bg-white/5"
            >
              <option value="cross_disciplinary">Cross-Disciplinary</option>
              <option value="tod_sweet_truth">Sweet Truth</option>
              <option value="tod_flirty_truth">Flirty Truth</option>
              <option value="tod_sweet_dare">Sweet Dare</option>
              <option value="tod_flirty_dare">Flirty Dare</option>
              <option value="love_notes">Love Notes</option>
            </select>
            <select
              aria-label="Prompt difficulty"
              value={newQDiff}
              onChange={(e) => setNewQDiff(e.target.value as DifficultyLevel)}
              className="rounded-xl border border-[var(--tl-border)] bg-white/85 px-3 py-2.5 text-xs sm:col-span-2 dark:bg-white/5"
            >
              <option value="Gentle">Gentle</option>
              <option value="Deep">Deep</option>
              <option value="Playful">Playful</option>
            </select>
            <input
              type="text"
              value={newQText}
              onChange={(e) => setNewQText(e.target.value)}
              placeholder="Write a new prompt (use {p1} and {p2} for professions)…"
              className="rounded-xl border border-[var(--tl-border)] bg-white/85 px-3.5 py-2.5 text-xs sm:col-span-5 dark:bg-white/5"
            />
            <button type="submit" className="tl-btn-primary rounded-xl px-4 py-2.5 text-xs sm:col-span-2">
              Add prompt
            </button>
          </form>

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              <p className="text-xs font-bold text-[var(--tl-ink-soft)]">Recent Prompts</p>
              {questions.slice(0, 18).map((q) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className={`truncate ${q.retired ? 'line-through opacity-50' : ''}`}>
                      {q.text}
                    </p>
                    <p className="text-[10px] text-[var(--tl-ink-muted)]">
                      {q.category} · {q.difficulty}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleRetire(q)}
                    className="shrink-0 rounded-lg border border-[var(--tl-border)] px-2.5 py-1 text-[10px] font-semibold hover:bg-white/10"
                  >
                    {q.retired ? 'Restore' : 'Retire'}
                  </button>
                </div>
              ))}
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
              <p className="text-xs font-bold text-[var(--tl-ink-soft)]">
                Moderation Reports ({reports.filter((r) => !r.resolved).length} open)
              </p>
              {reports.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--tl-border)] p-4 text-xs text-[var(--tl-ink-muted)]">
                  All quiet — no reported messages in General chat.
                </p>
              ) : (
                reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="rounded-xl border border-[var(--tl-border)] bg-white/5 p-3 text-xs space-y-2"
                  >
                    <p className="font-semibold">“{rep.messageSnippet}”</p>
                    <p className="text-[11px] text-[var(--tl-ink-muted)]">
                      Reported by {rep.reportedByName} · {rep.reason}
                    </p>
                    {!rep.resolved && (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleResolveReport(rep.id, true)}
                          className="rounded-lg bg-[#ff4d84]/25 px-2.5 py-1 text-[11px] font-bold text-[#ff9ec1]"
                        >
                          Remove message &amp; media
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResolveReport(rep.id, false)}
                          className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px]"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
};
