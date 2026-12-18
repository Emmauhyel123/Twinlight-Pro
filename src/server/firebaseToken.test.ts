import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFirebaseTokenClaims } from './firebaseToken.ts';

const PROJECT_ID = 'gen-lang-client-0994547759';
const NOW = 1_800_000_000;

test('accepts valid Firebase ID token claims', () => {
  const result = validateFirebaseTokenClaims(
    { alg: 'RS256', kid: 'abc123' },
    {
      aud: PROJECT_ID,
      iss: `https://securetoken.google.com/${PROJECT_ID}`,
      sub: 'user_uid_01',
      exp: NOW + 3600,
      iat: NOW - 10,
      auth_time: NOW - 10,
      email: 'partner@twinlight.test',
      email_verified: true,
      name: 'Maya Lin',
    },
    PROJECT_ID,
    NOW
  );
  assert.equal(result.uid, 'user_uid_01');
  assert.equal(result.email, 'partner@twinlight.test');
  assert.equal(result.emailVerified, true);
  assert.equal(result.name, 'Maya Lin');
});

test('rejects invalid algorithm, wrong audience, expired, or unverified email claims', () => {
  const base = {
    aud: PROJECT_ID,
    iss: `https://securetoken.google.com/${PROJECT_ID}`,
    sub: 'user_uid_01',
    exp: NOW + 3600,
    iat: NOW - 10,
    auth_time: NOW - 10,
    email: 'partner@twinlight.test',
    email_verified: true,
  };

  assert.throws(() => validateFirebaseTokenClaims({ alg: 'HS256', kid: 'k1' }, base, PROJECT_ID, NOW));
  assert.throws(() =>
    validateFirebaseTokenClaims({ alg: 'RS256', kid: 'k1' }, { ...base, aud: 'wrong-project' }, PROJECT_ID, NOW)
  );
  assert.throws(() =>
    validateFirebaseTokenClaims({ alg: 'RS256', kid: 'k1' }, { ...base, iss: 'https://evil.example' }, PROJECT_ID, NOW)
  );
  assert.throws(() =>
    validateFirebaseTokenClaims({ alg: 'RS256', kid: 'k1' }, { ...base, exp: NOW - 1 }, PROJECT_ID, NOW)
  );
  assert.throws(() =>
    validateFirebaseTokenClaims({ alg: 'RS256', kid: 'k1' }, { ...base, email_verified: false }, PROJECT_ID, NOW)
  );
});
