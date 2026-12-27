import React from 'react';
import { Lock, RefreshCw } from 'lucide-react';
import type { QuickChoiceClientView, QuickChoiceGameKey } from '../shared/types';

interface QuickChoicePanelProps {
  gameKey: QuickChoiceGameKey;
  title: string;
  subtitle: string;
  view: QuickChoiceClientView | null;
  partnerName: string;
  busy: boolean;
  onPick: (gameKey: QuickChoiceGameKey, choice: 'a' | 'b') => void;
  onNext: (gameKey: QuickChoiceGameKey) => void;
}

export const QuickChoicePanel: React.FC<QuickChoicePanelProps> = ({
  gameKey,
  title,
  subtitle,
  view,
  partnerName,
  busy,
  onPick,
  onNext,
}) => {
  if (!view) {
    return (
      <div className="tl-glass rounded-3xl p-8 text-center text-sm text-[var(--tl-ink-muted)]">
        Loading {title}…
      </div>
    );
  }

  return (
    <section className="tl-glass rounded-3xl p-6 sm:p-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
            <span>{subtitle}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-[var(--tl-gold)]">
              Matches: {view.totalMatches}/{view.totalPlayed}
            </span>
          </div>
          <h2 className="font-display mt-1 text-2xl font-semibold">{title}</h2>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => onNext(gameKey)}
          className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[var(--tl-border)] bg-white/5 px-4 py-2 text-xs font-semibold hover:bg-white/10 whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Next card
        </button>
      </div>

      <h3 className="font-display text-xl font-semibold leading-snug sm:text-2xl">
        {view.prompt}
      </h3>

      <div className="grid gap-4 sm:grid-cols-2">
        {(
          [
            { key: 'a' as const, label: view.optionA },
            { key: 'b' as const, label: view.optionB },
          ] as const
        ).map(({ key, label }) => {
          const isMine = view.myPick === key;
          const isPartner = view.revealed && view.partnerPick === key;
          const matchedHere = view.revealed && view.matched && isMine;
          return (
            <button
              key={key}
              type="button"
              disabled={busy || view.revealed}
              onClick={() => onPick(gameKey, key)}
              className={`min-h-[112px] rounded-2xl border p-5 text-left transition-all ${
                matchedHere
                  ? 'tl-mint-breathe border-[#8cf5d2] bg-[#8cf5d2]/15'
                  : isMine
                    ? 'border-[var(--tl-rose)] bg-[#ff7aa8]/18'
                    : isPartner
                      ? 'border-[var(--tl-gold)] bg-[#ffd37a]/15'
                      : 'border-[var(--tl-border)] bg-white/5 hover:border-[var(--tl-rose)]/55 hover:bg-white/10'
              }`}
            >
              <div className="flex h-full flex-col justify-between gap-3">
                <span className="font-display text-lg font-semibold leading-snug">
                  {label}
                </span>
                <span className="text-xs font-semibold text-[var(--tl-ink-muted)]">
                  {matchedHere
                    ? 'Both chose this!'
                    : isMine
                      ? isPartner
                        ? 'You & partner'
                        : 'Your pick'
                      : isPartner
                        ? partnerName
                        : `Choose ${key.toUpperCase()}`}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {!view.revealed ? (
        <p className="flex items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          {view.myPick
            ? view.partnerPicked
              ? 'Revealing both choices…'
              : `Your pick is sealed — waiting for ${partnerName} to tap theirs.`
            : view.partnerPicked
              ? `${partnerName} already picked — tap yours to reveal together!`
              : 'Both choices stay secret until you both lock in.'}
        </p>
      ) : (
        <div className="tl-flip-in flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tl-border)] bg-white/5 p-4">
          <p className={`text-sm font-bold ${view.matched ? 'text-[#8cf5d2]' : 'text-[var(--tl-gold)]'}`}>
            {view.matched
              ? 'Same wavelength! Floating hearts sent.'
              : 'Opposites attract! Talk about why you picked differently.'}
          </p>
          <button
            type="button"
            onClick={() => onNext(gameKey)}
            className="tl-btn-primary min-h-[40px] rounded-xl px-5 text-xs"
          >
            Draw next card
          </button>
        </div>
      )}
    </section>
  );
};
