import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import { BookHeart, Cloud, CloudCheck, Lock, Plus, Search, Trash2, UploadCloud, X } from 'lucide-react';
import type { MemoryItem } from '../shared/types';
import { apiFetch } from '../utils/api';
import {
  deleteMemoryFromFirestore,
  ensureFirebaseUserDocs,
  fetchCloudMemoriesPage,
  getCloudMemoryCount,
  lockMemoryInFirestore,
  MEMORIES_PAGE_SIZE,
  saveMemoriesBatchToFirestore,
  saveMemoryToFirestore,
  type CloudMemoryDoc,
  type CloudMemoryInput,
} from '../utils/firestoreSync';
import { Avatar } from './Avatar';
import { useFirebase } from './FirebaseProvider';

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

function toCloudMemoryInput(mem: MemoryItem): CloudMemoryInput {
  const first = mem.entries[0];
  const second = mem.entries[1];
  return {
    id: mem.id,
    source: mem.source,
    prompt: mem.prompt,
    entryText: first?.text || mem.prompt,
    authorName: first?.authorName || 'Partner',
    partnerNote: second?.text,
    partnerName: second?.authorName,
    mode: mem.meta?.mode,
  };
}

export const MemoriesView: React.FC<MemoriesViewProps> = ({
  wsTick,
  incomingMemory,
  onOpenProfile,
}) => {
  const { authReady, firebaseUser } = useFirebase();
  const firebaseUid = firebaseUser?.uid ?? null;
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [cloudMemories, setCloudMemories] = useState<CloudMemoryDoc[]>([]);
  const [cloudCount, setCloudCount] = useState<number | null>(null);
  const [cloudCursor, setCloudCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [hasMoreCloud, setHasMoreCloud] = useState(false);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudToast, setCloudToast] = useState<string | null>(null);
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

  // Fetch one deterministically ordered page + aggregate count (no continuous onSnapshot cost).
  useEffect(() => {
    if (!authReady || !firebaseUid) {
      setCloudMemories([]);
      setCloudCount(null);
      setCloudCursor(null);
      setHasMoreCloud(false);
      return;
    }

    let cancelled = false;
    setCloudLoading(true);
    Promise.all([
      fetchCloudMemoriesPage(firebaseUid, { source: filter, pageSize: MEMORIES_PAGE_SIZE }),
      getCloudMemoryCount(firebaseUid, filter),
    ])
      .then(([page, count]) => {
        if (cancelled) return;
        setCloudMemories(page.items);
        setCloudCursor(page.lastDoc);
        setHasMoreCloud(page.hasMore);
        setCloudCount(count);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCloudLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUid, filter]);

  useEffect(() => {
    if (!incomingMemory) return;
    setMemories((prev) =>
      prev.some((m) => m.id === incomingMemory.id) ? prev : [incomingMemory, ...prev]
    );
  }, [incomingMemory]);

  const cloudById = useMemo(() => {
    const map = new Map<string, CloudMemoryDoc>();
    for (const cm of cloudMemories) {
      map.set(cm.id, cm);
    }
    return map;
  }, [cloudMemories]);

  const filtered = useMemo(() => {
    return memories.filter((m) => {
      if (filter !== 'all' && m.source !== filter) return false;
      if (!query.trim()) return true;
      const q = query.toLowerCase();
      return (
        m.prompt.toLowerCase().includes(q) ||
        m.entries.some((e) => e.text.toLowerCase().includes(q) || e.authorName.toLowerCase().includes(q))
      );
    });
  }, [memories, filter, query]);

  const unsyncedFiltered = useMemo(
    () => (firebaseUid ? filtered.filter((m) => !cloudById.has(m.id)) : []),
    [firebaseUid, filtered, cloudById]
  );

  const showToast = (msg: string) => {
    setCloudToast(msg);
    setTimeout(() => setCloudToast(null), 2800);
  };

  const handleLoadMoreCloud = async () => {
    if (!firebaseUid || !cloudCursor || cloudLoading) return;
    setCloudLoading(true);
    try {
      const page = await fetchCloudMemoriesPage(firebaseUid, {
        source: filter,
        pageSize: MEMORIES_PAGE_SIZE,
        cursor: cloudCursor,
      });
      setCloudMemories((prev) => {
        const seen = new Set(prev.map((m) => m.id));
        const extra = page.items.filter((m) => !seen.has(m.id));
        return [...prev, ...extra];
      });
      setCloudCursor(page.lastDoc);
      setHasMoreCloud(page.hasMore);
    } finally {
      setCloudLoading(false);
    }
  };

  const handleSaveMemoryToCloud = async (mem: MemoryItem) => {
    if (!firebaseUser) return;
    await ensureFirebaseUserDocs(firebaseUser);
    const existing = cloudById.get(mem.id);
    const saved = await saveMemoryToFirestore(firebaseUser.uid, toCloudMemoryInput(mem), {
      isExisting: Boolean(existing),
    });
    setCloudMemories((prev) => [saved, ...prev.filter((m) => m.id !== saved.id)]);
    if (!existing) {
      setCloudCount((c) => (c === null ? 1 : c + 1));
    }
    showToast('Saved to your private Cloud Firestore timeline.');
  };

  const handleBatchBackup = async () => {
    if (!firebaseUser || unsyncedFiltered.length === 0) return;
    setCloudLoading(true);
    try {
      await ensureFirebaseUserDocs(firebaseUser);
      const saved = await saveMemoriesBatchToFirestore(
        firebaseUser.uid,
        unsyncedFiltered.map(toCloudMemoryInput)
      );
      setCloudMemories((prev) => {
        const merged = new Map(prev.map((m) => [m.id, m]));
        for (const item of saved) merged.set(item.id, item);
        return Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
      });
      setCloudCount((c) => (c === null ? saved.length : c + saved.length));
      showToast(`Backed up ${saved.length} memor${saved.length === 1 ? 'y' : 'ies'} in a single batch.`);
    } finally {
      setCloudLoading(false);
    }
  };

  const handleLockCloudMemory = async (memoryId: string) => {
    if (!firebaseUid) return;
    await lockMemoryInFirestore(firebaseUid, memoryId);
    setCloudMemories((prev) =>
      prev.map((m) => (m.id === memoryId ? { ...m, locked: true, updatedAtMs: Date.now() } : m))
    );
    showToast('Memory sealed permanently in Cloud Firestore.');
  };

  const handleDeleteCloudMemory = async (memoryId: string) => {
    if (!firebaseUid) return;
    await deleteMemoryFromFirestore(firebaseUid, memoryId);
    setCloudMemories((prev) => prev.filter((m) => m.id !== memoryId));
    setCloudCount((c) => (c === null ? null : Math.max(0, c - 1)));
    showToast('Removed cloud backup copy.');
  };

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
      if (firebaseUser) {
        await handleSaveMemoryToCloud(res.memory);
      }
      setNewTitle('');
      setNewText('');
      setShowAdd(false);
    } finally {
      setBusy(false);
    }
  };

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
            <p className="text-xs text-[#ffd37a]">
              {memories.length} treasured moments
              {firebaseUid && cloudCount !== null ? ` · ${cloudCount} backed up in cloud` : ''}
            </p>
            <h1 className="font-display text-2xl font-semibold text-white sm:text-3xl">
              Our Shared Timeline
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {firebaseUid && unsyncedFiltered.length > 1 && (
              <button
                type="button"
                disabled={cloudLoading}
                onClick={handleBatchBackup}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-2xl border border-[#8cf5d2]/45 bg-[#140a24]/75 px-4 py-2 text-xs font-bold text-[#8cf5d2] backdrop-blur-sm hover:bg-[#8cf5d2]/15 disabled:opacity-50 whitespace-nowrap"
              >
                <UploadCloud className="h-4 w-4" />
                Back up unsynced ({unsyncedFiltered.length})
              </button>
            )}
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
              className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 px-4 py-3 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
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
              className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 p-3.5 text-sm focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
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
            className="w-full rounded-xl border border-[var(--tl-border)] bg-white/85 py-2.5 pl-10 pr-4 text-xs focus:border-[var(--tl-rose)] focus:outline-none dark:bg-white/5"
          />
        </div>
      </div>

      {cloudToast && (
        <p className="rounded-xl border border-[var(--tl-mint)]/35 bg-[#8cf5d2]/10 px-4 py-2 text-xs font-semibold text-[#065f46] dark:text-[#8cf5d2]">
          {cloudToast}
        </p>
      )}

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
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--tl-ink-muted)]">
                <div className="flex flex-wrap items-center gap-2">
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
                {firebaseUid && (() => {
                  const cloudMatch = cloudById.get(mem.id);
                  if (cloudMatch) {
                    return (
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--tl-mint)]">
                          <CloudCheck className="h-3.5 w-3.5" />
                          {cloudMatch.locked ? 'Sealed in cloud' : 'Synced'}
                        </span>
                        {!cloudMatch.locked && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleLockCloudMemory(cloudMatch.id)}
                              aria-label="Lock cloud memory"
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--tl-border)] px-2 py-1 text-[10px] font-semibold hover:bg-black/10 dark:hover:bg-white/10"
                            >
                              <Lock className="h-3 w-3" />
                              Seal
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteCloudMemory(cloudMatch.id)}
                              aria-label="Remove cloud copy"
                              className="inline-flex items-center rounded-lg border border-[var(--tl-border)] p-1 text-[var(--tl-rose)] hover:bg-[#ff7aa8]/15"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    );
                  }
                  return (
                    <button
                      type="button"
                      onClick={() => handleSaveMemoryToCloud(mem)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--tl-violet)]/40 bg-[#8b6cff]/10 px-2.5 py-1 text-[11px] font-bold text-[var(--tl-ink)] hover:bg-[#8b6cff]/20"
                    >
                      <Cloud className="h-3.5 w-3.5 text-[var(--tl-violet)]" />
                      Save to cloud
                    </button>
                  );
                })()}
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

          {firebaseUid && hasMoreCloud && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                disabled={cloudLoading}
                onClick={handleLoadMoreCloud}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[var(--tl-border)] bg-white/80 px-5 py-2 text-xs font-bold text-[var(--tl-ink)] hover:bg-white disabled:opacity-50 dark:bg-white/5 dark:hover:bg-white/10"
              >
                {cloudLoading ? 'Loading…' : 'Load older cloud memories'}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
