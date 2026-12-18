import React, { useCallback, useEffect, useState } from 'react';
import { Crown, Eye, Heart, Play, RotateCcw, Trophy, Users } from 'lucide-react';
import type {
  ArenaGameType,
  ArenaMatchClientView,
  LeaderboardEntry,
} from '../shared/types';
import { apiFetch } from '../utils/api';
import { Avatar } from './Avatar';

interface ArenaViewProps {
  wsTick: number;
  arenaOverride: ArenaMatchClientView | null;
  onOpenProfile: (userId: string) => void;
  onSendLove: () => void;
  onHeartsBurst: () => void;
}

const ARENA_GAMES: Array<{ id: ArenaGameType; name: string; desc: string }> = [
  { id: 'sync_showdown', name: 'Sync Showdown', desc: '6 rounds · Match your partner’s secret answer for points.' },
  { id: 'know_me', name: 'Know Me Showdown', desc: '6 rounds · Alternate picking your own answer while your partner guesses.' },
  { id: 'love_trivia', name: 'Love Trivia', desc: '6 rounds · Romance & relationship trivia, 1 point per right answer.' },
  { id: 'rapid_story', name: 'Rapid Story', desc: '6 rounds · Pick the sweetest punchline & sync your couple vibe.' },
];

export const ArenaView: React.FC<ArenaViewProps> = ({
  wsTick,
  arenaOverride,
  onOpenProfile,
  onSendLove,
  onHeartsBurst,
}) => {
  const [matches, setMatches] = useState<ArenaMatchClientView[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [activeMatch, setActiveMatch] = useState<ArenaMatchClientView | null>(null);
  const [hostGameType, setHostGameType] = useState<ArenaGameType>('sync_showdown');
  const [isPublic, setIsPublic] = useState(true);
  const [joinCode, setJoinCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiFetch<{ matches: ArenaMatchClientView[]; leaderboard: LeaderboardEntry[] }>(
        '/api/arena/overview'
      );
      setMatches(data.matches);
      setLeaderboard(data.leaderboard);
      if (activeMatch) {
        const updated = data.matches.find((m) => m.id === activeMatch.id);
        if (updated) setActiveMatch(updated);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }, [activeMatch?.id]);

  useEffect(() => {
    loadOverview();
  }, [wsTick]);

  useEffect(() => {
    if (arenaOverride) {
      setActiveMatch((prev) => {
        if (prev && prev.status !== 'finished' && arenaOverride.status === 'finished') {
          onHeartsBurst();
        }
        return prev?.id === arenaOverride.id ? arenaOverride : prev;
      });
      setMatches((prev) =>
        prev.some((m) => m.id === arenaOverride.id)
          ? prev.map((m) => (m.id === arenaOverride.id ? arenaOverride : m))
          : [arenaOverride, ...prev]
      );
    }
  }, [arenaOverride, onHeartsBurst]);

  // Tick timer while in an active unrevealed round so 45-second timeout button unlocks smoothly
  useEffect(() => {
    if (!activeMatch || activeMatch.status !== 'playing' || activeMatch.round?.revealed) return;
    const timer = setInterval(() => {
      setActiveMatch((prev) => {
        if (!prev || prev.status !== 'playing' || prev.round?.revealed) return prev;
        const nextSec = prev.secondsElapsedInRound + 1;
        return {
          ...prev,
          secondsElapsedInRound: nextSec,
          canForceContinue: nextSec >= 45,
        };
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [activeMatch?.id, activeMatch?.status, activeMatch?.round?.revealed]);

  const handleHost = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ match: ArenaMatchClientView }>('/api/arena/create', {
        method: 'POST',
        body: JSON.stringify({ gameType: hostGameType, isPublic, includeRivalTeam: true }),
      });
      setActiveMatch(res.match);
      await loadOverview();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (opts: { code?: string; matchId?: string; spectate?: boolean }) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ match: ArenaMatchClientView }>('/api/arena/join', {
        method: 'POST',
        body: JSON.stringify(opts),
      });
      setActiveMatch(res.match);
      setJoinCode('');
      await loadOverview();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleStart = async () => {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ match: ArenaMatchClientView }>(
        `/api/arena/${activeMatch.id}/start`,
        { method: 'POST' }
      );
      setActiveMatch(res.match);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handlePick = async (optionIndex: number) => {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ match: ArenaMatchClientView }>(
        `/api/arena/${activeMatch.id}/pick`,
        { method: 'POST', body: JSON.stringify({ optionIndex }) }
      );
      if (res.match.status === 'finished') onHeartsBurst();
      setActiveMatch(res.match);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleContinue = async (forceDemoReveal = false) => {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ match: ArenaMatchClientView }>(
        `/api/arena/${activeMatch.id}/continue`,
        { method: 'POST', body: JSON.stringify({ forceDemoReveal }) }
      );
      if (res.match.status === 'finished') onHeartsBurst();
      setActiveMatch(res.match);
      if (res.match.status === 'finished') await loadOverview();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleRematch = async () => {
    if (!activeMatch) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ match: ArenaMatchClientView }>(
        `/api/arena/${activeMatch.id}/rematch`,
        { method: 'POST' }
      );
      setActiveMatch(res.match);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const gameLabel = (g: ArenaGameType) => ARENA_GAMES.find((x) => x.id === g)?.name ?? g;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold sm:text-3xl">Couples Arena</h1>
          <p className="mt-1 text-xs text-[var(--tl-ink-muted)]">
            Two lovers per team · 2–4 teams · Secret answers revealed together
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          {activeMatch && (
            <button
              type="button"
              onClick={() => setActiveMatch(null)}
              className="min-h-[42px] rounded-xl border border-[var(--tl-border)] bg-white/5 px-4 py-2 text-xs font-semibold hover:bg-white/10"
            >
              Back to lobbies
            </button>
          )}
          <button
            type="button"
            onClick={onSendLove}
            className="tl-btn-primary inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 py-2 text-xs whitespace-nowrap"
          >
            <Heart className="h-4 w-4 fill-current" />
            Send love
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-2xl border border-[#ff7aa8]/40 bg-[#ff7aa8]/10 px-4 py-3 text-xs font-semibold text-[#ff9ec1]">
          {error}
        </div>
      )}

      {/* ACTIVE MATCH SCREEN */}
      {activeMatch ? (
        <div className="grid gap-6 lg:grid-cols-12">
          <section className="tl-glass rounded-3xl p-6 sm:p-7 lg:col-span-8">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
                  <span>{gameLabel(activeMatch.gameType)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[var(--tl-gold)]">Code {activeMatch.code}</span>
                  {activeMatch.spectatorCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{activeMatch.spectatorCount} spectating</span>
                    </>
                  )}
                </div>
                <h2 className="font-display mt-1 text-2xl font-semibold">
                  {activeMatch.status === 'lobby'
                    ? 'Waiting Room'
                    : activeMatch.status === 'finished'
                      ? 'Arena Podium'
                      : `Round ${activeMatch.currentRound + 1} of ${activeMatch.totalRounds}`}
                </h2>
              </div>
              {activeMatch.amISpectator && (
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--tl-violet)]">
                  <Eye className="h-4 w-4" />
                  Spectating
                </span>
              )}
            </div>

            {activeMatch.status === 'lobby' && (
              <div className="space-y-5">
                <p className="text-sm text-[var(--tl-ink-soft)]">
                  Share invite code <strong className="font-mono text-[var(--tl-rose)]">{activeMatch.code}</strong> with
                  up to 4 couples, or launch right away with the teams ready below.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleStart}
                  className="tl-btn-primary inline-flex min-h-[48px] items-center gap-2 rounded-2xl px-6 py-3 text-sm"
                >
                  <Play className="h-4 w-4 fill-current" />
                  Start 6-round showdown
                </button>
              </div>
            )}

            {activeMatch.status === 'playing' && activeMatch.round && (
              <div className="space-y-5">
                {activeMatch.round.myRoleInKnowMe && (
                  <p className="text-xs font-semibold text-[var(--tl-gold)]">
                    Know Me role this round:{' '}
                    {activeMatch.round.myRoleInKnowMe === 'subject'
                      ? 'Pick your own honest answer!'
                      : 'Guess what your partner picks!'}
                  </p>
                )}

                <h3 className="font-display text-xl font-semibold leading-snug">
                  {activeMatch.round.question}
                </h3>

                <div className="grid gap-3 sm:grid-cols-2">
                  {activeMatch.round.options.map((opt, idx) => {
                    const isMine = activeMatch.round?.myPick === idx;
                    const isCorrect =
                      activeMatch.round?.revealed && activeMatch.round.correctOptionIndex === idx;
                    return (
                      <button
                        key={idx}
                        type="button"
                        disabled={busy || activeMatch.amISpectator || activeMatch.round?.revealed}
                        onClick={() => handlePick(idx)}
                        className={`min-h-[54px] rounded-2xl border p-4 text-left text-sm font-semibold transition-all ${
                          isCorrect
                            ? 'border-[#8cf5d2] bg-[#8cf5d2]/15 text-[var(--tl-ink)]'
                            : isMine
                              ? 'border-[var(--tl-rose)] bg-[#ff7aa8]/18 text-[var(--tl-ink)]'
                              : 'border-[var(--tl-border)] bg-white/5 hover:border-[var(--tl-rose)]/50 hover:bg-white/10'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span>{opt}</span>
                          {isCorrect && <span className="text-xs text-[#8cf5d2]">Correct</span>}
                          {!isCorrect && isMine && (
                            <span className="text-xs text-[var(--tl-rose)]">Locked</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {!activeMatch.round.revealed ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tl-border)] bg-white/5 px-4 py-3 text-xs text-[var(--tl-ink-muted)]">
                    <span>
                      {activeMatch.round.lockedPlayerIds.length} of {activeMatch.teams.length * 2} players locked in ·{' '}
                      <span className="font-mono">{activeMatch.secondsElapsedInRound}s</span>
                    </span>
                    <div className="flex items-center gap-2">
                      {activeMatch.round.myPick !== null && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleContinue(true)}
                          className="rounded-xl border border-[var(--tl-gold)]/50 bg-[#ffd37a]/15 px-3.5 py-2 font-semibold text-[var(--tl-gold)] hover:bg-[#ffd37a]/25"
                        >
                          {activeMatch.canForceContinue ? 'Continue (45s reached)' : 'Reveal round now'}
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="tl-flip-in flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#8cf5d2]/40 bg-[#8cf5d2]/8 p-5">
                    <div className="space-y-1 text-xs">
                      <p className="font-bold text-[#8cf5d2]">Round revealed!</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--tl-ink-soft)]">
                        {activeMatch.teams.map((t) => (
                          <span key={t.coupleId}>
                            {t.teamName}: +{activeMatch.round?.pointsAwarded[t.coupleId] ?? 0} pt
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleContinue(false)}
                      className="tl-btn-primary min-h-[44px] rounded-xl px-5 py-2.5 text-xs"
                    >
                      Next round
                    </button>
                  </div>
                )}
              </div>
            )}

            {activeMatch.status === 'finished' && (
              <div className="tl-flip-in space-y-6">
                <div className="grid gap-4 sm:grid-cols-3">
                  {[...activeMatch.teams]
                    .sort((a, b) => b.score - a.score)
                    .map((team, idx) => (
                      <div
                        key={team.coupleId}
                        className={`rounded-2xl border p-5 text-center ${
                          idx === 0
                            ? 'tl-mint-breathe border-[#ffd37a] bg-[#ffd37a]/12'
                            : 'border-[var(--tl-border)] bg-white/5'
                        }`}
                      >
                        <div className="mb-2 flex justify-center">
                          {idx === 0 ? (
                            <Crown className="h-6 w-6 text-[var(--tl-gold)]" />
                          ) : (
                            <span className="font-mono text-xs font-bold text-[var(--tl-ink-muted)]">
                              #{idx + 1}
                            </span>
                          )}
                        </div>
                        <div className="flex justify-center -space-x-2">
                          <Avatar
                            src={team.partnerA.avatarUrl}
                            name={team.partnerA.displayName}
                            size="sm"
                            onClick={() => onOpenProfile(team.partnerA.id)}
                          />
                          <Avatar
                            src={team.partnerB.avatarUrl}
                            name={team.partnerB.displayName}
                            size="sm"
                            onClick={() => onOpenProfile(team.partnerB.id)}
                          />
                        </div>
                        <p className="mt-3 text-sm font-bold">{team.teamName}</p>
                        <p className="font-mono mt-1 text-2xl font-bold text-[var(--tl-gold)]">
                          {team.score}
                        </p>
                      </div>
                    ))}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRematch}
                  className="tl-btn-primary inline-flex min-h-[46px] items-center gap-2 rounded-2xl px-6 py-2.5 text-sm"
                >
                  <RotateCcw className="h-4 w-4" />
                  Rematch
                </button>
              </div>
            )}
          </section>

          {/* Team Scoreboard Sidebar */}
          <aside className="tl-glass rounded-3xl p-6 lg:col-span-4">
            <h3 className="font-display text-lg font-semibold">Team Scoreboard</h3>
            <div className="mt-4 space-y-3">
              {[...activeMatch.teams]
                .sort((a, b) => b.score - a.score)
                .map((team) => (
                  <div
                    key={team.coupleId}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--tl-border)] bg-white/5 p-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex -space-x-2">
                        <Avatar
                          src={team.partnerA.avatarUrl}
                          name={team.partnerA.displayName}
                          size="xs"
                          onClick={() => onOpenProfile(team.partnerA.id)}
                        />
                        <Avatar
                          src={team.partnerB.avatarUrl}
                          name={team.partnerB.displayName}
                          size="xs"
                          onClick={() => onOpenProfile(team.partnerB.id)}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold">{team.teamName}</p>
                        <p className="truncate text-[11px] text-[var(--tl-ink-muted)]">
                          {team.partnerA.displayName} &amp; {team.partnerB.displayName}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-lg font-bold text-[var(--tl-gold)]">
                      {team.score}
                    </span>
                  </div>
                ))}
            </div>
          </aside>
        </div>
      ) : (
        /* LOBBIES + HOST + LEADERBOARD */
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-8">
            {/* Host a new Arena game */}
            <section className="tl-glass rounded-3xl p-6">
              <h2 className="font-display text-xl font-semibold">Host a Couples Showdown</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {ARENA_GAMES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setHostGameType(g.id)}
                    className={`rounded-2xl border p-4 text-left transition-all ${
                      hostGameType === g.id
                        ? 'border-[var(--tl-rose)] bg-[#ff7aa8]/15'
                        : 'border-[var(--tl-border)] bg-white/5 hover:bg-white/10'
                    }`}
                  >
                    <p className="text-sm font-bold">{g.name}</p>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--tl-ink-muted)]">{g.desc}</p>
                  </button>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-[var(--tl-ink-soft)]">
                  <input
                    type="checkbox"
                    checked={isPublic}
                    onChange={(e) => setIsPublic(e.target.checked)}
                    className="h-4 w-4 accent-[#ff7aa8]"
                  />
                  Open to all couples (uncheck for private invite code)
                </label>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleHost}
                  className="tl-btn-primary min-h-[44px] rounded-2xl px-6 py-2.5 text-sm"
                >
                  Host Arena Lobby
                </button>
              </div>
            </section>

            {/* Join by Code & Open Lobbies */}
            <section className="tl-glass rounded-3xl p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <h2 className="font-display text-xl font-semibold">Open Lobbies</h2>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (joinCode.trim()) handleJoin({ code: joinCode });
                  }}
                  className="flex items-center gap-2"
                >
                  <label htmlFor="arena-code" className="sr-only">
                    Private arena code
                  </label>
                  <input
                    id="arena-code"
                    type="text"
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Join code…"
                    className="font-mono w-32 rounded-xl border border-[var(--tl-border)] bg-black/15 px-3 py-2 text-xs uppercase focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                  />
                  <button
                    type="submit"
                    disabled={busy || !joinCode.trim()}
                    className="min-h-[38px] rounded-xl border border-[var(--tl-rose)]/50 bg-[#ff7aa8]/15 px-3.5 py-2 text-xs font-bold hover:bg-[#ff7aa8]/25 disabled:opacity-50"
                  >
                    Join
                  </button>
                </form>
              </div>

              <div className="mt-4 space-y-3">
                {matches.length === 0 ? (
                  <p className="text-xs text-[var(--tl-ink-muted)]">
                    No open lobbies yet. Host one above to invite other couples!
                  </p>
                ) : (
                  matches.map((m) => (
                    <div
                      key={m.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tl-border)] bg-white/5 p-4"
                    >
                      <div>
                        <p className="text-sm font-bold">{gameLabel(m.gameType)}</p>
                        <p className="mt-0.5 text-xs text-[var(--tl-ink-muted)]">
                          Code <span className="font-mono text-[var(--tl-gold)]">{m.code}</span> ·{' '}
                          <Users className="inline h-3.5 w-3.5" /> {m.teams.length}/4 teams · {m.status}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleJoin({ matchId: m.id, spectate: true })}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3.5 py-2 text-xs font-semibold hover:bg-white/10"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Spectate
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleJoin({ matchId: m.id, spectate: false })}
                          className="tl-btn-primary min-h-[40px] rounded-xl px-4 py-2 text-xs"
                        >
                          Join match
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Couples Leaderboard (C9) */}
          <aside className="tl-glass rounded-3xl p-6 lg:col-span-4">
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 text-[var(--tl-gold)]" />
              <h2 className="font-display text-xl font-semibold">Couples Leaderboard</h2>
            </div>
            <p className="mt-1 text-xs text-[var(--tl-ink-muted)]">
              Top teams across all Arena matches.
            </p>
            <div className="mt-4 space-y-3">
              {leaderboard.map((entry, idx) => (
                <div
                  key={entry.coupleId}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--tl-border)] bg-white/5 p-3.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`font-mono w-5 text-center text-xs font-bold ${
                        idx === 0 ? 'text-[var(--tl-gold)]' : 'text-[var(--tl-ink-muted)]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="flex -space-x-2">
                      <Avatar src={entry.partnerAAvatar} name={entry.partnerAName} size="xs" />
                      <Avatar src={entry.partnerBAvatar} name={entry.partnerBName} size="xs" />
                    </div>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold">{entry.teamName}</p>
                      <p className="text-[11px] text-[var(--tl-ink-muted)]">
                        {entry.wins} wins · {entry.gamesPlayed} played
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-sm font-bold text-[var(--tl-rose)]">
                    {entry.totalPoints} pts
                  </span>
                </div>
              ))}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
};
