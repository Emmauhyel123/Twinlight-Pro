import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Gift,
  Heart,
  Hourglass,
  Lock,
  MailOpen,
  Pin,
  Plus,
  Send,
  Shuffle,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  COUPON_TEMPLATES,
  DATE_WHEEL_FALLBACKS,
  LOVE_JAR_META,
  MOOD_OPTIONS,
  OPEN_WHEN_PRESETS,
  PING_PRESETS,
} from '../shared/sweetContent';
import { getNextLoveMilestone, pickRandomIndex } from '../shared/sweetRules';
import type {
  BucketCategory,
  LoveJarCategory,
  LoveJarNote,
  SweetSanctuaryOverview,
  UserProfile,
} from '../shared/types';
import { apiFetch, formatRelativeTime, playSoftTone } from '../utils/api';
import { CupidPanel } from './CupidPanel';
import { DateWheel } from './DateWheel';

type UsSubTab = 'rituals' | 'jar' | 'coupons' | 'bucket' | 'capsules' | 'cupid';

interface UsViewProps {
  user: UserProfile;
  partner: UserProfile | null;
  wsTick: number;
  sweetOverride: SweetSanctuaryOverview | null;
  onHeartsBurst: () => void;
  onSendDraftToChat: (text: string) => void;
}

export const UsView: React.FC<UsViewProps> = ({
  user,
  partner,
  wsTick,
  sweetOverride,
  onHeartsBurst,
  onSendDraftToChat,
}) => {
  const [tab, setTab] = useState<UsSubTab>('rituals');
  const [data, setData] = useState<SweetSanctuaryOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Mood draft
  const [moodNote, setMoodNote] = useState('');

  // Love Jar state
  const [jarText, setJarText] = useState('');
  const [jarCat, setJarCat] = useState<LoveJarCategory>('sweet');
  const [pulledNote, setPulledNote] = useState<LoveJarNote | null>(null);
  const [lastPulledIdx, setLastPulledIdx] = useState(-1);

  // Coupons state
  const [cpnTitle, setCpnTitle] = useState('');
  const [cpnDesc, setCpnDesc] = useState('');

  // Bucket list state
  const [bktTitle, setBktTitle] = useState('');
  const [bktCat, setBktCat] = useState<BucketCategory>('date');
  const [bktNote, setBktNote] = useState('');

  // Capsule state
  const [capTitle, setCapTitle] = useState('');
  const [capBody, setCapBody] = useState('');
  const [capMode, setCapMode] = useState<'date' | 'openWhen'>('date');
  const [capDate, setCapDate] = useState(() => {
    const d = new Date(Date.now() + 7 * 86_400_000);
    return d.toISOString().slice(0, 10);
  });
  const [capOpenWhen, setCapOpenWhen] = useState(OPEN_WHEN_PRESETS[0]);
  const [openCapsuleId, setOpenCapsuleId] = useState<string | null>(null);

  const flash = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  };

  const load = useCallback(async () => {
    try {
      const ov = await apiFetch<SweetSanctuaryOverview>('/api/sweet/overview');
      setData(ov);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load, wsTick]);

  useEffect(() => {
    if (sweetOverride) {
      setData(sweetOverride);
    }
  }, [sweetOverride]);

  const milestone = useMemo(
    () => getNextLoveMilestone(data?.relationshipStartDate),
    [data?.relationshipStartDate]
  );

  const myMood = data?.moodsByUserId[user.id] ?? null;
  const partnerMood = partner ? data?.moodsByUserId[partner.id] ?? null : null;

  const wheelOptions = useMemo(() => {
    const unchecked = (data?.bucketItems ?? []).filter((b) => !b.completed).map((b) => b.title);
    const combined = [...unchecked];
    for (const fb of DATE_WHEEL_FALLBACKS) {
      if (combined.length >= 8) break;
      if (!combined.includes(fb)) combined.push(fb);
    }
    return combined;
  }, [data?.bucketItems]);

  const handleSetMood = async (moodId: string) => {
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>('/api/sweet/mood', {
        method: 'POST',
        body: JSON.stringify({ moodId, note: moodNote }),
      });
      setData(res.overview);
      flash('Updated your shared vibe.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleSendPing = async (presetId: string, alsoPostToChat = false) => {
    try {
      onHeartsBurst();
      playSoftTone('chime');
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>('/api/sweet/ping', {
        method: 'POST',
        body: JSON.stringify({ presetId, alsoPostToChat }),
      });
      setData(res.overview);
      flash(alsoPostToChat ? 'Sent ping & posted to Couple Chat.' : 'Sweet ping delivered.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddJarNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jarText.trim()) return;
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>('/api/sweet/jar', {
        method: 'POST',
        body: JSON.stringify({ text: jarText, category: jarCat }),
      });
      setData(res.overview);
      setJarText('');
      onHeartsBurst();
      flash('Folded and dropped into your Love Jar.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handlePullJarNote = () => {
    const notes = data?.jarNotes ?? [];
    if (notes.length === 0) return;
    const idx = pickRandomIndex(notes.length, lastPulledIdx);
    setLastPulledIdx(idx);
    setPulledNote(notes[idx]);
    playSoftTone('chime');
    onHeartsBurst();
  };

  const handleTogglePin = async (id: string) => {
    const res = await apiFetch<{ overview: SweetSanctuaryOverview }>(
      `/api/sweet/jar/${encodeURIComponent(id)}/pin`,
      { method: 'POST' }
    );
    setData(res.overview);
  };

  const handleDeleteJarNote = async (id: string) => {
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>(
        `/api/sweet/jar/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      setData(res.overview);
      if (pulledNote?.id === id) setPulledNote(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCreateCoupon = async (title: string, description: string) => {
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>('/api/sweet/coupons', {
        method: 'POST',
        body: JSON.stringify({ title, description }),
      });
      setData(res.overview);
      setCpnTitle('');
      setCpnDesc('');
      flash('Love coupon gifted!');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleCouponAction = async (id: string, action: 'redeem' | 'fulfill' | 'restore') => {
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>(
        `/api/sweet/coupons/${encodeURIComponent(id)}/action`,
        { method: 'POST', body: JSON.stringify({ action }) }
      );
      setData(res.overview);
      if (action === 'redeem') {
        onHeartsBurst();
        playSoftTone('chime');
        flash('Coupon redeemed! Hearts sent.');
      } else if (action === 'fulfill') {
        flash('Marked fulfilled — so sweet!');
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleAddBucket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bktTitle.trim()) return;
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>('/api/sweet/bucket', {
        method: 'POST',
        body: JSON.stringify({ title: bktTitle, category: bktCat, note: bktNote }),
      });
      setData(res.overview);
      setBktTitle('');
      setBktNote('');
      flash('Added to your shared bucket list.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleToggleBucket = async (id: string) => {
    const res = await apiFetch<{ overview: SweetSanctuaryOverview }>(
      `/api/sweet/bucket/${encodeURIComponent(id)}/toggle`,
      { method: 'POST', body: JSON.stringify({ saveToMemories: true }) }
    );
    setData(res.overview);
    onHeartsBurst();
  };

  const handleDeleteBucket = async (id: string) => {
    const res = await apiFetch<{ overview: SweetSanctuaryOverview }>(
      `/api/sweet/bucket/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    setData(res.overview);
  };

  const handleAddCapsule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>('/api/sweet/capsules', {
        method: 'POST',
        body: JSON.stringify({
          title: capTitle,
          body: capBody,
          unlockAt: capMode === 'date' ? capDate : null,
          openWhen: capMode === 'openWhen' ? capOpenWhen : null,
        }),
      });
      setData(res.overview);
      setCapTitle('');
      setCapBody('');
      onHeartsBurst();
      flash(capMode === 'date' ? 'Sealed inside your Time Capsule.' : 'Saved Open-When letter.');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleOpenCapsule = async (id: string) => {
    try {
      const res = await apiFetch<{ overview: SweetSanctuaryOverview }>(
        `/api/sweet/capsules/${encodeURIComponent(id)}/open`,
        { method: 'POST' }
      );
      setData(res.overview);
      setOpenCapsuleId(id);
      playSoftTone('chime');
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (loading) {
    return (
      <div className="tl-glass rounded-3xl p-8 text-center text-sm text-[var(--tl-ink-muted)]">
        Opening your private sanctuary…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs text-[var(--tl-ink-muted)]">
            {user.displayName} &amp; {partner?.displayName ?? 'Partner'}
            {milestone ? ` · ${milestone.daysTogether} days together` : ''}
          </p>
          <h1 className="font-display text-2xl font-semibold sm:text-3xl">Just Us Sanctuary</h1>
        </div>
        {milestone && (
          <div className="tl-glass rounded-2xl px-4 py-2.5 text-right">
            <p className="text-[11px] font-semibold text-[var(--tl-gold)]">{milestone.label}</p>
            <p className="font-mono text-xs text-[var(--tl-ink-soft)]">
              {milestone.daysLeft} days to go
            </p>
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div
        role="tablist"
        aria-label="Sanctuary sections"
        className="tl-glass grid w-full grid-cols-2 gap-1.5 rounded-2xl p-1.5 sm:inline-flex sm:w-auto sm:flex-wrap"
      >
        {(
          [
            { id: 'rituals', label: 'Mood & Pings', icon: Heart },
            { id: 'jar', label: 'Love Jar', icon: Gift },
            { id: 'coupons', label: 'Coupons', icon: CheckCircle2 },
            { id: 'bucket', label: 'Bucket & Wheel', icon: Compass },
            { id: 'capsules', label: 'Time Capsules', icon: Hourglass },
            { id: 'cupid', label: 'Cupid AI', icon: Sparkles },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                active
                  ? 'border-[var(--tl-rose)]/45 bg-gradient-to-r from-[#ff7aa8]/25 via-[#8b6cff]/25 to-[#ffd37a]/20 text-[var(--tl-ink)]'
                  : 'border-transparent text-[var(--tl-ink-muted)] hover:bg-white/5 hover:text-[var(--tl-ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {label}
            </button>
          );
        })}
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-[#ff7aa8]/45 bg-[#ff7aa8]/12 px-4 py-3 text-xs font-semibold text-[#ff9ec1]">
          {error}
        </div>
      )}
      {toast && (
        <div className="rounded-2xl border border-[#8cf5d2]/45 bg-[#8cf5d2]/12 px-4 py-2.5 text-xs font-semibold text-[#8cf5d2]">
          {toast}
        </div>
      )}

      {/* =================================================================== */}
      {/* 1. MOODS, RITUAL PINGS & MILESTONE COUNTDOWN                        */}
      {/* =================================================================== */}
      {tab === 'rituals' && data && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="tl-glass rounded-3xl p-6 space-y-6 lg:col-span-7">
            <div>
              <h2 className="font-display text-xl font-semibold">Right Now Between Us</h2>
              <p className="mt-0.5 text-xs text-[var(--tl-ink-muted)]">
                Live vibe check-ins synced instantly to both screens
              </p>
            </div>

            {/* Dual Mood Cards */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-[var(--tl-rose)]/35 bg-[#ff7aa8]/8 p-4 space-y-1.5">
                <p className="text-xs font-bold text-[var(--tl-rose)]">{user.displayName} (You)</p>
                <p className="font-display text-2xl font-semibold">
                  {myMood ? `${myMood.emoji} ${myMood.label}` : 'Pick a mood'}
                </p>
                {myMood?.note && (
                  <p className="text-xs text-[var(--tl-ink-soft)] italic">“{myMood.note}”</p>
                )}
              </div>
              <div className="rounded-2xl border border-[var(--tl-gold)]/35 bg-[#ffd37a]/8 p-4 space-y-1.5">
                <p className="text-xs font-bold text-[var(--tl-gold)]">
                  {partner?.displayName ?? 'Partner'}
                </p>
                <p className="font-display text-2xl font-semibold">
                  {partnerMood ? `${partnerMood.emoji} ${partnerMood.label}` : 'Checking in soon'}
                </p>
                {partnerMood?.note && (
                  <p className="text-xs text-[var(--tl-ink-soft)] italic">“{partnerMood.note}”</p>
                )}
              </div>
            </div>

            {/* Set My Mood */}
            <div className="space-y-3">
              <label htmlFor="mood-note-input" className="block text-xs font-semibold text-[var(--tl-ink-soft)]">
                Optional love note for your status
              </label>
              <input
                id="mood-note-input"
                type="text"
                value={moodNote}
                onChange={(e) => setMoodNote(e.target.value)}
                placeholder="e.g. Counting down hours until we talk…"
                className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {MOOD_OPTIONS.map((m) => {
                  const selected = myMood?.moodId === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSetMood(m.id)}
                      className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                        selected
                          ? 'border-[var(--tl-rose)] bg-[#ff7aa8]/20 text-[var(--tl-ink)]'
                          : 'border-[var(--tl-border)] bg-white/5 hover:bg-white/10'
                      }`}
                    >
                      {m.emoji} {m.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Milestone Progress Bar */}
            {milestone && (
              <div className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--tl-gold)]">Next Milestone: {milestone.label}</span>
                  <span className="font-mono text-[var(--tl-ink-muted)]">{milestone.progressPct}%</span>
                </div>
                <div className="h-2.5 overflow-hidden rounded-full bg-black/25">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#ff7aa8] via-[#c86bff] to-[#ffd37a] transition-all duration-500"
                    style={{ width: `${milestone.progressPct}%` }}
                  />
                </div>
                <p className="text-[11px] text-[var(--tl-ink-muted)]">
                  Day {milestone.daysTogether} of {milestone.targetDays} · {milestone.daysLeft} nights until we celebrate!
                </p>
              </div>
            )}
          </section>

          {/* One-Tap Love Pings */}
          <aside className="tl-glass rounded-3xl p-6 space-y-4 lg:col-span-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">One-Tap Love Pings</h2>
              <span className="font-mono text-xs text-[var(--tl-mint)]">
                {data.pingCountToday} today
              </span>
            </div>
            <p className="text-xs text-[var(--tl-ink-muted)]">
              Shower {partner?.displayName ?? 'your partner'} in hearts, chimes, and instant warmth across any distance.
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {PING_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => handleSendPing(p.id, true)}
                  className="flex min-h-[48px] items-center justify-between gap-2 rounded-2xl border border-[var(--tl-border)] bg-white/5 px-4 py-3 text-left text-xs font-bold transition-colors hover:border-[var(--tl-rose)]/55 hover:bg-[#ff7aa8]/12"
                >
                  <span>{p.label}</span>
                  <Heart className="h-3.5 w-3.5 shrink-0 text-[var(--tl-rose)]" />
                </button>
              ))}
            </div>

            <div className="border-t border-[var(--tl-border)] pt-4 space-y-2">
              <p className="text-xs font-bold text-[var(--tl-ink-soft)]">Recent warmth</p>
              {data.recentPings.length === 0 ? (
                <p className="text-xs text-[var(--tl-ink-muted)]">Tap any ping above to send the first spark today.</p>
              ) : (
                <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                  {data.recentPings.slice(0, 6).map((ping) => (
                    <div
                      key={ping.id}
                      className="rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 py-2 text-xs"
                    >
                      <span className="font-bold text-[var(--tl-gold)]">{ping.fromName}</span>{' '}
                      <span className="text-[var(--tl-ink-soft)]">{ping.message}</span>
                      <span className="ml-1.5 text-[10px] text-[var(--tl-ink-muted)]">
                        · {formatRelativeTime(ping.at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* =================================================================== */}
      {/* 2. LOVE JAR (REASONS I LOVE YOU)                                    */}
      {/* =================================================================== */}
      {tab === 'jar' && data && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="tl-glass rounded-3xl p-6 space-y-5 lg:col-span-5">
            <div className="text-center space-y-2">
              <p className="text-xs font-semibold text-[var(--tl-gold)]">
                {data.jarNotes.length} folded notes inside
              </p>
              <h2 className="font-display text-2xl font-semibold">Our Love Jar</h2>
              <p className="text-xs text-[var(--tl-ink-muted)]">
                Pull a random note whenever you miss each other or need a smile.
              </p>
              <button
                type="button"
                disabled={data.jarNotes.length === 0}
                onClick={handlePullJarNote}
                className="tl-btn-primary mt-2 inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-6 text-sm"
              >
                <Shuffle className="h-4 w-4" />
                Pull a note from the jar
              </button>
            </div>

            {pulledNote && (
              <div className="tl-flip-in rounded-2xl border border-[var(--tl-rose)]/45 bg-gradient-to-br from-[#ff7aa8]/15 via-[#8b6cff]/10 to-[#ffd37a]/10 p-5 space-y-2.5">
                <p className="text-[11px] font-bold" style={{ color: LOVE_JAR_META[pulledNote.category].tone }}>
                  {LOVE_JAR_META[pulledNote.category].label} · From {pulledNote.authorName}
                </p>
                <p className="font-display text-lg leading-relaxed italic">
                  “{pulledNote.text}”
                </p>
                <button
                  type="button"
                  onClick={() => onSendDraftToChat(`Just pulled this from our Love Jar: "${pulledNote.text}"`)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/10 px-3 text-xs font-semibold hover:bg-white/15"
                >
                  <Send className="h-3 w-3" /> Send to chat
                </button>
              </div>
            )}

            <form onSubmit={handleAddJarNote} className="space-y-3 border-t border-[var(--tl-border)] pt-5">
              <h3 className="font-display text-lg font-semibold">Drop a new note</h3>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(LOVE_JAR_META) as LoveJarCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setJarCat(cat)}
                    className={`min-h-[34px] rounded-xl border px-3 text-xs font-bold ${
                      jarCat === cat
                        ? 'border-[var(--tl-rose)] bg-[#ff7aa8]/20'
                        : 'border-[var(--tl-border)] bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    {LOVE_JAR_META[cat].label}
                  </button>
                ))}
              </div>
              <textarea
                rows={3}
                aria-label="New Love Jar note"
                value={jarText}
                onChange={(e) => setJarText(e.target.value)}
                placeholder="Write a reason you love them, a tiny memory, or a sweet promise…"
                className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 p-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
              />
              <button
                type="submit"
                disabled={!jarText.trim()}
                className="tl-btn-primary inline-flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl text-xs"
              >
                <Plus className="h-4 w-4" /> Fold &amp; add to jar
              </button>
            </form>
          </section>

          <section className="tl-glass rounded-3xl p-6 space-y-4 lg:col-span-7">
            <h2 className="font-display text-xl font-semibold">All Notes Inside</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {[...data.jarNotes]
                .sort((a, b) => Number(b.pinned) - Number(a.pinned))
                .map((note) => (
                  <article
                    key={note.id}
                    className={`rounded-2xl border p-4 space-y-2 ${
                      note.pinned
                        ? 'border-[var(--tl-gold)]/55 bg-[#ffd37a]/8'
                        : 'border-[var(--tl-border)] bg-white/5'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-bold" style={{ color: LOVE_JAR_META[note.category].tone }}>
                        {LOVE_JAR_META[note.category].label}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
                          onClick={() => handleTogglePin(note.id)}
                          className={`rounded-lg p-1.5 hover:bg-white/10 ${note.pinned ? 'text-[var(--tl-gold)]' : 'text-[var(--tl-ink-muted)]'}`}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        {note.authorId === user.id && (
                          <button
                            type="button"
                            aria-label="Delete note"
                            onClick={() => handleDeleteJarNote(note.id)}
                            className="rounded-lg p-1.5 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[var(--tl-rose)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <p className="text-sm leading-relaxed">{note.text}</p>
                    <p className="text-[11px] text-[var(--tl-ink-muted)]">
                      {note.authorName} · {formatRelativeTime(note.createdAt)}
                    </p>
                  </article>
                ))}
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* 3. LOVE COUPONS                                                     */}
      {/* =================================================================== */}
      {tab === 'coupons' && data && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.coupons.map((cpn) => {
              const isCreator = cpn.createdByUserId === user.id;
              return (
                <article
                  key={cpn.id}
                  className={`tl-glass rounded-3xl p-5 flex flex-col justify-between gap-4 border ${
                    cpn.status === 'redeemed'
                      ? 'border-[var(--tl-gold)]/55 bg-[#ffd37a]/8'
                      : cpn.status === 'fulfilled'
                        ? 'border-[#8cf5d2]/45 bg-[#8cf5d2]/8'
                        : 'border-[var(--tl-border)]'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-[var(--tl-ink-muted)]">
                      <span>From {cpn.createdByName}</span>
                      <span className="font-bold capitalize text-[var(--tl-gold)]">
                        {cpn.status}
                      </span>
                    </div>
                    <h3 className="font-display text-xl font-semibold">{cpn.title}</h3>
                    {cpn.description && (
                      <p className="text-xs leading-relaxed text-[var(--tl-ink-soft)]">{cpn.description}</p>
                    )}
                    {cpn.redeemedByName && (
                      <p className="text-[11px] text-[var(--tl-gold)]">
                        Redeemed by {cpn.redeemedByName}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {cpn.status === 'available' && !isCreator && (
                      <button
                        type="button"
                        onClick={() => handleCouponAction(cpn.id, 'redeem')}
                        className="tl-btn-primary min-h-[40px] flex-1 rounded-xl px-4 text-xs"
                      >
                        Redeem now
                      </button>
                    )}
                    {cpn.status === 'available' && isCreator && (
                      <span className="text-[11px] italic text-[var(--tl-ink-muted)]">
                        Waiting for {partner?.displayName ?? 'your partner'} to redeem
                      </span>
                    )}
                    {cpn.status === 'redeemed' && isCreator && (
                      <button
                        type="button"
                        onClick={() => handleCouponAction(cpn.id, 'fulfill')}
                        className="tl-btn-primary min-h-[40px] flex-1 rounded-xl px-4 text-xs"
                      >
                        Mark fulfilled
                      </button>
                    )}
                    {cpn.status === 'fulfilled' && isCreator && (
                      <button
                        type="button"
                        onClick={() => handleCouponAction(cpn.id, 'restore')}
                        className="min-h-[38px] rounded-xl border border-[var(--tl-border)] bg-white/5 px-3.5 text-xs font-semibold hover:bg-white/10"
                      >
                        Gift again
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <section className="tl-glass rounded-3xl p-6 space-y-4">
            <h2 className="font-display text-xl font-semibold">Gift a Love Coupon</h2>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleCreateCoupon(cpnTitle, cpnDesc);
              }}
              className="grid gap-3 md:grid-cols-12"
            >
              <input
                type="text"
                aria-label="Coupon title"
                value={cpnTitle}
                onChange={(e) => setCpnTitle(e.target.value)}
                placeholder="Coupon title (e.g. Late-night ice cream run)"
                className="min-h-[44px] rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 text-sm focus:border-[var(--tl-rose)] focus:outline-none md:col-span-4 dark:bg-white/5"
              />
              <input
                type="text"
                aria-label="Coupon description"
                value={cpnDesc}
                onChange={(e) => setCpnDesc(e.target.value)}
                placeholder="Sweet promise or terms…"
                className="min-h-[44px] rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 text-sm focus:border-[var(--tl-rose)] focus:outline-none md:col-span-6 dark:bg-white/5"
              />
              <button
                type="submit"
                disabled={!cpnTitle.trim()}
                className="tl-btn-primary min-h-[44px] rounded-xl px-5 text-xs md:col-span-2"
              >
                Gift coupon
              </button>
            </form>
            <div className="space-y-2 pt-2">
              <p className="text-xs font-semibold text-[var(--tl-ink-muted)]">Quick-gift ideas</p>
              <div className="flex flex-wrap gap-2">
                {COUPON_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.title}
                    type="button"
                    onClick={() => handleCreateCoupon(tpl.title, tpl.description)}
                    className="min-h-[36px] rounded-xl border border-[var(--tl-border)] bg-white/5 px-3 text-xs font-semibold hover:border-[var(--tl-rose)]/50 hover:bg-white/10"
                  >
                    + {tpl.title}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* 4. SHARED BUCKET LIST & DATE NIGHT WHEEL                            */}
      {/* =================================================================== */}
      {tab === 'bucket' && data && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="tl-glass rounded-3xl p-6 space-y-5 lg:col-span-7">
            <div>
              <h2 className="font-display text-2xl font-semibold">Shared Bucket List</h2>
              <p className="text-xs text-[var(--tl-ink-muted)]">
                Check off dreams together — completed adventures auto-save to your Memories timeline.
              </p>
            </div>

            <form onSubmit={handleAddBucket} className="grid gap-2.5 sm:grid-cols-12">
              <input
                type="text"
                aria-label="New bucket list dream"
                value={bktTitle}
                onChange={(e) => setBktTitle(e.target.value)}
                placeholder="Add a date, trip, or cozy dream…"
                className="min-h-[42px] rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none sm:col-span-6 dark:bg-white/5"
              />
              <select
                aria-label="Bucket list category"
                value={bktCat}
                onChange={(e) => setBktCat(e.target.value as BucketCategory)}
                className="min-h-[42px] rounded-xl border border-[var(--tl-border)] bg-[var(--tl-surface-strong)] px-3 text-xs font-bold sm:col-span-3"
              >
                <option value="date">Date</option>
                <option value="travel">Travel</option>
                <option value="cozy">Cozy</option>
                <option value="milestone">Milestone</option>
              </select>
              <button
                type="submit"
                disabled={!bktTitle.trim()}
                className="tl-btn-primary min-h-[42px] rounded-xl px-4 text-xs sm:col-span-3"
              >
                Add dream
              </button>
              <input
                type="text"
                aria-label="Optional bucket list note"
                value={bktNote}
                onChange={(e) => setBktNote(e.target.value)}
                placeholder="Optional note (e.g. pack a picnic blanket and film camera)…"
                className="min-h-[40px] rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 text-xs focus:border-[var(--tl-rose)] focus:outline-none sm:col-span-12 dark:bg-white/5"
              />
            </form>

            <div className="space-y-2.5">
              {data.bucketItems.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start justify-between gap-3 rounded-2xl border p-4 ${
                    item.completed
                      ? 'border-[#8cf5d2]/40 bg-[#8cf5d2]/8'
                      : 'border-[var(--tl-border)] bg-white/5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleToggleBucket(item.id)}
                    className="flex flex-1 items-start gap-3 text-left"
                  >
                    <CheckCircle2
                      className={`mt-0.5 h-5 w-5 shrink-0 ${
                        item.completed ? 'text-[#8cf5d2]' : 'text-[var(--tl-ink-muted)]'
                      }`}
                    />
                    <div className="min-w-0">
                      <p className={`text-sm font-bold ${item.completed ? 'line-through opacity-80' : ''}`}>
                        {item.title}
                      </p>
                      <p className="text-xs text-[var(--tl-ink-muted)]">
                        {item.category} · Added by {item.addedByName}
                        {item.completedByName ? ` · Completed by ${item.completedByName}` : ''}
                      </p>
                      {item.note && (
                        <p className="mt-1 text-xs text-[var(--tl-ink-soft)]">{item.note}</p>
                      )}
                    </div>
                  </button>
                  <button
                    type="button"
                    aria-label="Remove bucket list item"
                    onClick={() => handleDeleteBucket(item.id)}
                    className="rounded-lg p-1.5 text-[var(--tl-ink-muted)] hover:bg-white/10 hover:text-[var(--tl-rose)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </section>

          <div className="lg:col-span-5">
            <DateWheel options={wheelOptions} onSendToChat={onSendDraftToChat} />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* 5. TIME CAPSULE & OPEN-WHEN LETTERS                                 */}
      {/* =================================================================== */}
      {tab === 'capsules' && data && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="tl-glass rounded-3xl p-6 space-y-4 lg:col-span-5">
            <h2 className="font-display text-2xl font-semibold">Seal a Letter</h2>
            <p className="text-xs text-[var(--tl-ink-muted)]">
              Future-dated letters stay securely locked until their date arrives.
            </p>
            <div className="inline-flex rounded-xl border border-[var(--tl-border)] bg-black/15 p-1">
              {(
                [
                  { id: 'date', label: 'Unlock on date' },
                  { id: 'openWhen', label: 'Open when…' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setCapMode(m.id)}
                  className={`min-h-[36px] rounded-lg px-3.5 text-xs font-bold ${
                    capMode === m.id ? 'bg-[#ff7aa8]/25 text-[var(--tl-ink)]' : 'text-[var(--tl-ink-muted)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <form onSubmit={handleAddCapsule} className="space-y-3">
              <input
                type="text"
                aria-label="Letter title"
                value={capTitle}
                onChange={(e) => setCapTitle(e.target.value)}
                placeholder="Letter title…"
                className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
              />
              {capMode === 'date' ? (
                <div>
                  <label htmlFor="cap-date" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                    Unlock date
                  </label>
                  <input
                    id="cap-date"
                    type="date"
                    value={capDate}
                    onChange={(e) => setCapDate(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-[var(--tl-surface-strong)] px-3.5 text-sm"
                  />
                </div>
              ) : (
                <div>
                  <label htmlFor="cap-open-when" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                    Label
                  </label>
                  <select
                    id="cap-open-when"
                    value={capOpenWhen}
                    onChange={(e) => setCapOpenWhen(e.target.value)}
                    className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-[var(--tl-surface-strong)] px-3 text-sm"
                  >
                    {OPEN_WHEN_PRESETS.map((p) => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                </div>
              )}
              <textarea
                rows={4}
                aria-label="Letter body"
                value={capBody}
                onChange={(e) => setCapBody(e.target.value)}
                placeholder="Pour your heart out here…"
                className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 p-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
              />
              <button
                type="submit"
                disabled={!capTitle.trim() || !capBody.trim()}
                className="tl-btn-primary inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl text-xs"
              >
                <Lock className="h-4 w-4" />
                Seal letter
              </button>
            </form>
          </section>

          <section className="tl-glass rounded-3xl p-6 space-y-4 lg:col-span-7">
            <h2 className="font-display text-xl font-semibold">Our Letter Vault</h2>
            <div className="space-y-3">
              {data.capsules.map((cap) => {
                const expanded = openCapsuleId === cap.id;
                return (
                  <article
                    key={cap.id}
                    className={`rounded-2xl border p-5 space-y-2.5 ${
                      cap.unlocked
                        ? 'border-[var(--tl-gold)]/45 bg-[#ffd37a]/8'
                        : 'border-[var(--tl-border)] bg-white/5'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-bold text-[var(--tl-gold)]">
                          {cap.openWhen
                            ? cap.openWhen
                            : cap.unlocked
                              ? 'Unlocked'
                              : `Sealed until ${cap.unlockAt ? new Date(cap.unlockAt).toLocaleDateString() : 'future date'}`}
                        </p>
                        <h3 className="font-display text-lg font-semibold">{cap.title}</h3>
                        <p className="text-[11px] text-[var(--tl-ink-muted)]">
                          From {cap.authorName} · {formatRelativeTime(cap.createdAt)}
                        </p>
                      </div>
                      {cap.unlocked ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (expanded) setOpenCapsuleId(null);
                            else handleOpenCapsule(cap.id);
                          }}
                          className="tl-btn-primary inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs"
                        >
                          <MailOpen className="h-3.5 w-3.5" />
                          {expanded ? 'Hide letter' : 'Open letter'}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--tl-ink-muted)]">
                          <Lock className="h-3.5 w-3.5" /> Sealed
                        </span>
                      )}
                    </div>
                    {expanded && cap.unlocked && cap.body && (
                      <p className="tl-flip-in whitespace-pre-wrap rounded-xl border border-[var(--tl-border)] bg-black/15 p-4 font-display text-base leading-relaxed italic">
                        {cap.body}
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* =================================================================== */}
      {/* 6. CUPID AI ASSISTANT                                               */}
      {/* =================================================================== */}
      {tab === 'cupid' && (
        <CupidPanel
          partnerName={partner?.displayName}
          onInsertToChat={(txt) => onSendDraftToChat(txt)}
          onDropInJar={async (txt) => {
            const res = await apiFetch<{ overview: SweetSanctuaryOverview }>('/api/sweet/jar', {
              method: 'POST',
              body: JSON.stringify({ text: txt, category: 'sweet' }),
            });
            setData(res.overview);
          }}
        />
      )}
    </div>
  );
};
