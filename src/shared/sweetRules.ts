import type {
  BucketCategory,
  CouponStatus,
  LoveJarCategory,
  QuickChoiceRoundState,
  TimeCapsuleItem,
} from './types.ts';

export interface NextMilestoneInfo {
  label: string;
  targetDays: number;
  daysLeft: number;
  daysTogether: number;
  progressPct: number;
}

const STANDARD_DAY_MILESTONES = [7, 14, 30, 50, 100, 150, 200, 250, 300, 365, 500, 730, 1000, 1500, 2000, 3650];

export function getNextLoveMilestone(
  relationshipStartDate: string | null | undefined,
  nowMs = Date.now()
): NextMilestoneInfo | null {
  if (!relationshipStartDate || !/^\d{4}-\d{2}-\d{2}$/.test(relationshipStartDate)) {
    return null;
  }
  const start = Date.parse(`${relationshipStartDate}T00:00:00Z`);
  if (!Number.isFinite(start)) return null;
  const daysTogether = Math.max(0, Math.floor((nowMs - start) / 86_400_000));

  let targetDays = STANDARD_DAY_MILESTONES.find((m) => m > daysTogether);
  let prevTarget = 0;
  if (targetDays !== undefined) {
    const idx = STANDARD_DAY_MILESTONES.indexOf(targetDays);
    prevTarget = idx > 0 ? STANDARD_DAY_MILESTONES[idx - 1] : 0;
  } else {
    targetDays = (Math.floor(daysTogether / 365) + 1) * 365;
    prevTarget = Math.floor(daysTogether / 365) * 365;
  }

  const daysLeft = Math.max(0, targetDays - daysTogether);
  const span = Math.max(1, targetDays - prevTarget);
  const progressPct = Math.max(0, Math.min(100, Math.round(((daysTogether - prevTarget) / span) * 100)));

  const label =
    targetDays % 365 === 0
      ? `${targetDays / 365}-Year Anniversary`
      : `${targetDays} Days Together`;

  return { label, targetDays, daysLeft, daysTogether, progressPct };
}

export function isCapsuleUnlocked(capsule: Pick<TimeCapsuleItem, 'unlockAt' | 'openWhen'>, nowMs = Date.now()): boolean {
  if (capsule.openWhen) return true;
  if (!capsule.unlockAt) return true;
  const target = Date.parse(capsule.unlockAt);
  if (!Number.isFinite(target)) return true;
  return target <= nowMs;
}

export function pickRandomIndex(length: number, avoidIndex = -1, randomFn: () => number = Math.random): number {
  if (length <= 0) return -1;
  if (length === 1) return 0;
  let idx = Math.floor(randomFn() * length);
  if (idx >= length) idx = length - 1;
  if (idx === avoidIndex) {
    idx = (idx + 1) % length;
  }
  return idx;
}

export function computeWheelSpin(
  sliceCount: number,
  targetIndex: number,
  currentRotationDeg: number,
  fullTurns = 5
): { nextRotationDeg: number; selectedIndex: number } {
  if (sliceCount <= 0) {
    return { nextRotationDeg: currentRotationDeg, selectedIndex: -1 };
  }
  const safeIndex = ((targetIndex % sliceCount) + sliceCount) % sliceCount;
  const sliceAngle = 360 / sliceCount;
  // Pointer sits at 0deg (top). Slice i spans [i*sliceAngle, (i+1)*sliceAngle].
  // Center of slice i must land at 0deg mod 360 -> rotation = 360 - centerAngle.
  const centerAngle = safeIndex * sliceAngle + sliceAngle / 2;
  const targetMod = (360 - (centerAngle % 360)) % 360;
  const currentMod = ((currentRotationDeg % 360) + 360) % 360;
  const delta = (targetMod - currentMod + 360) % 360;
  const nextRotationDeg = currentRotationDeg + fullTurns * 360 + delta;
  return { nextRotationDeg, selectedIndex: safeIndex };
}

export function validateJarNoteInput(text: string, category: string): {
  error: string | null;
  cleanText: string;
  cleanCategory: LoveJarCategory;
} {
  const allowed: LoveJarCategory[] = ['sweet', 'memory', 'promise', 'spicy', 'gratitude'];
  const cleanText = String(text ?? '').trim().slice(0, 420);
  if (cleanText.length < 3) {
    return { error: 'Write at least a few words for the Love Jar.', cleanText: '', cleanCategory: 'sweet' };
  }
  const cleanCategory = allowed.includes(category as LoveJarCategory)
    ? (category as LoveJarCategory)
    : 'sweet';
  return { error: null, cleanText, cleanCategory };
}

export function validateCouponInput(title: string, description: string): {
  error: string | null;
  cleanTitle: string;
  cleanDescription: string;
} {
  const cleanTitle = String(title ?? '').trim().slice(0, 80);
  const cleanDescription = String(description ?? '').trim().slice(0, 260);
  if (cleanTitle.length < 3) {
    return { error: 'Give your love coupon a sweet title.', cleanTitle: '', cleanDescription: '' };
  }
  return { error: null, cleanTitle, cleanDescription };
}

export function nextCouponStatus(
  current: CouponStatus,
  action: 'redeem' | 'fulfill' | 'restore',
  isCreator: boolean
): { next: CouponStatus | null; error: string | null } {
  if (action === 'redeem') {
    if (isCreator) return { next: null, error: 'Only your partner can redeem a coupon you gifted.' };
    if (current !== 'available') return { next: null, error: 'This coupon has already been redeemed.' };
    return { next: 'redeemed', error: null };
  }
  if (action === 'fulfill') {
    if (!isCreator) return { next: null, error: 'Only the giver can mark this coupon fulfilled.' };
    if (current !== 'redeemed') return { next: null, error: 'Redeem the coupon first before fulfilling.' };
    return { next: 'fulfilled', error: null };
  }
  if (action === 'restore') {
    if (!isCreator) return { next: null, error: 'Only the giver can restore this coupon.' };
    return { next: 'available', error: null };
  }
  return { next: null, error: 'Unknown coupon action.' };
}

export function validateBucketInput(title: string, category: string, note = ''): {
  error: string | null;
  cleanTitle: string;
  cleanCategory: BucketCategory;
  cleanNote: string;
} {
  const allowed: BucketCategory[] = ['date', 'travel', 'cozy', 'milestone'];
  const cleanTitle = String(title ?? '').trim().slice(0, 100);
  const cleanNote = String(note ?? '').trim().slice(0, 240);
  if (cleanTitle.length < 2) {
    return { error: 'Add a title for your bucket list dream.', cleanTitle: '', cleanCategory: 'date', cleanNote: '' };
  }
  const cleanCategory = allowed.includes(category as BucketCategory)
    ? (category as BucketCategory)
    : 'date';
  return { error: null, cleanTitle, cleanCategory, cleanNote };
}

export function validateCapsuleInput(
  title: string,
  body: string,
  unlockAt?: string | null,
  openWhen?: string | null
): {
  error: string | null;
  cleanTitle: string;
  cleanBody: string;
  cleanUnlockAt: string | null;
  cleanOpenWhen: string | null;
} {
  const cleanTitle = String(title ?? '').trim().slice(0, 90);
  const cleanBody = String(body ?? '').trim().slice(0, 2400);
  const cleanOpenWhen = typeof openWhen === 'string' && openWhen.trim() ? openWhen.trim().slice(0, 80) : null;
  const cleanUnlockAt =
    !cleanOpenWhen && typeof unlockAt === 'string' && unlockAt.trim() && /^\d{4}-\d{2}-\d{2}/.test(unlockAt.trim())
      ? new Date(unlockAt.trim().length === 10 ? `${unlockAt.trim()}T00:00:00Z` : unlockAt.trim()).toISOString()
      : null;

  if (cleanTitle.length < 2) {
    return { error: 'Give your time capsule letter a title.', cleanTitle: '', cleanBody: '', cleanUnlockAt: null, cleanOpenWhen: null };
  }
  if (cleanBody.length < 5) {
    return { error: 'Write at least a sentence inside your letter.', cleanTitle: '', cleanBody: '', cleanUnlockAt: null, cleanOpenWhen: null };
  }
  if (!cleanOpenWhen && !cleanUnlockAt) {
    return { error: 'Pick an unlock date or an "Open when…" label.', cleanTitle: '', cleanBody: '', cleanUnlockAt: null, cleanOpenWhen: null };
  }
  return { error: null, cleanTitle, cleanBody, cleanUnlockAt, cleanOpenWhen };
}

export function projectQuickChoiceForUser(
  state: QuickChoiceRoundState,
  userId: string,
  partnerId: string
) {
  const myPick = state.picks[userId] ?? null;
  const partnerPicked = state.picks[partnerId] !== undefined;
  return {
    gameKey: state.gameKey,
    roundIndex: state.roundIndex,
    totalMatches: state.totalMatches,
    totalPlayed: state.totalPlayed,
    prompt: state.prompt,
    optionA: state.optionA,
    optionB: state.optionB,
    myPick,
    partnerPicked,
    partnerPick: state.revealed ? (state.picks[partnerId] ?? null) : null,
    revealed: state.revealed,
    matched: state.matched,
  };
}
