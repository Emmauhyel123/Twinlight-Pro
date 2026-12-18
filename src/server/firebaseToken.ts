import crypto from 'node:crypto';

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

export interface VerifiedFirebaseToken {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

function parseMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return 60 * 60 * 1000;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return 60 * 60 * 1000;
  const seconds = Math.max(60, Math.min(Number(match[1]), 24 * 60 * 60));
  return seconds * 1000;
}

async function fetchGoogleCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error('Could not fetch Google token verification certificates.');
  }
  const certs = (await res.json()) as Record<string, string>;
  certCache = {
    certs,
    expiresAtMs: now + parseMaxAgeMs(res.headers.get('cache-control')),
  };
  return certs;
}

function decodeBase64UrlJson<T>(segment: string): T {
  try {
    const json = Buffer.from(segment, 'base64url').toString('utf8');
    return JSON.parse(json) as T;
  } catch {
    throw new Error('Malformed Firebase ID token.');
  }
}

export function validateFirebaseTokenClaims(
  header: { alg?: unknown; kid?: unknown },
  payload: Record<string, unknown>,
  expectedProjectId: string,
  nowSec = Math.floor(Date.now() / 1000)
): VerifiedFirebaseToken {
  if (header.alg !== 'RS256') {
    throw new Error('Invalid token algorithm.');
  }
  if (typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Missing token key ID.');
  }
  if (payload.aud !== expectedProjectId) {
    throw new Error('Token audience does not match this Firebase project.');
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Token issuer does not match this Firebase project.');
  }
  const sub = payload.sub;
  if (typeof sub !== 'string' || sub.length < 1 || sub.length > 128 || !/^[a-zA-Z0-9_\-]+$/.test(sub)) {
    throw new Error('Invalid token subject.');
  }
  const exp = payload.exp;
  const iat = payload.iat;
  const authTime = payload.auth_time;
  if (typeof exp !== 'number' || exp <= nowSec) {
    throw new Error('Firebase sign-in token has expired. Please sign in again.');
  }
  if (typeof iat !== 'number' || iat > nowSec + 60) {
    throw new Error('Invalid token issued-at time.');
  }
  if (typeof authTime !== 'number' || authTime > nowSec + 60) {
    throw new Error('Invalid token auth time.');
  }
  const email = typeof payload.email === 'string' ? payload.email : null;
  const emailVerified = payload.email_verified === true;
  if (email && !emailVerified) {
    throw new Error('Please use a verified Google email address.');
  }
  const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null;
  return { uid: sub, email, emailVerified, name };
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<VerifiedFirebaseToken> {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Missing Firebase ID token.');
  }
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeBase64UrlJson<{ alg?: unknown; kid?: unknown }>(encodedHeader);
  const payload = decodeBase64UrlJson<Record<string, unknown>>(encodedPayload);
  const verified = validateFirebaseTokenClaims(header, payload, expectedProjectId);

  const kid = String(header.kid);
  let certs = await fetchGoogleCerts(false);
  let certPem = certs[kid];
  if (!certPem) {
    certs = await fetchGoogleCerts(true);
    certPem = certs[kid];
  }
  if (!certPem) {
    throw new Error('Unknown Firebase token signing key.');
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = Buffer.from(encodedSignature, 'base64url');
  const signatureOk = crypto.verify('RSA-SHA256', Buffer.from(signingInput), certPem, signature);
  if (!signatureOk) {
    throw new Error('Invalid Firebase token signature.');
  }

  return verified;
}
