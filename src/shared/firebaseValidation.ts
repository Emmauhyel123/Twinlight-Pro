export const FB_ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const FB_USERNAME_PATTERN = /^[a-zA-Z0-9_]*$/;
export const FB_DATE_PATTERN = /^(|[0-9]{4}-[0-9]{2}-[0-9]{2})$/;
export const FB_EMAIL_PATTERN = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const FB_LIMITS = {
  idMin: 1,
  idMax: 128,
  displayNameMin: 1,
  displayNameMax: 60,
  petNameMax: 40,
  professionMax: 60,
  moodMax: 140,
  usernameMax: 20,
  emailMin: 3,
  emailMax: 254,
  dateMax: 10,
  promptMin: 1,
  promptMax: 240,
  entryTextMin: 1,
  entryTextMax: 2000,
  authorNameMin: 1,
  authorNameMax: 60,
  partnerNoteMax: 2000,
  partnerNameMax: 60,
  modeMax: 32,
} as const;

export const FB_THEMES = ['dark', 'light'] as const;
export const FB_LANGUAGES = ['en', 'fr', 'es'] as const;
export const FB_MEMORY_SOURCES = ['lighthouse', 'truth_or_dare', 'love_notes', 'milestone'] as const;

export type FbTheme = (typeof FB_THEMES)[number];
export type FbLanguage = (typeof FB_LANGUAGES)[number];
export type FbMemorySource = (typeof FB_MEMORY_SOURCES)[number];

export function sanitizeBounded(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export function isValidFirestoreId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= FB_ID_PATTERN.source.length * 0 + FB_LIMITS.idMin &&
    id.length <= FB_LIMITS.idMax &&
    FB_ID_PATTERN.test(id)
  );
}

export interface ValidationResult {
  valid: boolean;
  reason?: string;
}

export function validateUserProfilePayload(
  authUid: string,
  payload: Record<string, unknown>,
  options?: { emailVerified?: boolean }
): ValidationResult {
  if (options && options.emailVerified === false) {
    return { valid: false, reason: 'Email must be verified.' };
  }
  const required = ['uid', 'displayName', 'petName', 'profession', 'mood', 'createdAt', 'updatedAt'];
  const allowed = new Set([...required, 'twinlightUsername']);
  for (const key of required) {
    if (!(key in payload)) return { valid: false, reason: `Missing required key: ${key}` };
  }
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) return { valid: false, reason: `Disallowed key: ${key}` };
  }
  if (typeof payload.uid !== 'string' || !isValidFirestoreId(payload.uid) || payload.uid !== authUid) {
    return { valid: false, reason: 'UID mismatch or invalid ID.' };
  }
  if (
    typeof payload.displayName !== 'string' ||
    payload.displayName.length < FB_LIMITS.displayNameMin ||
    payload.displayName.length > FB_LIMITS.displayNameMax
  ) {
    return { valid: false, reason: 'Invalid displayName length.' };
  }
  if (typeof payload.petName !== 'string' || payload.petName.length > FB_LIMITS.petNameMax) {
    return { valid: false, reason: 'Invalid petName length.' };
  }
  if (typeof payload.profession !== 'string' || payload.profession.length > FB_LIMITS.professionMax) {
    return { valid: false, reason: 'Invalid profession length.' };
  }
  if (typeof payload.mood !== 'string' || payload.mood.length > FB_LIMITS.moodMax) {
    return { valid: false, reason: 'Invalid mood length.' };
  }
  if ('twinlightUsername' in payload) {
    if (
      typeof payload.twinlightUsername !== 'string' ||
      payload.twinlightUsername.length > FB_LIMITS.usernameMax ||
      !FB_USERNAME_PATTERN.test(payload.twinlightUsername)
    ) {
      return { valid: false, reason: 'Invalid twinlightUsername.' };
    }
  }
  if (payload.createdAt !== '__SERVER_TIME__' || payload.updatedAt !== '__SERVER_TIME__') {
    return { valid: false, reason: 'Timestamps must equal request.time.' };
  }
  return { valid: true };
}

export function validatePrivateInfoPayload(
  authUid: string,
  payload: Record<string, unknown>,
  options?: { tokenEmail?: string }
): ValidationResult {
  const required = ['uid', 'email', 'updatedAt'];
  const allowed = new Set(required);
  for (const key of required) {
    if (!(key in payload)) return { valid: false, reason: `Missing required key: ${key}` };
  }
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) return { valid: false, reason: `Disallowed key: ${key}` };
  }
  if (typeof payload.uid !== 'string' || !isValidFirestoreId(payload.uid) || payload.uid !== authUid) {
    return { valid: false, reason: 'UID mismatch.' };
  }
  if (
    typeof payload.email !== 'string' ||
    payload.email.length < FB_LIMITS.emailMin ||
    payload.email.length > FB_LIMITS.emailMax ||
    !FB_EMAIL_PATTERN.test(payload.email)
  ) {
    return { valid: false, reason: 'Invalid email format or length.' };
  }
  if (options?.tokenEmail !== undefined && payload.email !== options.tokenEmail) {
    return { valid: false, reason: 'Email must match verified auth token.' };
  }
  if (payload.updatedAt !== '__SERVER_TIME__') {
    return { valid: false, reason: 'updatedAt must equal request.time.' };
  }
  return { valid: true };
}

export function validatePreferencesPayload(
  authUid: string,
  payload: Record<string, unknown>
): ValidationResult {
  const required = ['uid', 'theme', 'language', 'relationshipStartDate', 'updatedAt'];
  const allowed = new Set(required);
  for (const key of required) {
    if (!(key in payload)) return { valid: false, reason: `Missing required key: ${key}` };
  }
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) return { valid: false, reason: `Disallowed key: ${key}` };
  }
  if (typeof payload.uid !== 'string' || !isValidFirestoreId(payload.uid) || payload.uid !== authUid) {
    return { valid: false, reason: 'UID mismatch.' };
  }
  if (!FB_THEMES.includes(payload.theme as FbTheme)) {
    return { valid: false, reason: 'Invalid theme enum.' };
  }
  if (!FB_LANGUAGES.includes(payload.language as FbLanguage)) {
    return { valid: false, reason: 'Invalid language enum.' };
  }
  if (
    typeof payload.relationshipStartDate !== 'string' ||
    payload.relationshipStartDate.length > FB_LIMITS.dateMax ||
    !FB_DATE_PATTERN.test(payload.relationshipStartDate)
  ) {
    return { valid: false, reason: 'Invalid relationshipStartDate.' };
  }
  if (payload.updatedAt !== '__SERVER_TIME__') {
    return { valid: false, reason: 'updatedAt must equal request.time.' };
  }
  return { valid: true };
}

export function validateMemoryPayload(
  authUid: string,
  memoryId: string,
  payload: Record<string, unknown>
): ValidationResult {
  if (!isValidFirestoreId(memoryId)) {
    return { valid: false, reason: 'Poisoned memory document ID.' };
  }
  const required = ['uid', 'source', 'prompt', 'entryText', 'authorName', 'locked', 'createdAt', 'updatedAt'];
  const allowed = new Set([...required, 'partnerNote', 'partnerName', 'mode']);
  for (const key of required) {
    if (!(key in payload)) return { valid: false, reason: `Missing required key: ${key}` };
  }
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) return { valid: false, reason: `Disallowed key: ${key}` };
  }
  if (typeof payload.uid !== 'string' || !isValidFirestoreId(payload.uid) || payload.uid !== authUid) {
    return { valid: false, reason: 'UID mismatch.' };
  }
  if (!FB_MEMORY_SOURCES.includes(payload.source as FbMemorySource)) {
    return { valid: false, reason: 'Invalid memory source.' };
  }
  if (
    typeof payload.prompt !== 'string' ||
    payload.prompt.length < FB_LIMITS.promptMin ||
    payload.prompt.length > FB_LIMITS.promptMax
  ) {
    return { valid: false, reason: 'Invalid prompt length.' };
  }
  if (
    typeof payload.entryText !== 'string' ||
    payload.entryText.length < FB_LIMITS.entryTextMin ||
    payload.entryText.length > FB_LIMITS.entryTextMax
  ) {
    return { valid: false, reason: 'Invalid entryText length.' };
  }
  if (
    typeof payload.authorName !== 'string' ||
    payload.authorName.length < FB_LIMITS.authorNameMin ||
    payload.authorName.length > FB_LIMITS.authorNameMax
  ) {
    return { valid: false, reason: 'Invalid authorName length.' };
  }
  if ('partnerNote' in payload && (typeof payload.partnerNote !== 'string' || payload.partnerNote.length > FB_LIMITS.partnerNoteMax)) {
    return { valid: false, reason: 'Invalid partnerNote.' };
  }
  if ('partnerName' in payload && (typeof payload.partnerName !== 'string' || payload.partnerName.length > FB_LIMITS.partnerNameMax)) {
    return { valid: false, reason: 'Invalid partnerName.' };
  }
  if ('mode' in payload && (typeof payload.mode !== 'string' || payload.mode.length > FB_LIMITS.modeMax)) {
    return { valid: false, reason: 'Invalid mode.' };
  }
  if (payload.locked !== false) {
    return { valid: false, reason: 'Memory must be created unlocked (locked: false).' };
  }
  if (payload.createdAt !== '__SERVER_TIME__' || payload.updatedAt !== '__SERVER_TIME__') {
    return { valid: false, reason: 'Timestamps must equal request.time.' };
  }
  return { valid: true };
}

export function validateMemoryUpdateGuard(
  authUid: string,
  existing: { uid: string; locked: boolean },
  incomingUid: string,
  changedKeys: string[]
): ValidationResult {
  if (existing.uid !== authUid) {
    return { valid: false, reason: 'Cross-tenant write denied.' };
  }
  if (incomingUid !== existing.uid) {
    return { valid: false, reason: 'Immutable uid cannot change.' };
  }
  if (existing.locked) {
    return { valid: false, reason: 'Terminal state locked.' };
  }
  const allowedKeys = new Set(['prompt', 'entryText', 'partnerNote', 'partnerName', 'mode', 'locked', 'updatedAt']);
  for (const k of changedKeys) {
    if (!allowedKeys.has(k)) {
      return { valid: false, reason: `Immutable or shadow key rejected: ${k}` };
    }
  }
  return { valid: true };
}
