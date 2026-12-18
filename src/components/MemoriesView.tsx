import React, { useCallback, useEffect, useState } from 'react';
import { BookHeart, Plus, Search, X } from 'lucide-react';
import type { MemoryItem } from '../shared/types';
import { apiFetch } from '../utils/api';
import { Avatar } from './Avatar';

interface MemoriesViewProps {
  wsTick: number;
  incomingMemory: MemoryItem | null;
  onOpenProfile: (userId: string) => void;
}

const SOURCE_LABELS: Record<MemoryItem['source'], string> = {
  lighthouse: 'The Lighthouse',
  truth_or_dare: 'Truth or Dare',
  love_notes: 'Love Notes',
  milestone: 'Milestone',
};

export const MemoriesView: React.FC<MemoriesViewProps> = ({
  wsTick,
  incomingMemory,
  onOpenProfile,
}) => {
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [filter, setFilter] = useState<'all' | MemoryItem['source']>('all');
  const [query, setQuery] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newText, setNewText] = useState('');
  const [busy, setBusy] = useState(false);

  const loadMemories = useCallback(async () => {
    const data = await apiFetch<{ memories: MemoryItem[] }>('/api/memories');
    setMemories(data.memories);
  }, []);

  useEffect(() => {
    loadMemories().catch(() => {});
  }, [loadMemories, wsTick]);

  useEffect(() => {
    if (!incomingMemory) return;
    setMemories((prev) =>
      prev.some((m) => m.id === incomingMemory.id) ? prev : [incomingMemory, ...prev]
    );
  }, [incomingMemory]);

  const handleAddMilestone = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newText.trim()) return;
    setBusy(true);
    try {
      const res = await apiFetch<{ memory: MemoryItem }>('/api/memories', {
        method: 'POST',
        body: JSON.stringify({ prompt: newTitle, text: newText }),
      });
      setMemories((prev) =>
        prev.some((m) => m.id === res.memory.id) ? prev : [res.memory, ...prev]
      );
      setNewTitle('');
      setNewText('');
      setShowAdd(false);
    } finally {
      setBusy(false);
    }
  };

  const filtered = memories.filter((m) => {
    if (filter !== 'all' && m.source !== filter) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      m.prompt.toLowerCase().includes(q) ||
      m.entries.some((e) => e.text.toLowerCase().includes(q) || e.authorName.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-6">
      {/* Banner header */}
      <div className="relative overflow-hidden rounded-3xl border border-[var(--tl-border)]">
        <img
          src="/src/assets/images/memory_lanterns_1797596327282.jpg"
          alt="Two warm paper lanterns glowing together in the twilight sky"
          referrerPolicy="no-referrer"
          className="h-44 w-full object-cover sm:h-52"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#140a24]/92 via-[#140a24]/50 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-end justify-between gap-4 p-6">
          <div>
            <p className="text-xs text-[#ffd37a]">{memories.length} treasured moments</p>
            <h1 className="font-display text-2xl font-semibold text-white sm:text-3xl">
              Our Shared Timeline
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setShowAdd((s) => !s)}
            className="tl-btn-primary inline-flex min-h-[42px] items-center gap-2 rounded-2xl px-4 py-2 text-xs whitespace-nowrap"
          >
            {showAdd ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showAdd ? 'Cancel' : 'Add milestone'}
          </button>
        </div>
      </div>

      {showAdd && (
        <form onSubmit={handleAddMilestone} className="tl-glass rounded-3xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold">Record a milestone memory</h2>
          <div>
            <label htmlFor="mem-title" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
              Memory title or prompt
            </label>
            <input
              id="mem-title"
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Our midnight call under the meteor shower"
              required
              className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 px-4 py-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
            />
          </div>
          <div>
            <label htmlFor="mem-note" className="mb-1 block text-xs font-semibold text-[var(--tl-ink-soft)]">
              What do you want to remember?
            </label>
            <textarea
              id="mem-note"
              rows={3}
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="Write down the tiny details you never want to lose…"
              required
              className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 p-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="tl-btn-primary min-h-[44px] rounded-xl px-6 py-2.5 text-xs"
          >
            Save to timeline
          </button>
        </form>
      )}

      {/* Filter Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="tl-glass inline-flex flex-wrap gap-1 rounded-2xl p-1">
          {(['all', 'lighthouse', 'love_notes', 'truth_or_dare', 'milestone'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[38px] rounded-xl px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                filter === key
                  ? 'bg-[#ff7aa8]/25 text-[var(--tl-ink)]'
                  : 'text-[var(--tl-ink-muted)] hover:text-[var(--tl-ink)]'
              }`}
            >
              {key === 'all' ? 'All memories' : SOURCE_LABELS[key]}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--tl-ink-muted)]" />
          <label htmlFor="mem-search" className="sr-only">
            Search memories
          </label>
          <input
            id="mem-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search memories…"
            className="w-full rounded-xl border border-[var(--tl-border)] bg-black/15 py-2.5 pl-10 pr-4 text-xs focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
          />
        </div>
      </div>

      {/* Timeline list */}
      {filtered.length === 0 ? (
        <div className="tl-glass rounded-3xl p-10 text-center">
          <BookHeart className="mx-auto h-8 w-8 text-[var(--tl-rose)]" />
          <p className="mt-3 text-sm font-semibold">No memories match yet</p>
          <p className="mt-1 text-xs text-[var(--tl-ink-muted)]">
            Solve The Lighthouse or flip open Love Notes to grow your shared timeline.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {filtered.map((mem) => (
            <article key={mem.id} className="tl-glass rounded-3xl p-6">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--tl-ink-muted)]">
                <span className="font-bold text-[var(--tl-gold)]">{SOURCE_LABELS[mem.source]}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {new Date(mem.createdAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'long',
                    day: 'numeric',
                  })}
                </span>
                {mem.meta?.mode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{mem.meta.mode}</span>
                  </>
                )}
              </div>

              <h2 className="font-display mt-2 text-xl font-semibold leading-snug">{mem.prompt}</h2>

              <div
                className={`mt-4 grid gap-4 ${
                  mem.entries.length > 1 ? 'md:grid-cols-2' : 'grid-cols-1'
                }`}
              >
                {mem.entries.map((entry, i) => (
                  <div
                    key={`${mem.id}-${entry.userId}-${i}`}
                    className="rounded-2xl border border-[var(--tl-border)] bg-white/5 p-4"
                  >
                    <div className="mb-2 flex items-center gap-2.5">
                      <Avatar
                        src={entry.authorAvatar}
                        name={entry.authorName}
                        size="xs"
                        onClick={() => onOpenProfile(entry.userId)}
                      />
                      <span className="text-xs font-bold text-[var(--tl-ink)]">{entry.authorName}</span>
                    </div>
                    <p className="text-sm leading-relaxed text-[var(--tl-ink-soft)]">{entry.text}</p>
                  </div>
                ))}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
