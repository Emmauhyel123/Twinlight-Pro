import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  FB_LIMITS,
  FB_USERNAME_PATTERN,
  isValidFirestoreId,
  sanitizeBounded,
  type FbLanguage,
  type FbMemorySource,
  type FbTheme,
} from '../shared/firebaseValidation';

export const MEMORIES_PAGE_SIZE = 20;
const MAX_BATCH_WRITES = 450;

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  petName: string;
  profession: string;
  mood: string;
  twinlightUsername?: string;
}

export interface CloudUserPreferences {
  theme: FbTheme;
  language: FbLanguage;
  relationshipStartDate: string;
}

export interface CloudMemoryDoc {
  id: string;
  uid: string;
  source: FbMemorySource;
  prompt: string;
  entryText: string;
  authorName: string;
  partnerNote?: string;
  partnerName?: string;
  mode?: string;
  locked: boolean;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface CloudMemoryInput {
  id: string;
  source: FbMemorySource;
  prompt: string;
  entryText: string;
  authorName: string;
  partnerNote?: string;
  partnerName?: string;
  mode?: string;
}

export interface CloudMemoriesPage {
  items: CloudMemoryDoc[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

// Track initialized user docs per session to avoid repeating parent getDoc reads before every write.
const initializedProfiles = new Set<string>();
const initializedPrefs = new Set<string>();

export function clearFirebaseSessionCache(uid?: string): void {
  if (uid) {
    initializedProfiles.delete(uid);
    initializedPrefs.delete(uid);
  } else {
    initializedProfiles.clear();
    initializedPrefs.clear();
  }
}

function toMillis(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function cleanDate(dateStr: string): string {
  const trimmed = dateStr.trim();
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(trimmed) ? trimmed : '';
}

function cleanUsername(val?: string): string {
  if (!val) return '';
  const trimmed = val.trim().slice(0, FB_LIMITS.usernameMax);
  return FB_USERNAME_PATTERN.test(trimmed) ? trimmed : '';
}

function buildProfileFields(profile: Omit<CloudUserProfile, 'uid'>): Record<string, unknown> {
  const fields: Record<string, unknown> = {
    displayName: sanitizeBounded(profile.displayName, FB_LIMITS.displayNameMax) || 'Partner',
    petName: sanitizeBounded(profile.petName, FB_LIMITS.petNameMax),
    profession: sanitizeBounded(profile.profession, FB_LIMITS.professionMax),
    mood: sanitizeBounded(profile.mood, FB_LIMITS.moodMax),
  };
  const uname = cleanUsername(profile.twinlightUsername);
  if (uname) fields.twinlightUsername = uname;
  return fields;
}

function buildPrefsFields(prefs: CloudUserPreferences): CloudUserPreferences {
  return {
    theme: prefs.theme === 'light' ? 'light' : 'dark',
    language: prefs.language === 'fr' || prefs.language === 'es' ? prefs.language : 'en',
    relationshipStartDate: cleanDate(prefs.relationshipStartDate),
  };
}

function buildMemoryCreatePayload(uid: string, input: CloudMemoryInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    uid,
    source: input.source,
    prompt: sanitizeBounded(input.prompt, FB_LIMITS.promptMax) || 'Shared memory',
    entryText: sanitizeBounded(input.entryText, FB_LIMITS.entryTextMax) || 'Saved moment',
    authorName: sanitizeBounded(input.authorName, FB_LIMITS.authorNameMax) || 'Partner',
    locked: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.partnerNote) {
    payload.partnerNote = sanitizeBounded(input.partnerNote, FB_LIMITS.partnerNoteMax);
  }
  if (input.partnerName) {
    payload.partnerName = sanitizeBounded(input.partnerName, FB_LIMITS.partnerNameMax);
  }
  if (input.mode) {
    payload.mode = sanitizeBounded(input.mode, FB_LIMITS.modeMax);
  }
  return payload;
}

function mapMemoryDoc(d: QueryDocumentSnapshot<DocumentData>, fallbackUid: string): CloudMemoryDoc {
  const data = d.data();
  return {
    id: d.id,
    uid: String(data.uid || fallbackUid),
    source: (data.source || 'milestone') as FbMemorySource,
    prompt: String(data.prompt || ''),
    entryText: String(data.entryText || ''),
    authorName: String(data.authorName || ''),
    partnerNote: typeof data.partnerNote === 'string' ? data.partnerNote : undefined,
    partnerName: typeof data.partnerName === 'string' ? data.partnerName : undefined,
    mode: typeof data.mode === 'string' ? data.mode : undefined,
    locked: Boolean(data.locked),
    createdAtMs: toMillis(data.createdAt),
    updatedAtMs: toMillis(data.updatedAt),
  };
}

/**
 * Ensures the user's parent profile, isolated private/info, and preferences/settings exist.
 * Caches initialization per session so repeated saves avoid redundant getDoc reads.
 */
export async function ensureFirebaseUserDocs(
  fbUser: User,
  defaults?: {
    displayName?: string;
    petName?: string;
    profession?: string;
    mood?: string;
    twinlightUsername?: string;
    theme?: FbTheme;
    language?: FbLanguage;
    relationshipStartDate?: string;
  }
): Promise<void> {
  const uid = fbUser.uid;
  if (!isValidFirestoreId(uid)) return;
  if (initializedProfiles.has(uid) && initializedPrefs.has(uid)) return;

  const profileRef = doc(db, 'users', uid);
  const infoRef = doc(db, 'users', uid, 'private', 'info');
  const prefsRef = doc(db, 'users', uid, 'preferences', 'settings');

  try {
    const existingProfile = await getDoc(profileRef);
    if (!existingProfile.exists()) {
      const batch = writeBatch(db);
      const profileFields = buildProfileFields({
        displayName: defaults?.displayName || fbUser.displayName || 'Twinlight Partner',
        petName: defaults?.petName || '',
        profession: defaults?.profession || '',
        mood: defaults?.mood || '',
        twinlightUsername: defaults?.twinlightUsername,
      });

      batch.set(profileRef, {
        uid,
        ...profileFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (fbUser.email) {
        batch.set(infoRef, {
          uid,
          email: sanitizeBounded(fbUser.email, FB_LIMITS.emailMax),
          updatedAt: serverTimestamp(),
        });
      }

      const initialPrefs = buildPrefsFields({
        theme: defaults?.theme === 'light' ? 'light' : 'dark',
        language: defaults?.language === 'fr' || defaults?.language === 'es' ? defaults.language : 'en',
        relationshipStartDate: defaults?.relationshipStartDate || '',
      });

      batch.set(prefsRef, {
        uid,
        ...initialPrefs,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      initializedProfiles.add(uid);
      initializedPrefs.add(uid);
      return;
    }

    initializedProfiles.add(uid);

    if (!initializedPrefs.has(uid)) {
      const prefsSnap = await getDoc(prefsRef);
      if (!prefsSnap.exists()) {
        const fallbackPrefs = buildPrefsFields({
          theme: defaults?.theme === 'light' ? 'light' : 'dark',
          language: defaults?.language === 'fr' || defaults?.language === 'es' ? defaults.language : 'en',
          relationshipStartDate: defaults?.relationshipStartDate || '',
        });
        await setDoc(prefsRef, {
          uid,
          ...fallbackPrefs,
          updatedAt: serverTimestamp(),
        });
      }
      initializedPrefs.add(uid);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

/**
 * Single-read preferences loader for "Load cloud settings" (no profile read, no writes).
 */
export async function loadCloudPreferences(uid: string): Promise<CloudUserPreferences | null> {
  if (!isValidFirestoreId(uid)) return null;
  const path = `users/${uid}/preferences/settings`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'preferences', 'settings'));
    if (!snap.exists()) return null;
    initializedPrefs.add(uid);
    const d = snap.data();
    return buildPrefsFields({
      theme: d.theme === 'light' ? 'light' : 'dark',
      language: d.language === 'fr' || d.language === 'es' ? d.language : 'en',
      relationshipStartDate: typeof d.relationshipStartDate === 'string' ? d.relationshipStartDate : '',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * Atomically syncs profile and preferences in a single writeBatch.
 * Creates all initial docs on first run without follow-up updates.
 */
export async function syncUserBundleToFirestore(
  fbUser: User,
  profile: Omit<CloudUserProfile, 'uid'>,
  prefs: CloudUserPreferences
): Promise<void> {
  const uid = fbUser.uid;
  if (!isValidFirestoreId(uid)) return;

  const profileRef = doc(db, 'users', uid);
  const infoRef = doc(db, 'users', uid, 'private', 'info');
  const prefsRef = doc(db, 'users', uid, 'preferences', 'settings');

  const profileFields = buildProfileFields(profile);
  const cleanPrefs = buildPrefsFields(prefs);

  try {
    if (!initializedProfiles.has(uid) || !initializedPrefs.has(uid)) {
      const existingProfile = await getDoc(profileRef);
      const batch = writeBatch(db);

      if (!existingProfile.exists()) {
        batch.set(profileRef, {
          uid,
          ...profileFields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        if (fbUser.email) {
          batch.set(infoRef, {
            uid,
            email: sanitizeBounded(fbUser.email, FB_LIMITS.emailMax),
            updatedAt: serverTimestamp(),
          });
        }
        batch.set(prefsRef, {
          uid,
          ...cleanPrefs,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();
        initializedProfiles.add(uid);
        initializedPrefs.add(uid);
        return;
      }

      initializedProfiles.add(uid);
      batch.update(profileRef, {
        ...profileFields,
        updatedAt: serverTimestamp(),
      });

      const prefsSnap = await getDoc(prefsRef);
      if (prefsSnap.exists()) {
        batch.update(prefsRef, {
          ...cleanPrefs,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(prefsRef, {
          uid,
          ...cleanPrefs,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      initializedPrefs.add(uid);
      return;
    }

    const batch = writeBatch(db);
    batch.update(profileRef, {
      ...profileFields,
      updatedAt: serverTimestamp(),
    });
    batch.update(prefsRef, {
      ...cleanPrefs,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function saveMemoryToFirestore(
  uid: string,
  input: CloudMemoryInput,
  options?: { isExisting?: boolean }
): Promise<CloudMemoryDoc> {
  const safeId = isValidFirestoreId(input.id) ? input.id : `mem-${Date.now()}`;
  const path = `users/${uid}/memories/${safeId}`;
  const now = Date.now();
  try {
    if (options?.isExisting) {
      // Never touch immutable uid, source, authorName, or createdAt on update.
      const patch: Record<string, unknown> = {
        prompt: sanitizeBounded(input.prompt, FB_LIMITS.promptMax) || 'Shared memory',
        entryText: sanitizeBounded(input.entryText, FB_LIMITS.entryTextMax) || 'Saved moment',
        updatedAt: serverTimestamp(),
      };
      if (input.partnerNote !== undefined) {
        patch.partnerNote = sanitizeBounded(input.partnerNote, FB_LIMITS.partnerNoteMax);
      }
      if (input.partnerName !== undefined) {
        patch.partnerName = sanitizeBounded(input.partnerName, FB_LIMITS.partnerNameMax);
      }
      if (input.mode !== undefined) {
        patch.mode = sanitizeBounded(input.mode, FB_LIMITS.modeMax);
      }
      await updateDoc(doc(db, 'users', uid, 'memories', safeId), patch);
    } else {
      await setDoc(doc(db, 'users', uid, 'memories', safeId), buildMemoryCreatePayload(uid, input));
    }
    return {
      id: safeId,
      uid,
      source: input.source,
      prompt: sanitizeBounded(input.prompt, FB_LIMITS.promptMax) || 'Shared memory',
      entryText: sanitizeBounded(input.entryText, FB_LIMITS.entryTextMax) || 'Saved moment',
      authorName: sanitizeBounded(input.authorName, FB_LIMITS.authorNameMax) || 'Partner',
      partnerNote: input.partnerNote ? sanitizeBounded(input.partnerNote, FB_LIMITS.partnerNoteMax) : undefined,
      partnerName: input.partnerName ? sanitizeBounded(input.partnerName, FB_LIMITS.partnerNameMax) : undefined,
      mode: input.mode ? sanitizeBounded(input.mode, FB_LIMITS.modeMax) : undefined,
      locked: false,
      createdAtMs: now,
      updatedAtMs: now,
    };
  } catch (error) {
    handleFirestoreError(error, options?.isExisting ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

/**
 * Atomically backs up multiple new memories in chunked writeBatches (<= 450 ops per commit).
 */
export async function saveMemoriesBatchToFirestore(
  uid: string,
  items: CloudMemoryInput[]
): Promise<CloudMemoryDoc[]> {
  if (!isValidFirestoreId(uid) || items.length === 0) return [];
  const saved: CloudMemoryDoc[] = [];
  const now = Date.now();
  try {
    for (let i = 0; i < items.length; i += MAX_BATCH_WRITES) {
      const chunk = items.slice(i, i + MAX_BATCH_WRITES);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const safeId = isValidFirestoreId(item.id) ? item.id : `mem-${now}-${saved.length}`;
        batch.set(doc(db, 'users', uid, 'memories', safeId), buildMemoryCreatePayload(uid, item));
        saved.push({
          id: safeId,
          uid,
          source: item.source,
          prompt: sanitizeBounded(item.prompt, FB_LIMITS.promptMax) || 'Shared memory',
          entryText: sanitizeBounded(item.entryText, FB_LIMITS.entryTextMax) || 'Saved moment',
          authorName: sanitizeBounded(item.authorName, FB_LIMITS.authorNameMax) || 'Partner',
          partnerNote: item.partnerNote ? sanitizeBounded(item.partnerNote, FB_LIMITS.partnerNoteMax) : undefined,
          partnerName: item.partnerName ? sanitizeBounded(item.partnerName, FB_LIMITS.partnerNameMax) : undefined,
          mode: item.mode ? sanitizeBounded(item.mode, FB_LIMITS.modeMax) : undefined,
          locked: false,
          createdAtMs: now,
          updatedAtMs: now,
        });
      }
      await batch.commit();
    }
    return saved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/memories`);
  }
}

export async function lockMemoryInFirestore(uid: string, memoryId: string): Promise<void> {
  const path = `users/${uid}/memories/${memoryId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'memories', memoryId), {
      locked: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemoryFromFirestore(uid: string, memoryId: string): Promise<void> {
  const path = `users/${uid}/memories/${memoryId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'memories', memoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Fetches one deterministically ordered page of cloud memories using cursor pagination.
 * Requires composite indexes defined in firestore.indexes.json.
 */
export async function fetchCloudMemoriesPage(
  uid: string,
  options?: {
    source?: FbMemorySource | 'all';
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }
): Promise<CloudMemoriesPage> {
  const path = `users/${uid}/memories`;
  const pageSize = Math.min(Math.max(options?.pageSize ?? MEMORIES_PAGE_SIZE, 1), 50);
  try {
    const constraints: QueryConstraint[] = [where('uid', '==', uid)];
    if (options?.source && options.source !== 'all') {
      constraints.push(where('source', '==', options.source));
    }
    constraints.push(orderBy('createdAt', 'desc'), orderBy(documentId(), 'desc'));
    if (options?.cursor) {
      constraints.push(startAfter(options.cursor));
    }
    constraints.push(limit(pageSize + 1));

    const snap = await getDocs(query(collection(db, 'users', uid, 'memories'), ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    const lastDoc = docs.length > 0 ? docs[docs.length - 1] : null;
    return {
      items: docs.map((d) => mapMemoryDoc(d, uid)),
      lastDoc,
      hasMore,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Uses Firestore server-side aggregation count instead of reading every document.
 */
export async function getCloudMemoryCount(
  uid: string,
  source?: FbMemorySource | 'all'
): Promise<number> {
  const path = `users/${uid}/memories`;
  try {
    const constraints: QueryConstraint[] = [where('uid', '==', uid)];
    if (source && source !== 'all') {
      constraints.push(where('source', '==', source));
    }
    const snap = await getCountFromServer(query(collection(db, 'users', uid, 'memories'), ...constraints));
    return snap.data().count;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
