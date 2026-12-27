import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeWheelSpin,
  getNextLoveMilestone,
  isCapsuleUnlocked,
  nextCouponStatus,
  pickRandomIndex,
  projectQuickChoiceForUser,
  validateBucketInput,
  validateCapsuleInput,
  validateCouponInput,
  validateJarNoteInput,
} from './sweetRules.ts';

test('getNextLoveMilestone computes upcoming day milestone and progress', () => {
  const start = '2026-01-01';
  const day90 = Date.parse('2026-04-01T00:00:00Z');
  const info = getNextLoveMilestone(start, day90);
  assert.ok(info);
  assert.equal(info.daysTogether, 90);
  assert.equal(info.targetDays, 100);
  assert.equal(info.daysLeft, 10);
  assert.equal(info.label, '100 Days Together');
  assert.ok(info.progressPct >= 0 && info.progressPct <= 100);
  assert.equal(getNextLoveMilestone(null, day90), null);
});

test('isCapsuleUnlocked enforces future dates and opens Open-When letters', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  assert.equal(isCapsuleUnlocked({ unlockAt: '2027-02-14T00:00:00Z', openWhen: null }, now), false);
  assert.equal(isCapsuleUnlocked({ unlockAt: '2026-12-01T00:00:00Z', openWhen: null }, now), true);
  assert.equal(isCapsuleUnlocked({ unlockAt: null, openWhen: 'Open when you miss me' }, now), true);
});

test('pickRandomIndex avoids repeating the previous note when possible', () => {
  assert.equal(pickRandomIndex(0), -1);
  assert.equal(pickRandomIndex(1, 0), 0);
  assert.equal(pickRandomIndex(3, 1, () => 0.4), 2);
});

test('computeWheelSpin lands target slice cleanly at top pointer', () => {
  const { nextRotationDeg, selectedIndex } = computeWheelSpin(4, 1, 0, 5);
  assert.equal(selectedIndex, 1);
  // Slice 1 of 4 spans [90,180] deg -> center 135 -> needs 225 mod 360 rotation
  assert.equal(Math.round(nextRotationDeg % 360), 225);
  assert.ok(nextRotationDeg >= 1800);
});

test('nextCouponStatus enforces creator vs partner permissions', () => {
  assert.equal(nextCouponStatus('available', 'redeem', true).next, null);
  assert.equal(nextCouponStatus('available', 'redeem', false).next, 'redeemed');
  assert.equal(nextCouponStatus('redeemed', 'fulfill', false).next, null);
  assert.equal(nextCouponStatus('redeemed', 'fulfill', true).next, 'fulfilled');
});

test('input validators reject short/missing values and sanitize valid ones', () => {
  assert.ok(validateJarNoteInput('hi', 'sweet').error);
  assert.equal(validateJarNoteInput('Your laugh fixes every hard day.', 'invalid').cleanCategory, 'sweet');

  assert.ok(validateCouponInput('a', '').error);
  assert.equal(validateCouponInput('  Back massage  ', '20 mins').cleanTitle, 'Back massage');

  assert.ok(validateBucketInput('x', 'date').error);
  assert.equal(validateBucketInput('Paris trip', 'travel', 'spring').cleanCategory, 'travel');

  assert.ok(validateCapsuleInput('Hi', 'Short', null, null).error);
  const okCap = validateCapsuleInput('Valentine note', 'I love you endlessly.', '2027-02-14', null);
  assert.equal(okCap.error, null);
  assert.equal(okCap.cleanUnlockAt, '2027-02-14T00:00:00.000Z');
});

test('projectQuickChoiceForUser hides partner pick until revealed', () => {
  const hidden = projectQuickChoiceForUser(
    {
      gameKey: 'this_or_that',
      roundIndex: 0,
      totalMatches: 2,
      totalPlayed: 3,
      prompt: 'Morning ritual',
      optionA: 'Coffee in bed',
      optionB: 'Morning walk',
      picks: { u1: 'a', u2: 'b' },
      revealed: false,
      matched: false,
    },
    'u1',
    'u2'
  );
  assert.equal(hidden.myPick, 'a');
  assert.equal(hidden.partnerPicked, true);
  assert.equal(hidden.partnerPick, null);

  const shown = projectQuickChoiceForUser(
    {
      gameKey: 'this_or_that',
      roundIndex: 0,
      totalMatches: 3,
      totalPlayed: 4,
      prompt: 'Morning ritual',
      optionA: 'Coffee in bed',
      optionB: 'Morning walk',
      picks: { u1: 'a', u2: 'a' },
      revealed: true,
      matched: true,
    },
    'u1',
    'u2'
  );
  assert.equal(shown.partnerPick, 'a');
  assert.equal(shown.matched, true);
});
