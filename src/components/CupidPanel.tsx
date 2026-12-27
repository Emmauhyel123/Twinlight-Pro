import React, { useState } from 'react';
import { CalendarHeart, Copy, Feather, Heart, MessageCircleHeart, Send, Sparkles, Wand2, X } from 'lucide-react';
import { apiFetch } from '../utils/api';

type CupidMode = 'chat' | 'letter' | 'date' | 'sparks';

interface CupidDatePlan {
  title: string;
  vibe: string;
  summary: string;
  steps: string[];
  playlistTip: string;
  sweetTwist: string;
}

interface CupidPanelProps {
  partnerName?: string;
  onInsertToChat?: (text: string) => void;
  onDropInJar?: (text: string) => Promise<void>;
  onClose?: () => void;
  compact?: boolean;
}

const LETTER_TONES = ['Heartfelt', 'Poetic', 'Playful', 'Short & Sweet', 'Long-Distance'];
const DATE_SETTINGS = ['Cozy at home', 'Long-distance video call', 'Outdoor sunset', 'Creative night', 'Surprise us'];
const SPARK_CATEGORIES = ['Sweet texts', 'Flirty compliments', 'Deep pillow-talk', 'Date icebreakers', 'Goodnight notes'];

export const CupidPanel: React.FC<CupidPanelProps> = ({
  partnerName = 'your love',
  onInsertToChat,
  onDropInJar,
  onClose,
  compact = false,
}) => {
  const [mode, setMode] = useState<CupidMode>('chat');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Chat state
  const [history, setHistory] = useState<Array<{ role: 'user' | 'model'; text: string }>>([
    {
      role: 'model',
      text: `Hey lovebirds. I am Cupid — ask me for a sweet text, a date idea for ${partnerName}, a mini poem, or advice to make tonight unforgettable.`,
    },
  ]);
  const [chatInput, setChatInput] = useState('');

  // Letter state
  const [tone, setTone] = useState(LETTER_TONES[0]);
  const [occasion, setOccasion] = useState('Just because');
  const [details, setDetails] = useState('');
  const [letter, setLetter] = useState<string | null>(null);

  // Date plan state
  const [setting, setSetting] = useState(DATE_SETTINGS[0]);
  const [budget, setBudget] = useState('Free or low-cost');
  const [extra, setExtra] = useState('');
  const [datePlan, setDatePlan] = useState<CupidDatePlan | null>(null);

  // Sparks state
  const [sparkCat, setSparkCat] = useState(SPARK_CATEGORIES[0]);
  const [sparks, setSparks] = useState<string[]>([]);

  const notify = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback((cur) => (cur === msg ? null : cur)), 2500);
  };

  const copyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      notify('Copied to clipboard.');
    } catch {
      notify('Select and copy the text manually.');
    }
  };

  const handleChatSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || busy) return;
    const nextHistory = [...history, { role: 'user' as const, text: trimmed }];
    setHistory(nextHistory);
    setChatInput('');
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ reply: string }>('/api/ai/cupid/chat', {
        method: 'POST',
        body: JSON.stringify({ message: trimmed, history: history.slice(1) }),
      });
      setHistory((prev) => [...prev, { role: 'model', text: res.reply }]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleWriteLetter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ letter: string }>('/api/ai/cupid/letter', {
        method: 'POST',
        body: JSON.stringify({ tone, occasion, details }),
      });
      setLetter(res.letter);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handlePlanDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ plan: CupidDatePlan }>('/api/ai/cupid/date-plan', {
        method: 'POST',
        body: JSON.stringify({ setting, budget, extra }),
      });
      setDatePlan(res.plan);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateSparks = async (cat = sparkCat) => {
    if (busy) return;
    setSparkCat(cat);
    setError(null);
    setBusy(true);
    try {
      const res = await apiFetch<{ sparks: string[] }>('/api/ai/cupid/sparks', {
        method: 'POST',
        body: JSON.stringify({ category: cat }),
      });
      setSparks(res.sparks);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`tl-glass rounded-3xl ${compact ? 'p-4 sm:p-5' : 'p-6 sm:p-7'} space-y-5`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-[var(--tl-gold)]">Cupid · Relationship Companion</p>
          <h2 className={`font-display font-semibold ${compact ? 'text-xl' : 'text-2xl'}`}>
            Ask Cupid
          </h2>
        </div>
        {onClose && (
          <button
            type="button"
            aria-label="Close Cupid"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--tl-border)] bg-white/5 hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Mode Switcher */}
      <div role="tablist" aria-label="Cupid tools" className="flex flex-wrap gap-1.5 rounded-2xl bg-black/15 p-1.5">
        {(
          [
            { id: 'chat', label: 'Ask Cupid', icon: MessageCircleHeart },
            { id: 'letter', label: 'Love Letter', icon: Feather },
            { id: 'date', label: 'Date Plan', icon: CalendarHeart },
            { id: 'sparks', label: 'Sweet Sparks', icon: Sparkles },
          ] as const
        ).map(({ id, label, icon: Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setMode(id);
                setError(null);
              }}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-gradient-to-r from-[#ff7aa8]/30 via-[#8b6cff]/25 to-[#ffd37a]/20 text-[var(--tl-ink)] ring-1 ring-[var(--tl-rose)]/40'
                  : 'text-[var(--tl-ink-muted)] hover:bg-white/5 hover:text-[var(--tl-ink)]'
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
      {feedback && (
        <div className="rounded-xl border border-[#8cf5d2]/40 bg-[#8cf5d2]/12 px-4 py-2 text-xs font-semibold text-[#8cf5d2]">
          {feedback}
        </div>
      )}

      {/* CHAT MODE */}
      {mode === 'chat' && (
        <div className="space-y-4">
          <div className={`space-y-3 overflow-y-auto pr-1 ${compact ? 'max-h-64' : 'max-h-80'}`}>
            {history.map((turn, idx) => (
              <div
                key={idx}
                className={`flex ${turn.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl border px-4 py-3 text-sm leading-relaxed ${
                    turn.role === 'user'
                      ? 'border-[var(--tl-rose)]/35 bg-[#ff7aa8]/15'
                      : 'border-[var(--tl-border)] bg-white/6'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{turn.text}</p>
                  {turn.role === 'model' && idx > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => copyText(turn.text)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--tl-ink-muted)] hover:text-[var(--tl-ink)]"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                      {onInsertToChat && (
                        <button
                          type="button"
                          onClick={() => {
                            onInsertToChat(turn.text);
                            notify('Added to chat composer.');
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--tl-rose)] hover:underline"
                        >
                          <Send className="h-3 w-3" /> Use in chat
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {busy && (
              <p className="text-xs italic text-[var(--tl-gold)]">Cupid is writing something sweet…</p>
            )}
          </div>

          <form onSubmit={handleChatSend} className="flex gap-2">
            <label htmlFor="cupid-chat-input" className="sr-only">
              Ask Cupid a question
            </label>
            <input
              id="cupid-chat-input"
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              placeholder={`Ask Cupid for an idea for ${partnerName}…`}
              className="min-h-[44px] flex-1 rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 py-2.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
            />
            <button
              type="submit"
              disabled={busy || !chatInput.trim()}
              className="tl-btn-primary inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-4 text-xs whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              Send
            </button>
          </form>
        </div>
      )}

      {/* LOVE LETTER MODE */}
      {mode === 'letter' && (
        <div className="space-y-4">
          <form onSubmit={handleWriteLetter} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="cupid-tone" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                  Tone
                </label>
                <select
                  id="cupid-tone"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-[var(--tl-surface-strong)] px-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none"
                >
                  {LETTER_TONES.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cupid-occasion" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                  Occasion
                </label>
                <input
                  id="cupid-occasion"
                  type="text"
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  placeholder="Anniversary, apology, goodnight…"
                  className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                />
              </div>
            </div>
            <div>
              <label htmlFor="cupid-details" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                Little details to weave in (optional)
              </label>
              <textarea
                id="cupid-details"
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="e.g. our rainy harbor walk, how she laughs during late calls…"
                className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 p-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="tl-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-xs"
            >
              <Wand2 className="h-4 w-4" />
              {busy ? 'Composing letter…' : 'Write love letter'}
            </button>
          </form>

          {letter && (
            <div className="tl-flip-in space-y-3 rounded-2xl border border-[var(--tl-gold)]/40 bg-[#ffd37a]/8 p-5">
              <p className="whitespace-pre-wrap font-display text-base leading-relaxed italic">
                {letter}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => copyText(letter)}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3.5 text-xs font-semibold hover:bg-white/10"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy
                </button>
                {onDropInJar && (
                  <button
                    type="button"
                    onClick={async () => {
                      await onDropInJar(letter.slice(0, 400));
                      notify('Dropped into your shared Love Jar.');
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--tl-rose)]/45 bg-[#ff7aa8]/15 px-3.5 text-xs font-semibold text-[var(--tl-rose)] hover:bg-[#ff7aa8]/25"
                  >
                    <Heart className="h-3.5 w-3.5" /> Drop in Love Jar
                  </button>
                )}
                {onInsertToChat && (
                  <button
                    type="button"
                    onClick={() => {
                      onInsertToChat(letter);
                      notify('Inserted into chat composer.');
                    }}
                    className="tl-btn-primary inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-4 text-xs"
                  >
                    <Send className="h-3.5 w-3.5" /> Send to chat
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* DATE PLANNER MODE */}
      {mode === 'date' && (
        <div className="space-y-4">
          <form onSubmit={handlePlanDate} className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="cupid-setting" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                  Setting
                </label>
                <select
                  id="cupid-setting"
                  value={setting}
                  onChange={(e) => setSetting(e.target.value)}
                  className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-[var(--tl-surface-strong)] px-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none"
                >
                  {DATE_SETTINGS.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="cupid-budget" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
                  Budget
                </label>
                <input
                  id="cupid-budget"
                  type="text"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  placeholder="Free, $25, splurge…"
                  className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
                />
              </div>
            </div>
            <input
              type="text"
              aria-label="Extra wishes for your date"
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              placeholder="Optional mood: stargazing, Italian food, nostalgic, funny…"
              className="min-h-[42px] w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
            />
            <button
              type="submit"
              disabled={busy}
              className="tl-btn-primary inline-flex min-h-[44px] items-center gap-2 rounded-xl px-5 text-xs"
            >
              <CalendarHeart className="h-4 w-4" />
              {busy ? 'Planning your evening…' : 'Plan a date night'}
            </button>
          </form>

          {datePlan && (
            <div className="tl-flip-in space-y-3 rounded-2xl border border-[#8cf5d2]/40 bg-[#8cf5d2]/8 p-5">
              <div>
                <p className="text-xs font-semibold text-[#8cf5d2]">{datePlan.vibe}</p>
                <h3 className="font-display text-xl font-semibold">{datePlan.title}</h3>
                <p className="mt-1 text-sm text-[var(--tl-ink-soft)]">{datePlan.summary}</p>
              </div>
              <ol className="list-decimal space-y-1.5 pl-5 text-sm leading-relaxed">
                {datePlan.steps.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
              <div className="grid gap-2 border-t border-[var(--tl-border)] pt-3 text-xs sm:grid-cols-2">
                <p>
                  <strong className="text-[var(--tl-gold)]">Playlist mood:</strong> {datePlan.playlistTip}
                </p>
                <p>
                  <strong className="text-[var(--tl-rose)]">Sweet twist:</strong> {datePlan.sweetTwist}
                </p>
              </div>
              {onInsertToChat && (
                <button
                  type="button"
                  onClick={() => {
                    onInsertToChat(`Date night idea: ${datePlan.title} — ${datePlan.summary}`);
                    notify('Date idea copied into chat.');
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--tl-border)] bg-white/5 px-3.5 text-xs font-semibold hover:bg-white/10"
                >
                  <Send className="h-3.5 w-3.5" /> Share to chat
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* SPARKS MODE */}
      {mode === 'sparks' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {SPARK_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                disabled={busy}
                onClick={() => handleGenerateSparks(cat)}
                className={`min-h-[38px] rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                  sparkCat === cat && sparks.length > 0
                    ? 'border-[var(--tl-rose)]/60 bg-[#ff7aa8]/20 text-[var(--tl-ink)]'
                    : 'border-[var(--tl-border)] bg-white/5 hover:bg-white/10'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
          {busy && <p className="text-xs italic text-[var(--tl-gold)]">Conjuring five fresh sparks…</p>}
          {sparks.length > 0 && (
            <div className="space-y-2.5">
              {sparks.map((s, idx) => (
                <div
                  key={idx}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--tl-border)] bg-white/5 p-3.5 text-sm"
                >
                  <p className="flex-1 min-w-[180px] leading-relaxed">{s}</p>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => copyText(s)}
                      className="rounded-lg border border-[var(--tl-border)] px-2.5 py-1.5 text-[11px] font-semibold hover:bg-white/10"
                    >
                      Copy
                    </button>
                    {onInsertToChat && (
                      <button
                        type="button"
                        onClick={() => {
                          onInsertToChat(s);
                          notify('Added to chat composer.');
                        }}
                        className="rounded-lg bg-[#ff7aa8]/20 px-2.5 py-1.5 text-[11px] font-bold text-[var(--tl-rose)] hover:bg-[#ff7aa8]/30"
                      >
                        Use
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
