import type {
  ArenaMatchClientView,
  ArenaMatchServer,
  HeartSyncClientView,
  HeartSyncState,
  LighthouseClientView,
  LighthouseDialKey,
  LighthouseServerState,
  LoveNotesClientView,
  LoveNotesState,
  QuestionBankItem,
  TruthOrDareClientView,
  TruthOrDareState,
} from './types.ts';

export const LIGHTHOUSE_DIALS: LighthouseDialKey[] = ['lamp', 'tide', 'wind', 'fog'];
export const LIGHTHOUSE_TOLERANCE = 5;
export const EDIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
export const ARENA_TIMEOUT_SEC = 45;
export const MESSAGE_RATE_LIMIT = { max: 8, windowMs: 10_000 };
export const UPLOAD_RATE_LIMIT = { max: 20, windowMs: 10 * 60_000 };
export const DUO_NUDGE_COOLDOWN_MS = 90_000;
export const CALL_STALE_MS = 12_000;

export function validateUsername(username: string): string | null {
  const trimmed = username.trim();
  if (trimmed.length < 3 || trimmed.length > 20) {
    return 'Username must be between 3 and 20 characters.';
  }
  if (!/^[a-zA-Z0-9_]+$/.test(trimmed)) {
    return 'Username can only contain letters, numbers, and underscores.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (typeof password !== 'string' || password.length < 6) {
    return 'Password must be at least 6 characters long.';
  }
  if (password.length > 128) {
    return 'Password is too long.';
  }
  return null;
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PROFANITY_LIST = [
  'fuck',
  'fucking',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dickhead',
  'slut',
  'whore',
];

export function filterProfanity(text: string): { cleaned: string; flagged: boolean } {
  let flagged = false;
  let cleaned = text;
  for (const word of PROFANITY_LIST) {
    const regex = new RegExp(`\\b(${word})\\b`, 'gi');
    if (regex.test(cleaned)) {
      flagged = true;
      cleaned = cleaned.replace(regex, (m) => m[0] + '*'.repeat(Math.max(2, m.length - 1)));
    }
  }
  return { cleaned, flagged };
}

export function extractSafeLinkPreview(
  text: string
): { url: string; host: string; title: string } | null {
  const match = text.match(/https?:\/\/[^\s<>()]+/i);
  if (!match) return null;
  try {
    const parsed = new URL(match[0]);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.replace(/^www\./, '');
    const pathSegment = parsed.pathname.split('/').filter(Boolean).pop();
    const title = pathSegment
      ? decodeURIComponent(pathSegment).replace(/[-_]+/g, ' ').slice(0, 64)
      : `Link on ${host}`;
    return { url: parsed.toString(), host, title };
  } catch {
    return null;
  }
}

export function sanitizeExternalUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function checkSlidingWindowRateLimit(
  timestamps: number[],
  nowMs: number,
  maxCount: number,
  windowMs: number
): { allowed: boolean; nextTimestamps: number[]; retryAfterSec: number } {
  const fresh = timestamps.filter((t) => nowMs - t < windowMs);
  if (fresh.length >= maxCount) {
    const oldest = fresh[0];
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (nowMs - oldest)) / 1000));
    return { allowed: false, nextTimestamps: fresh, retryAfterSec };
  }
  return { allowed: true, nextTimestamps: [...fresh, nowMs], retryAfterSec: 0 };
}

export function canEditMessage(createdAtIso: string, nowMs: number): boolean {
  const created = Date.parse(createdAtIso);
  if (Number.isNaN(created)) return false;
  return nowMs - created <= EDIT_WINDOW_MS;
}

export function calculateDialCellsLit(value: number, target: number): number {
  const diff = Math.abs(value - target);
  if (diff <= LIGHTHOUSE_TOLERANCE) return 5;
  if (diff <= 14) return 4;
  if (diff <= 26) return 3;
  if (diff <= 40) return 2;
  if (diff <= 56) return 1;
  return 0;
}

export function isLighthouseSolved(
  dials: Record<LighthouseDialKey, number>,
  targets: Record<LighthouseDialKey, number>
): boolean {
  return LIGHTHOUSE_DIALS.every((key) => Math.abs(dials[key] - targets[key]) <= LIGHTHOUSE_TOLERANCE);
}

const DIAL_LABELS: Record<LighthouseDialKey, string> = {
  lamp: 'Lamp',
  tide: 'Tide',
  wind: 'Wind',
  fog: 'Fog',
};

export function generateLighthouseClue(dial: LighthouseDialKey, target: number): string {
  const label = DIAL_LABELS[dial];
  // Never output the exact target number; round to nearest 10% bucket (or qualitative band if exact multiple of 10)
  let approx = Math.round(target / 10) * 10;
  if (approx === target) {
    approx = target >= 50 ? Math.max(10, target - 5) : Math.min(90, target + 5);
  }
  const roundedBucket = Math.min(90, Math.max(10, Math.round(approx / 5) * 5));
  const safeApprox = roundedBucket === target ? (target >= 50 ? target - 5 : target + 5) : roundedBucket;

  if (target < 25) {
    return `${label} should stay soft and low, near ${safeApprox}% of the dial.`;
  }
  if (target < 45) {
    return `${label} should feel gentle and steady, around ${safeApprox}% of the dial.`;
  }
  if (target < 65) {
    return `${label} should sit balanced near the middle, roughly ${safeApprox}% of the dial.`;
  }
  if (target < 80) {
    return `${label} should feel strong, around ${safeApprox}% of the dial.`;
  }
  return `${label} should burn bright and high, close to ${safeApprox}% of the dial.`;
}

export function projectLighthouseForUser(
  state: LighthouseServerState,
  userId: string,
  partnerName: string
): LighthouseClientView {
  const role: 'dials' | 'clues' = state.dialsRoleUserId === userId ? 'dials' : 'clues';
  const cellsLit: Record<LighthouseDialKey, number> = {
    lamp: calculateDialCellsLit(state.dials.lamp, state.targets.lamp),
    tide: calculateDialCellsLit(state.dials.tide, state.targets.tide),
    wind: calculateDialCellsLit(state.dials.wind, state.targets.wind),
    fog: calculateDialCellsLit(state.dials.fog, state.targets.fog),
  };

  const myReflectionAnswer = state.reflectionAnswers[userId] ?? null;
  const partnerId = role === 'dials' ? state.cluesRoleUserId : state.dialsRoleUserId;
  const partnerRawAnswer = state.reflectionAnswers[partnerId] ?? null;
  const bothAnswered = Boolean(myReflectionAnswer && partnerRawAnswer);

  // Strict secret-hiding: NEVER include targets; NEVER include clues for Player One (dials role)
  return {
    roundNumber: state.roundNumber,
    role,
    partnerName,
    dials: { ...state.dials },
    cellsLit,
    clues: role === 'clues' ? { ...state.clues } : null,
    solved: state.solved,
    solvedAt: state.solvedAt,
    progressionLog: state.progressionLog.slice(-20),
    reflectionQuestion: state.solved ? state.reflectionQuestion : null,
    myReflectionAnswer,
    partnerHasAnswered: Boolean(partnerRawAnswer),
    partnerReflectionAnswer: bothAnswered ? partnerRawAnswer : null,
    reflectionSavedMemoryId: state.reflectionSavedMemoryId,
  };
}

export function formatCrossDisciplinaryPrompt(
  template: string,
  professionA: string,
  professionB: string
): string {
  const p1 = (professionA || 'dreamer').trim().toLowerCase();
  const p2 = (professionB || 'creator').trim().toLowerCase();
  return template.replace(/\{p1\}/g, p1).replace(/\{p2\}/g, p2);
}

export function selectNextCrossDisciplinaryPrompt(
  bank: QuestionBankItem[],
  usedPromptIds: string[],
  professionA: string,
  professionB: string,
  difficultyFilter?: string
): { prompt: QuestionBankItem; formatted: string } {
  const usedSet = new Set(usedPromptIds);
  const active = bank.filter(
    (q) =>
      q.category === 'cross_disciplinary' &&
      !q.retired &&
      (!difficultyFilter || difficultyFilter === 'All' || q.difficulty === difficultyFilter)
  );
  const unused = active.filter((q) => !usedSet.has(q.id));
  const pool = unused.length > 0 ? unused : active;

  const pA = professionA.trim().toLowerCase();
  const pB = professionB.trim().toLowerCase();

  // Prioritize profession-pair matched questions first
  const matched = pool.find((q) => {
    if (!q.professionPair) return false;
    const [a, b] = q.professionPair;
    return (pA.includes(a) && pB.includes(b)) || (pA.includes(b) && pB.includes(a));
  });

  const chosen = matched ?? pool[0] ?? bank[0];
  return {
    prompt: chosen,
    formatted: formatCrossDisciplinaryPrompt(chosen.text, professionA, professionB),
  };
}

export function projectTruthOrDareForUser(
  state: TruthOrDareState,
  userId: string,
  namesById: Record<string, string>,
  bank: QuestionBankItem[]
): TruthOrDareClientView {
  const myRole: 'answerer' | 'asker' = state.answererUserId === userId ? 'answerer' : 'asker';

  let promptChoices: Array<{ id: string; text: string }> | null = null;
  // Strictly ONLY the asker sees the list of 10 unused prompts
  if (myRole === 'asker' && state.choice && !state.selectedPromptText) {
    const category =
      state.mode === 'sweet'
        ? state.choice === 'truth'
          ? 'tod_sweet_truth'
          : 'tod_sweet_dare'
        : state.choice === 'truth'
          ? 'tod_flirty_truth'
          : 'tod_flirty_dare';
    const used = new Set(state.usedPromptIds);
    const available = bank.filter((q) => q.category === category && !q.retired && !used.has(q.id));
    promptChoices = available.slice(0, 10).map((q) => ({ id: q.id, text: q.text }));
  }

  return {
    roundNumber: state.roundNumber,
    mode: state.mode,
    myRole,
    answererName: namesById[state.answererUserId] ?? 'Partner',
    askerName: namesById[state.askerUserId] ?? 'Partner',
    choice: state.choice,
    promptChoices,
    selectedPromptText: state.selectedPromptText,
    answerText: state.revealed || myRole === 'answerer' ? state.answerText : null,
    didIt: state.didIt,
    revealed: state.revealed,
    savedMemoryId: state.savedMemoryId,
  };
}

export function getHeartSyncResultMessage(score: number, total: number): string {
  if (score === total) return 'Twinlight telepathy — your hearts beat on the exact same wavelength.';
  if (score >= Math.ceil(total * 0.8)) return 'Luminous resonance — you know each other down to the quiet details.';
  if (score >= Math.ceil(total * 0.5)) return 'Warm harmony — delightfully close, with just enough surprise to keep sparking.';
  return 'Playful contrast — opposites attract, and tonight gave you new sparks to discover.';
}

export function projectHeartSyncForUser(
  state: HeartSyncState,
  userId: string,
  partnerId: string
): HeartSyncClientView {
  return {
    gameId: state.gameId,
    currentRound: state.currentRound,
    totalRounds: state.rounds.length,
    score: state.score,
    finished: state.finished,
    resultMessage: state.finished ? getHeartSyncResultMessage(state.score, state.rounds.length) : null,
    rounds: state.rounds.map((r) => ({
      promptId: r.promptId,
      question: r.question,
      options: r.options,
      myPick: r.picks[userId] !== undefined ? r.picks[userId] : null,
      partnerPicked: r.picks[partnerId] !== undefined,
      // Strict secret-hiding: partner's pick is NEVER sent until revealed
      partnerPick: r.revealed && r.picks[partnerId] !== undefined ? r.picks[partnerId] : null,
      revealed: r.revealed,
      matched: r.matched,
    })),
  };
}

export function projectLoveNotesForUser(
  state: LoveNotesState,
  userId: string,
  partnerId: string
): LoveNotesClientView {
  return {
    gameId: state.gameId,
    currentRound: state.currentRound,
    totalRounds: state.rounds.length,
    finished: state.finished,
    rounds: state.rounds.map((r) => ({
      promptId: r.promptId,
      stem: r.stem,
      myNote: r.notes[userId] ?? null,
      partnerWrote: Boolean(r.notes[partnerId]),
      // Strict secret-hiding: partner's note stays hidden until both lock in
      partnerNote: r.revealed ? (r.notes[partnerId] ?? null) : null,
      revealed: r.revealed,
    })),
  };
}

export function projectArenaForUser(
  match: ArenaMatchServer,
  userId: string,
  userCoupleId: string | null,
  nowMs: number
): ArenaMatchClientView {
  const amISpectator = match.spectatorUserIds.includes(userId) || !match.teams.some((t) => t.coupleId === userCoupleId);
  const current = match.rounds[match.currentRound] ?? null;

  let secondsElapsedInRound = 0;
  let canForceContinue = false;
  let roundView: ArenaMatchClientView['round'] = null;

  if (current) {
    secondsElapsedInRound = Math.max(0, Math.floor((nowMs - Date.parse(current.startedAt)) / 1000));
    canForceContinue = !current.revealed && secondsElapsedInRound >= ARENA_TIMEOUT_SEC;

    let myRoleInKnowMe: 'subject' | 'guesser' | null = null;
    if (match.gameType === 'know_me' && userCoupleId && current.subjectByTeam?.[userCoupleId]) {
      myRoleInKnowMe = current.subjectByTeam[userCoupleId] === userId ? 'subject' : 'guesser';
    }

    roundView = {
      index: current.index,
      question: current.question,
      options: current.options,
      correctOptionIndex: current.revealed && current.correctOptionIndex !== undefined ? current.correctOptionIndex : null,
      myRoleInKnowMe,
      myPick: current.picks[userId] !== undefined ? current.picks[userId] : null,
      lockedPlayerIds: Object.keys(current.picks),
      // Strict secret-hiding: everyone's picks remain hidden until revealed
      picks: current.revealed ? { ...current.picks } : null,
      revealed: current.revealed,
      pointsAwarded: current.revealed ? { ...current.pointsAwarded } : {},
    };
  }

  return {
    id: match.id,
    code: match.code,
    hostCoupleId: match.hostCoupleId,
    gameType: match.gameType,
    isPublic: match.isPublic,
    status: match.status,
    teams: match.teams.map((t) => ({ ...t })),
    spectatorCount: match.spectatorUserIds.length,
    amISpectator,
    myCoupleId: userCoupleId,
    currentRound: match.currentRound,
    totalRounds: match.rounds.length,
    canForceContinue,
    secondsElapsedInRound,
    round: roundView,
  };
}

export function calculateAnniversaryStats(
  startDateIso: string | null,
  nowDate: Date = new Date()
): { daysTogether: number; yearsCompleted: number; daysUntilNextAnniversary: number } | null {
  if (!startDateIso) return null;
  const parts = startDateIso.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return null;
  const [y, m, d] = parts;
  const startUtc = Date.UTC(y, m - 1, d);
  const todayUtc = Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate());
  if (todayUtc < startUtc) {
    return { daysTogether: 0, yearsCompleted: 0, daysUntilNextAnniversary: Math.ceil((startUtc - todayUtc) / 86_400_000) };
  }
  const daysTogether = Math.floor((todayUtc - startUtc) / 86_400_000);
  let yearsCompleted = nowDate.getUTCFullYear() - y;
  const thisYearAnniv = Date.UTC(nowDate.getUTCFullYear(), m - 1, d);
  let nextAnniv = thisYearAnniv;
  if (todayUtc < thisYearAnniv) {
    yearsCompleted = Math.max(0, yearsCompleted - 1);
  } else if (todayUtc > thisYearAnniv) {
    nextAnniv = Date.UTC(nowDate.getUTCFullYear() + 1, m - 1, d);
  }
  const daysUntilNextAnniversary = Math.ceil((nextAnniv - todayUtc) / 86_400_000);
  return { daysTogether, yearsCompleted, daysUntilNextAnniversary };
}
