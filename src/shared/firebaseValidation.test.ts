import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidFirestoreId,
  validateMemoryPayload,
  validateMemoryUpdateGuard,
  validatePreferencesPayload,
  validatePrivateInfoPayload,
  validateUserProfilePayload,
} from './firebaseValidation.ts';

const OWNER = 'owner_uid_01';

test('accepts valid Twinlight Firestore payloads', () => {
  const profileOk = validateUserProfilePayload(
    OWNER,
    {
      uid: OWNER,
      displayName: 'Maya',
      petName: 'Star',
      profession: 'Nurse',
      mood: 'Peaceful',
      twinlightUsername: 'maya_lin',
      createdAt: '__SERVER_TIME__',
      updatedAt: '__SERVER_TIME__',
    },
    { emailVerified: true }
  );
  assert.equal(profileOk.valid, true);

  const infoOk = validatePrivateInfoPayload(OWNER, {
    uid: OWNER,
    email: 'owner@twinlight.test',
    updatedAt: '__SERVER_TIME__',
  });
  assert.equal(infoOk.valid, true);

  const prefsOk = validatePreferencesPayload(OWNER, {
    uid: OWNER,
    theme: 'light',
    language: 'fr',
    relationshipStartDate: '2025-05-10',
    updatedAt: '__SERVER_TIME__',
  });
  assert.equal(prefsOk.valid, true);

  const memOk = validateMemoryPayload(OWNER, 'note_01', {
    uid: OWNER,
    source: 'love_notes',
    prompt: 'Favorite song together',
    entryText: 'Listening across time zones.',
    authorName: 'Maya',
    locked: false,
    createdAt: '__SERVER_TIME__',
    updatedAt: '__SERVER_TIME__',
  });
  assert.equal(memOk.valid, true);
});

test('blocks invalid and adversarial payloads', () => {
  const baseProfile = {
    uid: OWNER,
    displayName: 'Maya',
    petName: '',
    profession: '',
    mood: '',
    createdAt: '__SERVER_TIME__',
    updatedAt: '__SERVER_TIME__',
  };

  assert.equal(validateUserProfilePayload(OWNER, { ...baseProfile, uid: 'someone_else' }).valid, false);
  assert.equal(validateUserProfilePayload(OWNER, { ...baseProfile, isAdmin: true }).valid, false);
  assert.equal(validateUserProfilePayload(OWNER, { ...baseProfile, email: 'leak@twinlight.test' }).valid, false);
  assert.equal(validateUserProfilePayload(OWNER, baseProfile, { emailVerified: false }).valid, false);

  assert.equal(
    validateMemoryPayload(OWNER, 'bad/id$1', {
      uid: OWNER,
      source: 'milestone',
      prompt: 'Title',
      entryText: 'Text',
      authorName: 'Maya',
      locked: false,
      createdAt: '__SERVER_TIME__',
      updatedAt: '__SERVER_TIME__',
    }).valid,
    false
  );
  assert.equal(isValidFirestoreId('x'.repeat(129)), false);
  assert.equal(
    validateMemoryPayload(OWNER, 'mem_big', {
      uid: OWNER,
      source: 'milestone',
      prompt: 'P'.repeat(241),
      entryText: 'Text',
      authorName: 'Maya',
      locked: false,
      createdAt: '__SERVER_TIME__',
      updatedAt: '__SERVER_TIME__',
    }).valid,
    false
  );
  assert.equal(
    validateMemoryPayload(OWNER, 'mem_ts', {
      uid: OWNER,
      source: 'milestone',
      prompt: 'Title',
      entryText: 'Text',
      authorName: 'Maya',
      locked: false,
      createdAt: '2021-01-01T00:00:00Z',
      updatedAt: '__SERVER_TIME__',
    }).valid,
    false
  );

  assert.equal(
    validateMemoryUpdateGuard(OWNER, { uid: 'other_user', locked: false }, 'other_user', ['entryText']).valid,
    false
  );
  assert.equal(
    validateMemoryUpdateGuard(OWNER, { uid: OWNER, locked: false }, 'changed_uid', ['uid']).valid,
    false
  );
  assert.equal(
    validateMemoryUpdateGuard(OWNER, { uid: OWNER, locked: true }, OWNER, ['entryText']).valid,
    false
  );
  assert.equal(
    validateMemoryPayload(OWNER, 'mem_locked_create', {
      uid: OWNER,
      source: 'milestone',
      prompt: 'Title',
      entryText: 'Text',
      authorName: 'Maya',
      locked: true,
      createdAt: '__SERVER_TIME__',
      updatedAt: '__SERVER_TIME__',
    }).valid,
    false
  );
  assert.equal(
    validatePreferencesPayload(OWNER, {
      uid: OWNER,
      theme: 'custom',
      language: 'en',
      relationshipStartDate: '2025-05-10',
      updatedAt: '__SERVER_TIME__',
    }).valid,
    false
  );
  assert.equal(
    validatePrivateInfoPayload(OWNER, {
      uid: OWNER,
      email: 'invalid-email',
      updatedAt: '__SERVER_TIME__',
    }).valid,
    false
  );
  assert.equal(
    validatePrivateInfoPayload(
      OWNER,
      {
        uid: OWNER,
        email: 'spoofed@twinlight.test',
        updatedAt: '__SERVER_TIME__',
      },
      { tokenEmail: 'owner@twinlight.test' }
    ).valid,
    false
  );
});
