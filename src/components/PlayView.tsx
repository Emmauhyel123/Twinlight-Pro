import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Flame,
  Heart,
  HelpCircle,
  Lock,
  Palette,
  RefreshCw,
  ScrollText,
  Send,
  Sparkles,
  Split,
  Wind,
} from 'lucide-react';
import type {
  CanvasStroke,
  HeartSyncClientView,
  LighthouseClientView,
  LighthouseDialKey,
  LoveNotesClientView,
  QuickChoiceClientView,
  QuickChoiceGameKey,
  TruthOrDareClientView,
  UserProfile,
} from '../shared/types';
import { apiFetch, formatClockTime } from '../utils/api';
import { LoveCanvas } from './LoveCanvas';
import { QuickChoicePanel } from './SweetGamesPanels';

type PlayGameTab = 'lighthouse' | 'tod' | 'heartsync' | 'lovenotes' | 'this_or_that' | 'would_you_rather' | 'canvas';

interface PlayViewProps {
  user: UserProfile;
  partner: UserProfile | null;
  wsTick: number;
  lighthouseOverride: LighthouseClientView | null;
  duoOverride: {
    truthOrDare: TruthOrDareClientView | null;
    heartSync: HeartSyncClientView | null;
    loveNotes: LoveNotesClientView | null;
  } | null;
  quickGamesOverride: {
    thisOrThat: QuickChoiceClientView | null;
    wouldYouRather: QuickChoiceClientView | null;
  } | null;
  canvasStrokes: CanvasStroke[];
  onCanvasStrokesChange: (next: CanvasStroke[]) => void;
  onSendLove: () => void;
  onHeartsBurst: () => void;
}

const DIAL_META: Array<{ key: LighthouseDialKey; label: string; desc: string }> = [
  { key: 'lamp', label: 'Lamp', desc: 'Beacon brilliance across the water' },
  { key: 'tide', label: 'Tide', desc: 'Rhythm of the evening swell' },
  { key: 'wind', label: 'Wind', desc: 'Salt breeze along the lantern gallery' },
  { key: 'fog', label: 'Fog', desc: 'Mist density on the outer reef' },
];

export const PlayView: React.FC<PlayViewProps> = ({
  user,
  partner,
  wsTick,
  lighthouseOverride,
  duoOverride,
  quickGamesOverride,
  canvasStrokes,
  onCanvasStrokesChange,
  onSendLove,
  onHeartsBurst,
}) => {
  const [gameTab, setGameTab] = useState<PlayGameTab>('lighthouse');
  const [lighthouse, setLighthouse] = useState<LighthouseClientView | null>(null);
  const [tod, setTod] = useState<TruthOrDareClientView | null>(null);
  const [heartSync, setHeartSync] = useState<HeartSyncClientView | null>(null);
  const [loveNotes, setLoveNotes] = useState<LoveNotesClientView | null>(null);
  const [thisOrThat, setThisOrThat] = useState<QuickChoiceClientView | null>(null);
  const [wouldYouRather, setWouldYouRather] = useState<QuickChoiceClientView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Local interactive states
  const [localDials, setLocalDials] = useState<Record<LighthouseDialKey, number>>({
    lamp: 50,
    tide: 50,
    wind: 50,
    fog: 50,
  });
  const [reflectionDraft, setReflectionDraft] = useState('');
  const [todCustomPrompt, setTodCustomPrompt] = useState('');
  const [todAnswerDraft, setTodAnswerDraft] = useState('');
  const [loveNoteDraft, setLoveNoteDraft] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  const loadPlayState = useCallback(async () => {
    try {
      const [data, sweet] = await Promise.all([
        apiFetch<{
          lighthouse: LighthouseClientView;
          truthOrDare: TruthOrDareClientView;
          heartSync: HeartSyncClientView;
          loveNotes: LoveNotesClientView;
        }>('/api/play/state'),
        apiFetch<{
          thisOrThat: QuickChoiceClientView;
          wouldYouRather: QuickChoiceClientView;
          canvasStrokes: CanvasStroke[];
        }>('/api/sweet/games').catch(() => null),
      ]);
      setLighthouse(data.lighthouse);
      setLocalDials(data.lighthouse.dials);
      setTod(data.truthOrDare);
      setHeartSync(data.heartSync);
      setLoveNotes(data.loveNotes);
      if (sweet) {
        setThisOrThat(sweet.thisOrThat);
        setWouldYouRather(sweet.wouldYouRather);
        onCanvasStrokesChange(sweet.canvasStrokes);
      }
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [onCanvasStrokesChange]);

  useEffect(() => {
    loadPlayState();
  }, [loadPlayState, wsTick]);

  useEffect(() => {
    if (lighthouseOverride) {
      setLighthouse((prev) => {
        if (prev && !prev.solved && lighthouseOverride.solved) {
          onHeartsBurst();
        }
        return lighthouseOverride;
      });
      setLocalDials(lighthouseOverride.dials);
    }
  }, [lighthouseOverride, onHeartsBurst]);

  useEffect(() => {
    if (duoOverride) {
      if (duoOverride.truthOrDare) setTod(duoOverride.truthOrDare);
      if (duoOverride.heartSync) setHeartSync(duoOverride.heartSync);
      if (duoOverride.loveNotes) setLoveNotes(duoOverride.loveNotes);
    }
  }, [duoOverride]);

  useEffect(() => {
    if (quickGamesOverride) {
      if (quickGamesOverride.thisOrThat) {
        setThisOrThat((prev) => {
          if (prev && !prev.revealed && quickGamesOverride.thisOrThat?.revealed && quickGamesOverride.thisOrThat.matched) {
            onHeartsBurst();
          }
          return quickGamesOverride.thisOrThat;
        });
      }
      if (quickGamesOverride.wouldYouRather) {
        setWouldYouRather((prev) => {
          if (prev && !prev.revealed && quickGamesOverride.wouldYouRather?.revealed && quickGamesOverride.wouldYouRather.matched) {
            onHeartsBurst();
          }
          return quickGamesOverride.wouldYouRather;
        });
      }
    }
  }, [quickGamesOverride, onHeartsBurst]);

  const commitDial = async (dial: LighthouseDialKey, value: number) => {
    setLocalDials((prev) => ({ ...prev, [dial]: value }));
    try {
      const res = await apiFetch<{ lighthouse: LighthouseClientView }>('/api/play/lighthouse/dial', {
        method: 'POST',
        body: JSON.stringify({ dial, value }),
      });
      if (lighthouse && !lighthouse.solved && res.lighthouse.solved) {
        onHeartsBurst();
      }
      setLighthouse(res.lighthouse);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const submitReflection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reflectionDraft.trim()) return;
    setBusyAction(true);
    try {
      const res = await apiFetch<{ lighthouse: LighthouseClientView }>('/api/play/lighthouse/reflection', {
        method: 'POST',
        body: JSON.stringify({ answer: reflectionDraft }),
      });
      setLighthouse(res.lighthouse);
      setReflectionDraft('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const startNextLighthouseRound = async () => {
    setBusyAction(true);
    try {
      const res = await apiFetch<{ lighthouse: LighthouseClientView }>('/api/play/lighthouse/next', {
        method: 'POST',
      });
      setLighthouse(res.lighthouse);
      setLocalDials(res.lighthouse.dials);
      setReflectionDraft('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleTodMode = async (mode: 'sweet' | 'flirty') => {
    await apiFetch('/api/play/tod/mode', { method: 'POST', body: JSON.stringify({ mode }) });
    await loadPlayState();
  };

  const handleTodChoice = async (choice: 'truth' | 'dare') => {
    await apiFetch('/api/play/tod/choice', { method: 'POST', body: JSON.stringify({ choice }) });
    await loadPlayState();
  };

  const handleTodPickPrompt = async (promptId?: string, customText?: string) => {
    setBusyAction(true);
    try {
      await apiFetch('/api/play/tod/prompt', {
        method: 'POST',
        body: JSON.stringify({ promptId, customText }),
      });
      setTodCustomPrompt('');
      await loadPlayState();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleTodAnswer = async (didIt = false) => {
    setBusyAction(true);
    try {
      await apiFetch('/api/play/tod/answer', {
        method: 'POST',
        body: JSON.stringify({ answerText: todAnswerDraft, didIt }),
      });
      setTodAnswerDraft('');
      onHeartsBurst();
      await loadPlayState();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleTodNext = async () => {
    await apiFetch('/api/play/tod/next', { method: 'POST' });
    await loadPlayState();
  };

  const handleHeartSyncPick = async (optionIndex: number) => {
    setBusyAction(true);
    try {
      await apiFetch('/api/play/heartsync/pick', {
        method: 'POST',
        body: JSON.stringify({ optionIndex }),
      });
      await loadPlayState();
    } finally {
      setBusyAction(false);
    }
  };

  const handleHeartSyncNext = async (restart = false) => {
    await apiFetch('/api/play/heartsync/next', {
      method: 'POST',
      body: JSON.stringify({ restart }),
    });
    await loadPlayState();
  };

  const handleLoveNoteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loveNoteDraft.trim()) return;
    setBusyAction(true);
    try {
      await apiFetch('/api/play/lovenotes/submit', {
        method: 'POST',
        body: JSON.stringify({ note: loveNoteDraft }),
      });
      setLoveNoteDraft('');
      await loadPlayState();
    } finally {
      setBusyAction(false);
    }
  };

  const handleLoveNoteNext = async (restart = false) => {
    await apiFetch('/api/play/lovenotes/next', {
      method: 'POST',
      body: JSON.stringify({ restart }),
    });
    await loadPlayState();
  };

  const handleQuickChoicePick = async (gameKey: QuickChoiceGameKey, choice: 'a' | 'b') => {
    setBusyAction(true);
    try {
      const res = await apiFetch<{
        thisOrThat: QuickChoiceClientView;
        wouldYouRather: QuickChoiceClientView;
      }>(`/api/sweet/games/${gameKey}/pick`, {
        method: 'POST',
        body: JSON.stringify({ choice }),
      });
      if (gameKey === 'this_or_that' && !thisOrThat?.revealed && res.thisOrThat.revealed && res.thisOrThat.matched) {
        onHeartsBurst();
      }
      if (gameKey === 'would_you_rather' && !wouldYouRather?.revealed && res.wouldYouRather.revealed && res.wouldYouRather.matched) {
        onHeartsBurst();
      }
      setThisOrThat(res.thisOrThat);
      setWouldYouRather(res.wouldYouRather);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const handleQuickChoiceNext = async (gameKey: QuickChoiceGameKey) => {
    setBusyAction(true);
    try {
      const res = await apiFetch<{
        thisOrThat: QuickChoiceClientView;
        wouldYouRather: QuickChoiceClientView;
      }>(`/api/sweet/games/${gameKey}/next`, { method: 'POST' });
      setThisOrThat(res.thisOrThat);
      setWouldYouRather(res.wouldYouRather);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  if (loading) {
    return (
      <div className="tl-glass rounded-3xl p-8 text-center text-sm text-[var(--tl-ink-muted)]">
        Lighting your evening sanctuary…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Send Love CTA + Segmented Game Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold sm:text-3xl">Play Together</h1>
          <p className="mt-1 text-xs text-[var(--tl-ink-muted)]">
            {user.displayName} &amp; {partner?.displayName ?? 'Partner'} · Real-time secret-safe sync
          </p>
        </div>
        <button
          type="button"
          onClick={onSendLove}
          className="tl-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 py-2.5 text-xs sm:text-sm whitespace-nowrap shrink-0"
        >
          <Heart className="h-4 w-4 fill-current" />
          Send love
        </button>
      </div>

      {/* Interactive Game Tabs */}
      <div
        role="tablist"
        aria-label="Couple games"
        className="tl-glass inline-flex w-full flex-wrap gap-1.5 rounded-2xl p-1.5 sm:w-auto"
      >
        {(
          [
            { id: 'lighthouse', label: 'The Lighthouse', icon: Compass },
            { id: 'tod', label: 'Truth or Dare', icon: Flame },
            { id: 'heartsync', label: 'Heart Sync', icon: Sparkles },
            { id: 'lovenotes', label: 'Love Notes', icon: ScrollText },
            { id: 'this_or_that', label: 'This or That', icon: Split },
            { id: 'would_you_rather', label: 'Would You Rather', icon: HelpCircle },
            { id: 'canvas', label: 'Draw Together', icon: Palette },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = gameTab === id;
          return (
            <button
              key={id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setGameTab(id)}
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-bold transition-colors whitespace-nowrap sm:flex-initial ${
                active
                  ? 'border-[var(--tl-rose)]/45 bg-gradient-to-r from-[#ff7aa8]/25 via-[#8b6cff]/25 to-[#ffd37a]/20 text-[var(--tl-ink)]'
                  : 'border-transparent text-[var(--tl-ink-muted)] hover:bg-white/5 hover:text-[var(--tl-ink)]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {label}
            </button>
          );
        })}
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-[#ff7aa8]/40 bg-[#ff7aa8]/10 px-4 py-3 text-xs font-semibold text-[#ff9ec1]">
          {error}
        </div>
      )}

      {/* ===================================================================== */}
      {/* 1. THE LIGHTHOUSE ASYMMETRIC CO-OP PUZZLE                             */}
      {/* ===================================================================== */}
      {gameTab === 'lighthouse' && lighthouse && (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="tl-glass rounded-3xl p-6 sm:p-7 lg:col-span-8">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
                  <span>Round {lighthouse.roundNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Your role:{' '}
                    <strong className="text-[var(--tl-gold)]">
                      {lighthouse.role === 'dials' ? 'Dial Keeper (Player One)' : 'Clue Reader (Player Two)'}
                    </strong>
                  </span>
                </div>
                <h2 className="font-display mt-1 text-xl font-semibold sm:text-2xl">
                  {lighthouse.solved ? 'Beacon Aligned in Mint Light' : 'Align the Four Beacon Dials'}
                </h2>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={startNextLighthouseRound}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3.5 py-2 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Next round &amp; swap roles
              </button>
            </div>

            {/* Central 4x5 Proximity Grid */}
            <div
              data-testid="lighthouse-grid"
              data-solved={lighthouse.solved ? 'true' : 'false'}
              className={`rounded-2xl border p-5 transition-all ${
                lighthouse.solved
                  ? 'tl-mint-breathe border-[#8cf5d2] bg-[#8cf5d2]/10'
                  : 'border-[var(--tl-border)] bg-black/15 dark:bg-black/25'
              }`}
            >
              <div className="mb-3 flex items-center justify-between text-xs text-[var(--tl-ink-muted)]">
                <span>Signal Proximity Matrix</span>
                <span className={lighthouse.solved ? 'font-bold text-[#8cf5d2]' : ''}>
                  {lighthouse.solved ? 'All 4 dials within 5% · Solved!' : 'Light all 5 cells per row'}
                </span>
              </div>

              <div className="space-y-3">
                {DIAL_META.map(({ key, label }) => {
                  const lit = lighthouse.cellsLit[key];
                  return (
                    <div key={key} className="grid grid-cols-12 items-center gap-3">
                      <span className="col-span-3 text-xs font-bold text-[var(--tl-ink-soft)] sm:col-span-2">
                        {label}
                      </span>
                      <div className="col-span-7 grid grid-cols-5 gap-2 sm:col-span-8">
                        {[1, 2, 3, 4, 5].map((cell) => {
                          const active = cell <= lit;
                          return (
                            <div
                              key={cell}
                              className={`h-7 rounded-lg transition-all duration-300 ${
                                active
                                  ? lighthouse.solved
                                    ? 'bg-[#8cf5d2] shadow-[0_0_16px_rgba(140,245,210,0.65)]'
                                    : cell === 5
                                      ? 'bg-gradient-to-r from-[#8cf5d2] to-[#ffd37a] shadow-[0_0_12px_rgba(140,245,210,0.4)]'
                                      : 'bg-gradient-to-r from-[#ff7aa8] to-[#ffd37a] shadow-[0_0_12px_rgba(255,122,168,0.35)]'
                                  : 'bg-white/8 dark:bg-white/6'
                              }`}
                            />
                          );
                        })}
                      </div>
                      <span className="font-mono col-span-2 text-right text-xs text-[var(--tl-ink-muted)]">
                        {localDials[key]}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Asymmetric Role Controls */}
            {lighthouse.role === 'dials' ? (
              <div className="mt-6 space-y-4">
                <p className="text-xs leading-relaxed text-[var(--tl-ink-muted)]">
                  Ask {lighthouse.partnerName} for their written clues (they cannot see exact targets,
                  and you cannot see their clues). Tune every dial until all 5 cells glow.
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  {DIAL_META.map(({ key, label, desc }) => (
                    <div
                      key={key}
                      className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-4"
                    >
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor={`dial-${key}`}
                          className="text-sm font-bold text-[var(--tl-ink)]"
                        >
                          {label}
                        </label>
                        <span className="font-mono text-sm font-semibold text-[var(--tl-gold)]">
                          {localDials[key]}%
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-[var(--tl-ink-muted)]">{desc}</p>
                      <input
                        id={`dial-${key}`}
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        disabled={lighthouse.solved}
                        value={localDials[key]}
                        onChange={(e) => setLocalDials((prev) => ({ ...prev, [key]: Number(e.target.value) }))}
                        onMouseUp={(e) => commitDial(key, Number((e.target as HTMLInputElement).value))}
                        onTouchEnd={(e) => commitDial(key, Number((e.target as HTMLInputElement).value))}
                        onKeyUp={(e) => commitDial(key, Number((e.target as HTMLInputElement).value))}
                        className="mt-3 h-2 w-full cursor-pointer accent-[#ff7aa8]"
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--tl-gold)]">
                  <Wind className="h-4 w-4" />
                  Your Keeper’s Clues — guide {lighthouse.partnerName} by voice or chat
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {DIAL_META.map(({ key, label }) => (
                    <div
                      key={key}
                      className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-4"
                    >
                      <span className="text-xs font-bold text-[var(--tl-rose)]">{label}</span>
                      <p className="mt-1.5 text-sm leading-relaxed text-[var(--tl-ink)]">
                        {lighthouse.clues?.[key]}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Post-Puzzle Cross-Disciplinary Reflection */}
            {lighthouse.solved && lighthouse.reflectionQuestion && (
              <div className="tl-flip-in mt-7 rounded-2xl border border-[#8cf5d2]/40 bg-[#8cf5d2]/8 p-5">
                <p className="text-xs font-semibold text-[#8cf5d2]">
                  Solved · Shared Reflection Question
                </p>
                <h3 className="font-display mt-1.5 text-lg font-semibold leading-snug">
                  {lighthouse.reflectionQuestion}
                </h3>

                {!lighthouse.myReflectionAnswer ? (
                  <form onSubmit={submitReflection} className="mt-4 space-y-3">
                    <label htmlFor="tl-reflection-input" className="sr-only">
                      Your private reflection answer
                    </label>
                    <textarea
                      id="tl-reflection-input"
                      rows={3}
                      value={reflectionDraft}
                      onChange={(e) => setReflectionDraft(e.target.value)}
                      placeholder="Write your honest answer — it stays secret until you both lock in…"
                      className="w-full rounded-xl border border-[var(--tl-border)] bg-black/20 p-3.5 text-sm focus:border-[#8cf5d2] focus:outline-none dark:bg-white/5"
                    />
                    <button
                      type="submit"
                      disabled={busyAction || !reflectionDraft.trim()}
                      className="tl-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 py-2.5 text-xs"
                    >
                      <Send className="h-3.5 w-3.5" />
                      Lock in my answer
                    </button>
                  </form>
                ) : (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[var(--tl-border)] bg-white/5 p-4">
                      <span className="text-xs font-bold text-[var(--tl-rose)]">{user.displayName}</span>
                      <p className="mt-1.5 text-sm leading-relaxed">{lighthouse.myReflectionAnswer}</p>
                    </div>
                    <div className="rounded-xl border border-[var(--tl-border)] bg-white/5 p-4">
                      <span className="text-xs font-bold text-[var(--tl-gold)]">{lighthouse.partnerName}</span>
                      {lighthouse.partnerReflectionAnswer ? (
                        <p className="mt-1.5 text-sm leading-relaxed">
                          {lighthouse.partnerReflectionAnswer}
                        </p>
                      ) : (
                        <p className="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--tl-ink-muted)]">
                          <Lock className="h-3.5 w-3.5" />
                          {lighthouse.partnerHasAnswered
                            ? 'Locked in — revealing…'
                            : `Waiting for ${lighthouse.partnerName} to answer…`}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {lighthouse.reflectionSavedMemoryId && (
                  <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-[#8cf5d2]">
                    <CheckCircle2 className="h-4 w-4" />
                    Saved together to your Memories timeline
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Progression Log Sidebar */}
          <aside className="tl-glass flex flex-col rounded-3xl p-6 lg:col-span-4">
            <h3 className="font-display text-lg font-semibold">Progression Log</h3>
            <p className="mt-1 text-xs text-[var(--tl-ink-muted)]">
              Every dial adjustment synced live between both screens.
            </p>
            <div className="mt-4 flex-1 space-y-2.5 overflow-y-auto pr-1 max-h-[420px]">
              {lighthouse.progressionLog.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--tl-border)] p-4 text-xs text-[var(--tl-ink-muted)]">
                  No moves recorded yet this round. Turn any dial to begin!
                </p>
              ) : (
                [...lighthouse.progressionLog].reverse().map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-bold capitalize text-[var(--tl-ink)]">{entry.dial}</span>
                      <span className="mx-1.5 text-[var(--tl-ink-muted)]">·</span>
                      <span className="font-mono text-[var(--tl-gold)]">{entry.value}%</span>
                      <p className="truncate text-[11px] text-[var(--tl-ink-muted)]">
                        {entry.actorName} · {entry.cellsLit}/5 lit
                      </p>
                    </div>
                    <span className="font-mono shrink-0 text-[11px] text-[var(--tl-ink-muted)]">
                      {formatClockTime(entry.at)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </aside>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. TRUTH OR DARE                                                      */}
      {/* ===================================================================== */}
      {gameTab === 'tod' && tod && (
        <section className="tl-glass rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
                <span>Round {tod.roundNumber}</span>
                <span aria-hidden="true">·</span>
                <span>
                  Answering: <strong className="text-[var(--tl-rose)]">{tod.answererName}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>Asking: {tod.askerName}</span>
              </div>
              <h2 className="font-display mt-1 text-2xl font-semibold">Truth or Dare</h2>
            </div>

            {/* Sweet / Flirty mode switcher before prompt selected */}
            <div className="inline-flex rounded-xl border border-[var(--tl-border)] bg-black/15 p-1">
              {(['sweet', 'flirty'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={Boolean(tod.selectedPromptText)}
                  onClick={() => handleTodMode(m)}
                  className={`min-h-[38px] rounded-lg px-4 py-1.5 text-xs font-bold capitalize transition-colors ${
                    tod.mode === m
                      ? m === 'flirty'
                        ? 'bg-[#ff7aa8]/30 text-[#ffd5e5]'
                        : 'bg-[#ffd37a]/25 text-[#ffe6b0]'
                      : 'text-[var(--tl-ink-muted)] hover:text-[var(--tl-ink)]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-6">
            {/* Step 1: Answerer chooses Truth or Dare */}
            {!tod.choice && (
              tod.myRole === 'answerer' ? (
                <div className="space-y-4">
                  <p className="text-sm text-[var(--tl-ink-soft)]">
                    It is your turn in <strong>{tod.mode}</strong> mode. What will it be?
                  </p>
                  <div className="grid max-w-md grid-cols-2 gap-4">
                    <button
                      type="button"
                      onClick={() => handleTodChoice('truth')}
                      className="tl-btn-primary min-h-[56px] rounded-2xl px-6 py-3 text-base"
                    >
                      Truth
                    </button>
                    <button
                      type="button"
                      onClick={() => handleTodChoice('dare')}
                      className="min-h-[56px] rounded-2xl border border-[var(--tl-gold)]/50 bg-[#ffd37a]/15 px-6 py-3 text-base font-bold text-[var(--tl-gold)] transition-colors hover:bg-[#ffd37a]/25"
                    >
                      Dare
                    </button>
                  </div>
                </div>
              ) : (
                <p className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-5 text-sm text-[var(--tl-ink-soft)]">
                  Waiting for {tod.answererName} to pick Truth or Dare…
                </p>
              )
            )}

            {/* Step 2: Asker picks from 10 unused prompts or writes custom */}
            {tod.choice && !tod.selectedPromptText && (
              tod.myRole === 'asker' ? (
                <div className="space-y-4">
                  <p className="text-sm text-[var(--tl-ink-soft)]">
                    {tod.answererName} chose <strong className="capitalize text-[var(--tl-rose)]">{tod.choice}</strong>! Pick one of these 10 unused prompts (only you can see this list) or write your own:
                  </p>
                  <div className="grid gap-2.5 md:grid-cols-2">
                    {tod.promptChoices?.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleTodPickPrompt(p.id)}
                        className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-4 text-left text-sm leading-relaxed transition-colors hover:border-[var(--tl-rose)]/60 hover:bg-white/10"
                      >
                        {p.text}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-col gap-2 pt-2 sm:flex-row">
                    <label htmlFor="tod-custom" className="sr-only">
                      Write your own prompt
                    </label>
                    <input
                      id="tod-custom"
                      type="text"
                      value={todCustomPrompt}
                      onChange={(e) => setTodCustomPrompt(e.target.value)}
                      placeholder="Or write your own custom truth or dare…"
                      className="flex-1 rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 py-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                    />
                    <button
                      type="button"
                      disabled={busyAction || !todCustomPrompt.trim()}
                      onClick={() => handleTodPickPrompt(undefined, todCustomPrompt)}
                      className="tl-btn-primary min-h-[46px] rounded-xl px-5 py-2.5 text-xs whitespace-nowrap"
                    >
                      Send custom
                    </button>
                  </div>
                </div>
              ) : (
                <p className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-5 text-sm text-[var(--tl-ink-soft)]">
                  You picked <strong className="capitalize">{tod.choice}</strong>. {tod.askerName} is picking your prompt from their secret deck…
                </p>
              )
            )}

            {/* Step 3: Prompt selected -> answerer responds */}
            {tod.selectedPromptText && !tod.revealed && (
              <div className="tl-flip-in space-y-5 rounded-2xl border border-[var(--tl-rose)]/35 bg-[#ff7aa8]/8 p-6">
                <span className="text-xs font-bold uppercase tracking-wide text-[var(--tl-gold)]">
                  {tod.mode} {tod.choice}
                </span>
                <p className="font-display text-xl font-semibold leading-snug">
                  {tod.selectedPromptText}
                </p>

                {tod.myRole === 'answerer' ? (
                  <div className="space-y-3">
                    <label htmlFor="tod-answer" className="sr-only">
                      Your answer or optional note
                    </label>
                    <textarea
                      id="tod-answer"
                      rows={3}
                      value={todAnswerDraft}
                      onChange={(e) => setTodAnswerDraft(e.target.value)}
                      placeholder={
                        tod.choice === 'dare'
                          ? 'Optional note about how you completed the dare…'
                          : 'Type your honest answer here…'
                      }
                      className="w-full rounded-xl border border-[var(--tl-border)] bg-black/20 p-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                    />
                    <div className="flex flex-wrap gap-3">
                      {tod.choice === 'dare' ? (
                        <button
                          type="button"
                          disabled={busyAction}
                          onClick={() => handleTodAnswer(true)}
                          className="tl-btn-primary min-h-[44px] rounded-xl px-6 py-2.5 text-sm"
                        >
                          I did it!
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyAction || !todAnswerDraft.trim()}
                          onClick={() => handleTodAnswer(false)}
                          className="tl-btn-primary min-h-[44px] rounded-xl px-6 py-2.5 text-sm"
                        >
                          Reveal my truth
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--tl-ink-muted)]">
                    Waiting for {tod.answererName} to answer…
                  </p>
                )}
              </div>
            )}

            {/* Step 4: Revealed + saved to Memories */}
            {tod.revealed && (
              <div className="tl-flip-in space-y-4 rounded-2xl border border-[#8cf5d2]/45 bg-[#8cf5d2]/8 p-6">
                <p className="text-xs font-semibold text-[#8cf5d2]">
                  Revealed &amp; saved to Memories
                </p>
                <p className="font-display text-lg font-semibold">{tod.selectedPromptText}</p>
                <div className="rounded-xl border border-[var(--tl-border)] bg-white/5 p-4">
                  <span className="text-xs font-bold text-[var(--tl-rose)]">{tod.answererName}</span>
                  <p className="mt-1 text-sm leading-relaxed">{tod.answerText}</p>
                </div>
                <button
                  type="button"
                  onClick={handleTodNext}
                  className="tl-btn-primary min-h-[44px] rounded-xl px-6 py-2.5 text-sm"
                >
                  Next round (swap turns)
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* ===================================================================== */}
      {/* 3. HEART SYNC (5 ROUNDS)                                              */}
      {/* ===================================================================== */}
      {gameTab === 'heartsync' && heartSync && (
        <section className="tl-glass rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
                <span>
                  Round {heartSync.currentRound + 1} of {heartSync.totalRounds}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-[var(--tl-gold)]">
                  Synced: {heartSync.score}/{heartSync.totalRounds}
                </span>
              </div>
              <h2 className="font-display mt-1 text-2xl font-semibold">Heart Sync</h2>
            </div>
            <button
              type="button"
              onClick={() => handleHeartSyncNext(true)}
              className="min-h-[40px] rounded-xl border border-[var(--tl-border)] bg-white/5 px-4 py-2 text-xs font-semibold hover:bg-white/10"
            >
              Fresh 5 rounds
            </button>
          </div>

          {(() => {
            const round = heartSync.rounds[heartSync.currentRound];
            if (!round) return null;
            return (
              <div className="mt-6 space-y-5">
                <h3 className="font-display text-xl font-semibold leading-snug">{round.question}</h3>
                <div className="grid gap-3 sm:grid-cols-2">
                  {round.options.map((opt, idx) => {
                    const isMine = round.myPick === idx;
                    const isPartner = round.revealed && round.partnerPick === idx;
                    const bothMatchedHere = round.revealed && round.matched && isMine;
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={busyAction || round.revealed}
                        onClick={() => handleHeartSyncPick(idx)}
                        className={`min-h-[56px] rounded-2xl border p-4 text-left text-sm font-semibold transition-all ${
                          bothMatchedHere
                            ? 'tl-mint-breathe border-[#8cf5d2] bg-[#8cf5d2]/15 text-[var(--tl-ink)]'
                            : isMine
                              ? 'border-[var(--tl-rose)] bg-[#ff7aa8]/18 text-[var(--tl-ink)]'
                              : isPartner
                                ? 'border-[var(--tl-gold)] bg-[#ffd37a]/15 text-[var(--tl-ink)]'
                                : 'border-[var(--tl-border)] bg-white/5 hover:border-[var(--tl-rose)]/50 hover:bg-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span>{opt}</span>
                          <span className="text-[11px] text-[var(--tl-ink-muted)]">
                            {bothMatchedHere
                              ? 'Matched!'
                              : isMine
                                ? 'You'
                                : isPartner
                                  ? partner?.displayName ?? 'Partner'
                                  : ''}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {!round.revealed && (
                  <p className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
                    <Lock className="h-3.5 w-3.5" />
                    {round.myPick !== null
                      ? round.partnerPicked
                        ? 'Revealing both choices…'
                        : `Your pick is sealed! Waiting for ${partner?.displayName ?? 'your partner'}…`
                      : round.partnerPicked
                        ? `${partner?.displayName ?? 'Your partner'} already locked in — pick yours to reveal!`
                        : 'Both picks stay hidden until you both answer.'}
                  </p>
                )}

                {round.revealed && (
                  <div className="tl-flip-in flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--tl-border)] bg-white/5 p-5">
                    <div>
                      <p className={`text-sm font-bold ${round.matched ? 'text-[#8cf5d2]' : 'text-[var(--tl-gold)]'}`}>
                        {round.matched ? 'Perfect match! +1 Heart Sync' : 'Different sparks this round!'}
                      </p>
                      {heartSync.finished && heartSync.resultMessage && (
                        <p className="mt-1 text-sm text-[var(--tl-ink-soft)]">
                          Final Score {heartSync.score}/{heartSync.totalRounds}: {heartSync.resultMessage}
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleHeartSyncNext(heartSync.finished)}
                      className="tl-btn-primary min-h-[44px] rounded-xl px-5 py-2.5 text-xs"
                    >
                      {heartSync.finished ? 'Play Heart Sync again' : 'Next round'}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {/* ===================================================================== */}
      {/* 4. LOVE NOTES (3 ROUNDS)                                              */}
      {/* ===================================================================== */}
      {gameTab === 'lovenotes' && loveNotes && (
        <section className="tl-glass rounded-3xl p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
                <span>
                  Note {loveNotes.currentRound + 1} of {loveNotes.totalRounds}
                </span>
                <span aria-hidden="true">·</span>
                <span>Both flip open together &amp; save to Memories</span>
              </div>
              <h2 className="font-display mt-1 text-2xl font-semibold">Love Notes</h2>
            </div>
            <button
              type="button"
              onClick={() => handleLoveNoteNext(true)}
              className="min-h-[40px] rounded-xl border border-[var(--tl-border)] bg-white/5 px-4 py-2 text-xs font-semibold hover:bg-white/10"
            >
              New set of 3
            </button>
          </div>

          {(() => {
            const round = loveNotes.rounds[loveNotes.currentRound];
            if (!round) return null;
            return (
              <div className="mt-6 space-y-5">
                <p className="font-display text-2xl italic text-[var(--tl-gold)]">{round.stem}</p>

                {!round.myNote ? (
                  <form onSubmit={handleLoveNoteSubmit} className="space-y-3">
                    <label htmlFor="tl-love-note" className="sr-only">
                      Finish the sentence
                    </label>
                    <textarea
                      id="tl-love-note"
                      rows={3}
                      value={loveNoteDraft}
                      onChange={(e) => setLoveNoteDraft(e.target.value)}
                      placeholder="Finish this sentence from the heart…"
                      className="w-full rounded-2xl border border-[var(--tl-border)] bg-black/20 p-4 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                    />
                    <button
                      type="submit"
                      disabled={busyAction || !loveNoteDraft.trim()}
                      className="tl-btn-primary min-h-[46px] rounded-xl px-6 py-2.5 text-sm"
                    >
                      Seal my Love Note
                    </button>
                  </form>
                ) : (
                  <div className="grid gap-4 md:grid-cols-2">
                    <div className="tl-flip-in rounded-2xl border border-[var(--tl-rose)]/40 bg-[#ff7aa8]/10 p-5">
                      <span className="text-xs font-bold text-[var(--tl-rose)]">{user.displayName}</span>
                      <p className="mt-2 text-sm leading-relaxed">{round.myNote}</p>
                    </div>
                    <div className="tl-flip-in rounded-2xl border border-[var(--tl-gold)]/40 bg-[#ffd37a]/10 p-5">
                      <span className="text-xs font-bold text-[var(--tl-gold)]">
                        {partner?.displayName ?? 'Partner'}
                      </span>
                      {round.revealed && round.partnerNote ? (
                        <p className="mt-2 text-sm leading-relaxed">{round.partnerNote}</p>
                      ) : (
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-[var(--tl-ink-muted)]">
                          <Lock className="h-3.5 w-3.5" />
                          {round.partnerWrote
                            ? 'Flipping open…'
                            : `Sealed until ${partner?.displayName ?? 'your partner'} finishes their note.`}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {round.revealed && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-[#8cf5d2]">
                      <CheckCircle2 className="h-4 w-4" />
                      Both notes saved to your Memories timeline
                    </span>
                    <button
                      type="button"
                      onClick={() => handleLoveNoteNext(loveNotes.finished)}
                      className="tl-btn-primary min-h-[44px] rounded-xl px-5 py-2.5 text-xs"
                    >
                      {loveNotes.finished ? 'Start 3 fresh notes' : 'Next Love Note'}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {/* ===================================================================== */}
      {/* 5. THIS OR THAT                                                       */}
      {/* ===================================================================== */}
      {gameTab === 'this_or_that' && (
        <QuickChoicePanel
          gameKey="this_or_that"
          title="This or That"
          subtitle="Rapid-fire cozy preferences"
          view={thisOrThat}
          partnerName={partner?.displayName ?? 'Partner'}
          busy={busyAction}
          onPick={handleQuickChoicePick}
          onNext={handleQuickChoiceNext}
        />
      )}

      {/* ===================================================================== */}
      {/* 6. WOULD YOU RATHER                                                   */}
      {/* ===================================================================== */}
      {gameTab === 'would_you_rather' && (
        <QuickChoicePanel
          gameKey="would_you_rather"
          title="Would You Rather"
          subtitle="Sweet & dreamy dilemmas"
          view={wouldYouRather}
          partnerName={partner?.displayName ?? 'Partner'}
          busy={busyAction}
          onPick={handleQuickChoicePick}
          onNext={handleQuickChoiceNext}
        />
      )}

      {/* ===================================================================== */}
      {/* 7. DRAW TOGETHER (LIVE LOVE CANVAS)                                   */}
      {/* ===================================================================== */}
      {gameTab === 'canvas' && (
        <LoveCanvas
          userId={user.id}
          strokes={canvasStrokes}
          onStrokesChange={onCanvasStrokesChange}
          onSavedToMemory={onHeartsBurst}
        />
      )}
    </div>
  );
};
