import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import express, { type NextFunction, type Request, type Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  ARENA_TIMEOUT_SEC,
  CALL_STALE_MS,
  canEditMessage,
  checkSlidingWindowRateLimit,
  DUO_NUDGE_COOLDOWN_MS,
  extractSafeLinkPreview,
  filterProfanity,
  LIGHTHOUSE_DIALS,
  MESSAGE_RATE_LIMIT,
  projectArenaForUser,
  projectHeartSyncForUser,
  projectLighthouseForUser,
  projectLoveNotesForUser,
  projectTruthOrDareForUser,
  UPLOAD_RATE_LIMIT,
  validatePassword,
  validateUsername,
} from './src/shared/rules.ts';
import type {
  ArenaGameType,
  ChatMessage,
  ChatRoomSummary,
  DifficultyLevel,
  LighthouseDialKey,
  MemoryItem,
  QuestionBankItem,
  TodChoice,
  TodMode,
} from './src/shared/types.ts';
import {
  defaultNotificationPrefs,
  generateInviteCode,
  generateRecoveryCode,
  hashSessionToken,
  signMediaUrl,
  store,
  verifyMediaSignature,
  type StoredSession,
  type StoredUser,
} from './src/server/store.ts';
import { verifyFirebaseIdToken } from './src/server/firebaseToken.ts';
import { registerSweetRoutes } from './src/server/sweetRoutes.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function loadFirebaseProjectId(): string | null {
  try {
    const raw = fs.readFileSync(path.join(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: unknown };
    return typeof parsed.projectId === 'string' && parsed.projectId.trim() ? parsed.projectId.trim() : null;
  } catch {
    return null;
  }
}

function makeUniqueUsernameFromGoogle(name: string | null, email: string | null): string {
  const seedRaw = (name || email?.split('@')[0] || 'partner')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = (seedRaw.length >= 3 ? seedRaw : `user_${seedRaw || 'tl'}`).slice(0, 15);
  let candidate = base;
  while (store.usersByUsername.has(candidate.toLowerCase())) {
    candidate = `${base.slice(0, 15)}_${crypto.randomBytes(2).toString('hex')}`;
  }
  return candidate;
}

const SESSION_COOKIE_NAME = 'tl_session';
const SESSION_DAYS = 90;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

interface AuthedRequest extends Request {
  user?: StoredUser;
  session?: StoredSession;
  authViaCookie?: boolean;
}

// Track WebSocket connections by userId
const socketsByUser = new Map<string, Set<WebSocket>>();

function sendToUser(userId: string, event: string, payload: unknown) {
  const set = socketsByUser.get(userId);
  if (!set) return;
  const serialized = JSON.stringify({ event, payload });
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(serialized);
    }
  }
}

function broadcastToUsers(userIds: Iterable<string>, event: string, payload: unknown) {
  const seen = new Set<string>();
  for (const uid of userIds) {
    if (seen.has(uid)) continue;
    seen.add(uid);
    sendToUser(uid, event, payload);
  }
}

function getRoomMemberUserIds(roomId: string): string[] {
  const room = store.rooms.get(roomId);
  if (!room) return [];
  if (room.type === 'general') {
    return Array.from(store.users.keys());
  }
  const ids: string[] = [];
  for (const cid of room.coupleIds) {
    const couple = store.couples.get(cid);
    if (!couple) continue;
    ids.push(couple.partnerAId);
    if (couple.partnerBId) ids.push(couple.partnerBId);
  }
  return ids;
}

function getCoupleMemberIds(coupleId: string): string[] {
  const c = store.couples.get(coupleId);
  if (!c) return [];
  return c.partnerBId ? [c.partnerAId, c.partnerBId] : [c.partnerAId];
}

function maybeSendDuoNudge(partnerId: string, title: string, body: string) {
  const partner = store.users.get(partnerId);
  if (!partner || !partner.notificationPrefs.duoGameNudges) return;
  const now = Date.now();
  const last = store.lastNudgeByUser.get(partnerId) ?? 0;
  if (now - last < DUO_NUDGE_COOLDOWN_MS) return;
  store.lastNudgeByUser.set(partnerId, now);
  sendToUser(partnerId, 'nudge', { title, body, tab: 'play' });
}

function parseCookies(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(v);
    } catch {
      out[k] = v;
    }
  }
  return out;
}

function setSessionCookie(req: Request, res: Response, rawToken: string) {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_DAYS * 86400}`,
  ];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response) {
  const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function createSessionForUser(userId: string, userAgent: string): { rawToken: string; session: StoredSession } {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();
  const session: StoredSession = {
    id: `sess-${crypto.randomBytes(8).toString('hex')}`,
    tokenHash,
    userId,
    createdAt: now.toISOString(),
    lastUsedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + SESSION_MS).toISOString(),
    userAgent: (userAgent || 'Browser').slice(0, 120),
  };
  store.sessions.set(tokenHash, session);
  return { rawToken, session };
}

function resolveSessionFromReq(req: Request): { user: StoredUser; session: StoredSession; viaCookie: boolean } | null {
  const authHeader = req.headers.authorization;
  let rawToken: string | null = null;
  let viaCookie = false;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    rawToken = authHeader.slice(7).trim();
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      rawToken = cookies[SESSION_COOKIE_NAME];
      viaCookie = true;
    }
  }
  if (!rawToken) return null;
  const session = store.sessions.get(hashSessionToken(rawToken));
  if (!session) return null;
  if (Date.parse(session.expiresAt) < Date.now()) {
    store.sessions.delete(session.tokenHash);
    return null;
  }
  const user = store.users.get(session.userId);
  if (!user) return null;
  session.lastUsedAt = new Date().toISOString();
  user.lastSeenAt = session.lastUsedAt;
  return { user, session, viaCookie };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const resolved = resolveSessionFromReq(req);
  if (!resolved) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  if (resolved.viaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    const requestedWith = req.headers['x-requested-with'];
    if (requestedWith !== 'Twinlight') {
      res.status(403).json({ error: 'Missing required CSRF header.' });
      return;
    }
  }
  req.user = resolved.user;
  req.session = resolved.session;
  req.authViaCookie = resolved.viaCookie;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!req.user?.isAdmin) {
    res.status(403).json({ error: 'Admin permission required.' });
    return;
  }
  next();
}

function buildBootstrapPayload(user: StoredUser) {
  const couple = store.getCoupleForUser(user.id);
  if (couple && couple.status === 'active') {
    store.ensureCoupleGamesInitialized(couple);
  }
  const rooms = buildRoomSummariesForUser(user.id);
  const activeCallsList = Array.from(store.activeCalls.values()).filter((call) =>
    store.userBelongsToRoom(user.id, call.roomId)
  );
  return {
    user: store.toUserProfile(user),
    couple: couple ? store.toCoupleInfo(couple, user.id) : null,
    rooms,
    activeCalls: activeCallsList,
  };
}

function buildRoomSummariesForUser(userId: string): ChatRoomSummary[] {
  const user = store.users.get(userId);
  const mutedSet = new Set(user?.notificationPrefs.mutedRoomIds ?? []);
  const rooms = store.getRoomsForUser(userId);

  return rooms.map((room) => {
    const msgs = (store.messagesByRoom.get(room.id) ?? []).filter(
      (m) => !m.deletedForUserIds.includes(userId) && !user?.blockedUserIds.includes(m.senderId)
    );
    const last = msgs[msgs.length - 1] ?? null;
    const cursor = store.readCursorByUserRoom.get(`${userId}:${room.id}`) ?? 0;
    const unreadCount = msgs.filter(
      (m) => m.senderId !== userId && m.senderId !== 'system' && Date.parse(m.createdAt) > cursor
    ).length;

    let displayName = room.name;
    let partnerProfile = null;
    if (room.type === 'couple') {
      const partner = store.getPartnerForUser(userId);
      if (partner) {
        partnerProfile = store.toUserProfile(partner);
        displayName = `Just us · ${partner.petName || partner.displayName}`;
      }
    }

    const activeCall = store.activeCalls.get(room.id);
    return {
      id: room.id,
      type: room.type,
      name: displayName,
      inviteCode: room.inviteCode,
      coupleCount: room.type === 'group' ? room.coupleIds.length : undefined,
      maxCouples: room.maxCouples,
      unreadCount,
      muted: mutedSet.has(room.id),
      lastMessagePreview: last
        ? last.deletedForEveryone
          ? 'Message removed'
          : last.kind === 'media'
            ? last.attachment?.kind === 'photo'
              ? 'Photo'
              : last.attachment?.kind === 'video'
                ? 'Video'
                : 'Voice message'
            : last.text.slice(0, 72)
        : 'No messages yet',
      lastMessageAt: last?.createdAt ?? null,
      partnerProfile,
      activeCallCount: activeCall ? activeCall.participants.length : 0,
    };
  });
}

function broadcastLighthouseUpdate(coupleId: string) {
  const couple = store.couples.get(coupleId);
  if (!couple || !couple.lighthouse || !couple.partnerBId) return;
  const pa = store.users.get(couple.partnerAId)!;
  const pb = store.users.get(couple.partnerBId)!;
  sendToUser(pa.id, 'lighthouse:update', projectLighthouseForUser(couple.lighthouse, pa.id, pb.displayName));
  sendToUser(pb.id, 'lighthouse:update', projectLighthouseForUser(couple.lighthouse, pb.id, pa.displayName));
}

function broadcastDuoUpdate(coupleId: string) {
  const couple = store.couples.get(coupleId);
  if (!couple || !couple.partnerBId) return;
  const pa = store.users.get(couple.partnerAId)!;
  const pb = store.users.get(couple.partnerBId)!;
  const names = { [pa.id]: pa.displayName, [pb.id]: pb.displayName };

  for (const [uid, pid] of [
    [pa.id, pb.id],
    [pb.id, pa.id],
  ] as const) {
    sendToUser(uid, 'duo:update', {
      truthOrDare: couple.truthOrDare
        ? projectTruthOrDareForUser(couple.truthOrDare, uid, names, store.questionBank)
        : null,
      heartSync: couple.heartSync ? projectHeartSyncForUser(couple.heartSync, uid, pid) : null,
      loveNotes: couple.loveNotes ? projectLoveNotesForUser(couple.loveNotes, uid, pid) : null,
    });
  }
}

function broadcastArenaMatch(matchId: string) {
  const match = store.arenaMatches.get(matchId);
  if (!match) return;
  const now = Date.now();
  const audience = new Set<string>(match.spectatorUserIds);
  for (const t of match.teams) {
    audience.add(t.partnerA.id);
    audience.add(t.partnerB.id);
  }
  for (const uid of audience) {
    const cid = store.coupleIdByUserId.get(uid) ?? null;
    sendToUser(uid, 'arena:update', projectArenaForUser(match, uid, cid, now));
  }
}

function formatCallDuration(startedAtIso: string): string {
  const sec = Math.max(1, Math.floor((Date.now() - Date.parse(startedAtIso)) / 1000));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  if (mins === 0) return `${rem} sec`;
  return rem === 0 ? `${mins} min` : `${mins} min ${rem} sec`;
}

function endCallIfEmpty(roomId: string) {
  const call = store.activeCalls.get(roomId);
  if (!call || call.participants.length > 0) return;
  store.activeCalls.delete(roomId);

  const duration = formatCallDuration(call.startedAt);
  const logMsg: ChatMessage = {
    id: `msg-call-${Date.now()}-${crypto.randomInt(100, 999)}`,
    roomId,
    senderId: call.startedByUserId,
    senderName: call.startedByName,
    senderAvatar: store.users.get(call.startedByUserId)?.avatarUrl ?? '',
    text: `Voice call · ${duration}`,
    kind: 'call_log',
    reactions: {},
    readByUserIds: [call.startedByUserId],
    editedAt: null,
    deletedForEveryone: false,
    deletedForUserIds: [],
    createdAt: new Date().toISOString(),
  };
  const list = store.messagesByRoom.get(roomId) ?? [];
  list.push(logMsg);
  store.messagesByRoom.set(roomId, list);

  const members = getRoomMemberUserIds(roomId);
  broadcastToUsers(members, 'chat:message', logMsg);
  broadcastToUsers(members, 'call:ended', { roomId, callId: call.callId });
}

// Periodically prune stale call participants (> 12s without heartbeat)
setInterval(() => {
  const now = Date.now();
  for (const [roomId, call] of store.activeCalls.entries()) {
    const before = call.participants.length;
    call.participants = call.participants.filter(
      (p) => now - Date.parse(p.lastHeartbeatAt) <= CALL_STALE_MS
    );
    if (call.participants.length !== before) {
      if (call.participants.length === 0) {
        endCallIfEmpty(roomId);
      } else {
        broadcastToUsers(getRoomMemberUserIds(roomId), 'call:state', call);
      }
    }
  }
}, 4000);

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  const allowedOrigins = new Set(
    (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (allowedOrigins.size > 0) {
    app.use('/api', (req, res, next) => {
      const origin = req.headers.origin;
      if (origin && allowedOrigins.has(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Credentials', 'true');
        res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization,X-Requested-With');
      }
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '10mb' }));

  // ===========================================================================
  // AUTH & ACCOUNT SAFETY (B1 + C6)
  // ===========================================================================

  app.get('/api/auth/me', (req: AuthedRequest, res) => {
    const resolved = resolveSessionFromReq(req);
    if (!resolved) {
      res.json({ authenticated: false });
      return;
    }
    res.json({ authenticated: true, ...buildBootstrapPayload(resolved.user) });
  });

  app.post('/api/auth/enter', async (req, res) => {
    const { username, password, profession, intent } = req.body ?? {};
    const uErr = validateUsername(String(username ?? ''));
    if (uErr) {
      res.status(400).json({ error: uErr });
      return;
    }
    const pErr = validatePassword(String(password ?? ''));
    if (pErr) {
      res.status(400).json({ error: pErr });
      return;
    }

    const cleanUsername = String(username).trim();
    const lookupKey = cleanUsername.toLowerCase();
    const existingId = store.usersByUsername.get(lookupKey);

    let user: StoredUser;
    let isNewAccount = false;
    let recoveryCodeOnce: string | null = null;

    if (existingId) {
      if (intent === 'signup') {
        res.status(409).json({
          error: `Username "@${cleanUsername}" already exists. Switch to Log In to enter.`,
        });
        return;
      }
      const found = store.users.get(existingId)!;
      const valid = await bcrypt.compare(String(password), found.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Incorrect password for that username.' });
        return;
      }
      user = found;
    } else {
      if (intent === 'login') {
        res.status(404).json({
          error: `No account found for "@${cleanUsername}". Switch to Create Account to register.`,
        });
        return;
      }
      isNewAccount = true;
      recoveryCodeOnce = generateRecoveryCode();
      const [passwordHash, recoveryCodeHash] = await Promise.all([
        bcrypt.hash(String(password), 10),
        bcrypt.hash(recoveryCodeOnce, 10),
      ]);
      const id = `user-${crypto.randomBytes(6).toString('hex')}`;
      user = {
        id,
        username: cleanUsername,
        passwordHash,
        recoveryCodeHash,
        displayName: cleanUsername,
        petName: cleanUsername,
        profession: String(profession ?? '').trim().slice(0, 60) || 'Dreamer',
        mood: 'Just arrived in Twinlight',
        avatarUrl: '',
        avatarVersion: 1,
        bannerUrl: '/src/assets/images/couple_banner_twilight_1797596326834.jpg',
        bannerVersion: 1,
        isAdmin: false,
        lastSeenAt: new Date().toISOString(),
        blockedUserIds: [],
        notificationPrefs: defaultNotificationPrefs(),
        createdAt: new Date().toISOString(),
      };
      store.users.set(id, user);
      store.usersByUsername.set(lookupKey, id);
    }

    const { rawToken } = createSessionForUser(user.id, req.headers['user-agent'] ?? 'Browser');
    setSessionCookie(req, res, rawToken);
    res.json({
      authenticated: true,
      token: rawToken,
      isNewAccount,
      recoveryCode: recoveryCodeOnce,
      ...buildBootstrapPayload(user),
    });
  });

  app.post('/api/auth/demo', (req, res) => {
    const demoAllowed =
      process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEMO_ACCOUNTS === 'true';
    if (!demoAllowed) {
      res.status(403).json({ error: 'Demo accounts are disabled in production.' });
      return;
    }
    const requested = String(req.body?.username ?? '').trim().toLowerCase();
    if (requested !== 'maya_lin' && requested !== 'liam_hart') {
      res.status(400).json({ error: 'Unknown demo account.' });
      return;
    }
    const userId = store.usersByUsername.get(requested);
    const user = userId ? store.users.get(userId) : undefined;
    if (!user) {
      res.status(404).json({ error: 'Demo account is unavailable.' });
      return;
    }
    const { rawToken } = createSessionForUser(user.id, req.headers['user-agent'] ?? 'Browser');
    setSessionCookie(req, res, rawToken);
    res.json({
      authenticated: true,
      token: rawToken,
      isNewAccount: false,
      recoveryCode: null,
      ...buildBootstrapPayload(user),
    });
  });

  app.post('/api/auth/ws-ticket', requireAuth, (req: AuthedRequest, res) => {
    const now = Date.now();
    for (const [k, v] of store.wsTickets.entries()) {
      if (v.expiresAtMs <= now) store.wsTickets.delete(k);
    }
    const ticket = crypto.randomBytes(32).toString('hex');
    const ticketHash = hashSessionToken(ticket);
    store.wsTickets.set(ticketHash, {
      userId: req.user!.id,
      expiresAtMs: now + 30_000,
    });
    res.json({ ticket });
  });

  app.post('/api/auth/firebase', async (req, res) => {
    const projectId = loadFirebaseProjectId();
    if (!projectId) {
      res.status(503).json({ error: 'Firebase project configuration is missing on the server.' });
      return;
    }
    const { idToken } = req.body ?? {};
    let claims;
    try {
      claims = await verifyFirebaseIdToken(String(idToken ?? ''), projectId);
    } catch (err) {
      res.status(401).json({ error: (err as Error).message || 'Invalid Firebase sign-in token.' });
      return;
    }

    const existingId = store.usersByFirebaseUid.get(claims.uid);
    let user: StoredUser;
    let isNewAccount = false;

    const configuredAdminEmail = (process.env.TWINLIGHT_ADMIN_EMAIL || '').trim().toLowerCase();
    const isConfiguredAdmin = Boolean(
      configuredAdminEmail && claims.emailVerified && claims.email?.toLowerCase() === configuredAdminEmail
    );

    if (existingId && store.users.has(existingId)) {
      user = store.users.get(existingId)!;
      if (isConfiguredAdmin) user.isAdmin = true;
    } else {
      isNewAccount = true;
      const username = makeUniqueUsernameFromGoogle(claims.name, claims.email);
      const unusableSecret = crypto.randomBytes(32).toString('hex');
      const [passwordHash, recoveryCodeHash] = await Promise.all([
        bcrypt.hash(unusableSecret, 10),
        bcrypt.hash(unusableSecret, 10),
      ]);
      const id = `user-${crypto.randomBytes(6).toString('hex')}`;
      user = {
        id,
        username,
        firebaseUid: claims.uid,
        passwordHash,
        recoveryCodeHash,
        displayName: (claims.name || username).slice(0, 60),
        petName: (claims.name?.split(/\s+/)[0] || username).slice(0, 40),
        profession: 'Dreamer',
        mood: 'Connected with Google',
        avatarUrl: '',
        avatarVersion: 1,
        bannerUrl: '/src/assets/images/couple_banner_twilight_1797596326834.jpg',
        bannerVersion: 1,
        isAdmin: isConfiguredAdmin,
        lastSeenAt: new Date().toISOString(),
        blockedUserIds: [],
        notificationPrefs: defaultNotificationPrefs(),
        createdAt: new Date().toISOString(),
      };
      store.users.set(id, user);
      store.usersByUsername.set(username.toLowerCase(), id);
      store.usersByFirebaseUid.set(claims.uid, id);
    }

    const { rawToken } = createSessionForUser(user.id, req.headers['user-agent'] ?? 'Browser');
    setSessionCookie(req, res, rawToken);
    res.json({
      authenticated: true,
      token: rawToken,
      isNewAccount,
      recoveryCode: null,
      ...buildBootstrapPayload(user),
    });
  });

  app.post('/api/auth/recover', async (req, res) => {
    const { username, recoveryCode, newPassword } = req.body ?? {};
    const pErr = validatePassword(String(newPassword ?? ''));
    if (pErr) {
      res.status(400).json({ error: pErr });
      return;
    }
    const uid = store.usersByUsername.get(String(username ?? '').trim().toLowerCase());
    if (!uid) {
      res.status(404).json({ error: 'No account found with that username.' });
      return;
    }
    const user = store.users.get(uid)!;
    const valid = await bcrypt.compare(String(recoveryCode ?? '').trim().toUpperCase(), user.recoveryCodeHash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid recovery code.' });
      return;
    }
    const nextRecovery = generateRecoveryCode();
    user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    user.recoveryCodeHash = await bcrypt.hash(nextRecovery, 10);
    // Revoke older sessions on password reset
    for (const [hash, sess] of store.sessions.entries()) {
      if (sess.userId === user.id) store.sessions.delete(hash);
    }
    const { rawToken } = createSessionForUser(user.id, req.headers['user-agent'] ?? 'Browser');
    setSessionCookie(req, res, rawToken);
    res.json({
      authenticated: true,
      token: rawToken,
      newRecoveryCode: nextRecovery,
      ...buildBootstrapPayload(user),
    });
  });

  app.post('/api/auth/signout', requireAuth, (req: AuthedRequest, res) => {
    if (req.session) {
      store.sessions.delete(req.session.tokenHash);
    }
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  app.post('/api/auth/change-password', requireAuth, async (req: AuthedRequest, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    const pErr = validatePassword(String(newPassword ?? ''));
    if (pErr) {
      res.status(400).json({ error: pErr });
      return;
    }
    const valid = await bcrypt.compare(String(currentPassword ?? ''), req.user!.passwordHash);
    if (!valid) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }
    req.user!.passwordHash = await bcrypt.hash(String(newPassword), 10);
    res.json({ ok: true });
  });

  app.get('/api/auth/sessions', requireAuth, (req: AuthedRequest, res) => {
    const list = Array.from(store.sessions.values())
      .filter((s) => s.userId === req.user!.id)
      .map((s) => ({
        id: s.id,
        createdAt: s.createdAt,
        lastUsedAt: s.lastUsedAt,
        expiresAt: s.expiresAt,
        userAgent: s.userAgent,
        isCurrent: s.id === req.session?.id,
      }));
    res.json({ sessions: list });
  });

  app.delete('/api/auth/sessions/:sessionId', requireAuth, (req: AuthedRequest, res) => {
    const targetId = req.params.sessionId;
    for (const [hash, s] of store.sessions.entries()) {
      if (s.userId === req.user!.id && s.id === targetId) {
        store.sessions.delete(hash);
      }
    }
    res.json({ ok: true });
  });

  app.get('/api/account/export', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    const coupleMemories = couple ? store.memories.filter((m) => m.coupleId === couple.id) : [];
    const myMessages = Array.from(store.messagesByRoom.values())
      .flat()
      .filter((m) => m.senderId === uid);
    res.json({
      exportedAt: new Date().toISOString(),
      profile: store.toUserProfile(req.user!),
      couple: couple ? store.toCoupleInfo(couple, uid) : null,
      memories: coupleMemories,
      messagesSentCount: myMessages.length,
      messages: myMessages,
    });
  });

  app.delete('/api/account', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    for (const [hash, s] of store.sessions.entries()) {
      if (s.userId === uid) store.sessions.delete(hash);
    }
    store.usersByUsername.delete(req.user!.username.toLowerCase());
    if (req.user!.firebaseUid) {
      store.usersByFirebaseUid.delete(req.user!.firebaseUid);
    }
    store.users.delete(uid);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  });

  // ===========================================================================
  // PAIRING & COUPLE (B1 + C8)
  // ===========================================================================

  app.post('/api/couple/create', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const existing = store.getCoupleForUser(uid);
    if (existing) {
      res.json({ couple: store.toCoupleInfo(existing, uid) });
      return;
    }
    const id = `couple-${crypto.randomBytes(6).toString('hex')}`;
    const couple = {
      id,
      inviteCode: generateInviteCode('TWIN'),
      status: 'pending' as const,
      partnerAId: uid,
      partnerBId: null,
      relationshipStartDate: null,
      createdAt: new Date().toISOString(),
      usedPromptIds: [],
      lighthouse: null,
      truthOrDare: null,
      heartSync: null,
      loveNotes: null,
    };
    store.couples.set(id, couple);
    store.coupleIdByUserId.set(uid, id);
    res.json({ couple: store.toCoupleInfo(couple, uid) });
  });

  app.post('/api/couple/join', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const code = String(req.body?.inviteCode ?? '').trim().toUpperCase();
    if (!code) {
      res.status(400).json({ error: 'Please enter an invite code.' });
      return;
    }
    const target = Array.from(store.couples.values()).find(
      (c) => c.inviteCode.toUpperCase() === code && c.status === 'pending'
    );
    if (!target) {
      res.status(404).json({ error: 'No pending invite found for that code.' });
      return;
    }
    if (target.partnerAId === uid) {
      res.status(400).json({ error: 'You cannot pair with your own invite code.' });
      return;
    }
    const previous = store.getCoupleForUser(uid);
    if (previous && previous.status === 'pending') {
      store.couples.delete(previous.id);
    }
    target.partnerBId = uid;
    target.status = 'active';
    store.coupleIdByUserId.set(uid, target.id);
    store.ensureCoupleGamesInitialized(target);

    const partnerA = store.users.get(target.partnerAId)!;
    sendToUser(partnerA.id, 'couple:paired', buildBootstrapPayload(partnerA));
    res.json(buildBootstrapPayload(req.user!));
  });

  app.patch('/api/couple/anniversary', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Pair with a partner first.' });
      return;
    }
    const rawDate = String(req.body?.relationshipStartDate ?? '').trim();
    if (rawDate && !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      res.status(400).json({ error: 'Please choose a valid date (YYYY-MM-DD).' });
      return;
    }
    couple.relationshipStartDate = rawDate || null;
    for (const memberId of getCoupleMemberIds(couple.id)) {
      const u = store.users.get(memberId);
      if (u) sendToUser(memberId, 'couple:updated', store.toCoupleInfo(couple, memberId));
    }
    res.json({ couple: store.toCoupleInfo(couple, req.user!.id) });
  });

  // ===========================================================================
  // PROFILES & NOTIFICATIONS (B6 + B11 + C3 + C8)
  // ===========================================================================

  app.patch('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    const u = req.user!;
    const { displayName, petName, profession, mood, avatarDataUrl, bannerDataUrl, notificationPrefs } =
      req.body ?? {};
    if (typeof displayName === 'string' && displayName.trim()) {
      u.displayName = displayName.trim().slice(0, 40);
    }
    if (typeof petName === 'string') {
      u.petName = petName.trim().slice(0, 32) || u.displayName;
    }
    if (typeof profession === 'string') {
      u.profession = profession.trim().slice(0, 60) || 'Dreamer';
    }
    if (typeof mood === 'string') {
      u.mood = mood.trim().slice(0, 90);
    }
    if (typeof avatarDataUrl === 'string' && avatarDataUrl.startsWith('data:image/jpeg;base64,')) {
      if (avatarDataUrl.length < 400_000) {
        u.avatarUrl = avatarDataUrl;
        u.avatarVersion += 1;
      }
    }
    if (typeof bannerDataUrl === 'string' && bannerDataUrl.startsWith('data:image/jpeg;base64,')) {
      if (bannerDataUrl.length < 900_000) {
        u.bannerUrl = bannerDataUrl;
        u.bannerVersion += 1;
      }
    }
    if (notificationPrefs && typeof notificationPrefs === 'object') {
      u.notificationPrefs = {
        ...u.notificationPrefs,
        coupleMessages: Boolean(notificationPrefs.coupleMessages ?? u.notificationPrefs.coupleMessages),
        groupMessages: Boolean(notificationPrefs.groupMessages ?? u.notificationPrefs.groupMessages),
        incomingCalls: Boolean(notificationPrefs.incomingCalls ?? u.notificationPrefs.incomingCalls),
        duoGameNudges: Boolean(notificationPrefs.duoGameNudges ?? u.notificationPrefs.duoGameNudges),
        arenaEvents: Boolean(notificationPrefs.arenaEvents ?? u.notificationPrefs.arenaEvents),
        puzzleEvents: Boolean(notificationPrefs.puzzleEvents ?? u.notificationPrefs.puzzleEvents),
        dailyLighthouseReminder: Boolean(
          notificationPrefs.dailyLighthouseReminder ?? u.notificationPrefs.dailyLighthouseReminder
        ),
      };
    }

    const partner = store.getPartnerForUser(u.id);
    if (partner) {
      sendToUser(partner.id, 'profile:partnerUpdated', store.toUserProfile(u));
    }
    res.json({ user: store.toUserProfile(u) });
  });

  app.get('/api/users/:userId', requireAuth, (req: AuthedRequest, res) => {
    const target = store.users.get(String(req.params.userId));
    if (!target) {
      res.status(404).json({ error: 'Profile not found.' });
      return;
    }
    const targetCouple = store.getCoupleForUser(target.id);
    res.json({
      profile: store.toUserProfile(target),
      relationshipStartDate: targetCouple?.relationshipStartDate ?? null,
    });
  });

  app.post('/api/users/:userId/block', requireAuth, (req: AuthedRequest, res) => {
    const targetId = String(req.params.userId);
    if (targetId === req.user!.id) {
      res.status(400).json({ error: 'Cannot block yourself.' });
      return;
    }
    if (!req.user!.blockedUserIds.includes(targetId)) {
      req.user!.blockedUserIds.push(targetId);
    }
    res.json({ blockedUserIds: req.user!.blockedUserIds });
  });

  app.delete('/api/users/:userId/block', requireAuth, (req: AuthedRequest, res) => {
    const targetId = String(req.params.userId);
    req.user!.blockedUserIds = req.user!.blockedUserIds.filter((id) => id !== targetId);
    res.json({ blockedUserIds: req.user!.blockedUserIds });
  });

  // ===========================================================================
  // PLAY TAB: THE LIGHTHOUSE + DUO GAMES (B2 + B3 + B4)
  // ===========================================================================

  app.get('/api/play/state', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || couple.status !== 'active' || !couple.partnerBId) {
      res.status(400).json({ error: 'Pair with your partner to unlock Play.' });
      return;
    }
    store.ensureCoupleGamesInitialized(couple);
    const partner = store.getPartnerForUser(uid)!;
    const names = { [uid]: req.user!.displayName, [partner.id]: partner.displayName };

    res.json({
      lighthouse: projectLighthouseForUser(couple.lighthouse!, uid, partner.displayName),
      truthOrDare: projectTruthOrDareForUser(couple.truthOrDare!, uid, names, store.questionBank),
      heartSync: projectHeartSyncForUser(couple.heartSync!, uid, partner.id),
      loveNotes: projectLoveNotesForUser(couple.loveNotes!, uid, partner.id),
    });
  });

  app.post('/api/play/lighthouse/dial', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const dial = String(req.body?.dial ?? '') as LighthouseDialKey;
    const value = Number(req.body?.value);
    if (!LIGHTHOUSE_DIALS.includes(dial) || !Number.isFinite(value)) {
      res.status(400).json({ error: 'Invalid dial parameters.' });
      return;
    }
    try {
      const { solvedJustNow } = store.updateLighthouseDial(couple, uid, dial, value);
      broadcastLighthouseUpdate(couple.id);
      const partner = store.getPartnerForUser(uid)!;
      if (solvedJustNow) {
        broadcastToUsers(getCoupleMemberIds(couple.id), 'love:pulse', {
          fromName: req.user!.displayName,
          reason: 'lighthouse_solved',
        });
        if (partner.notificationPrefs.puzzleEvents) {
          sendToUser(partner.id, 'nudge', {
            title: 'The Lighthouse is lit!',
            body: 'Every dial aligned in mint glow. Answer tonight’s reflection together.',
            tab: 'play',
          });
        }
      }
      res.json({ lighthouse: projectLighthouseForUser(couple.lighthouse!, uid, partner.displayName) });
    } catch (err) {
      res.status(403).json({ error: (err as Error).message });
    }
  });

  app.post('/api/play/lighthouse/reflection', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || !couple.lighthouse || !couple.lighthouse.solved) {
      res.status(400).json({ error: 'Solve the Lighthouse first to answer the reflection.' });
      return;
    }
    const answer = String(req.body?.answer ?? '').trim().slice(0, 1200);
    if (!answer) {
      res.status(400).json({ error: 'Write a reflection before submitting.' });
      return;
    }
    const lh = couple.lighthouse;
    lh.reflectionAnswers[uid] = answer;

    const partner = store.getPartnerForUser(uid)!;
    if (lh.reflectionAnswers[uid] && lh.reflectionAnswers[partner.id] && !lh.reflectionSavedMemoryId) {
      const memId = `mem-${Date.now()}-${crypto.randomInt(100, 999)}`;
      const mem: MemoryItem = {
        id: memId,
        coupleId: couple.id,
        source: 'lighthouse',
        prompt: lh.reflectionQuestion ?? 'Shared Reflection',
        createdAt: new Date().toISOString(),
        entries: [
          {
            userId: req.user!.id,
            authorName: req.user!.displayName,
            authorAvatar: req.user!.avatarUrl,
            text: lh.reflectionAnswers[req.user!.id],
          },
          {
            userId: partner.id,
            authorName: partner.displayName,
            authorAvatar: partner.avatarUrl,
            text: lh.reflectionAnswers[partner.id],
          },
        ],
        meta: {
          roundNumber: lh.roundNumber,
          professions: [req.user!.profession, partner.profession],
        },
      };
      store.memories.unshift(mem);
      lh.reflectionSavedMemoryId = memId;
      broadcastToUsers(getCoupleMemberIds(couple.id), 'memory:created', mem);
    }

    broadcastLighthouseUpdate(couple.id);
    res.json({ lighthouse: projectLighthouseForUser(lh, uid, partner.displayName) });
  });

  app.post('/api/play/lighthouse/next', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || couple.status !== 'active' || !couple.partnerBId) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const prev = couple.lighthouse;
    const nextRound = (prev?.roundNumber ?? 0) + 1;
    // Swap roles (or random swap if first round)
    const nextDialsUserId = prev
      ? prev.cluesRoleUserId
      : crypto.randomInt(0, 2) === 0
        ? couple.partnerAId
        : couple.partnerBId;
    const nextCluesUserId =
      nextDialsUserId === couple.partnerAId ? couple.partnerBId : couple.partnerAId;

    couple.lighthouse = store.createLighthouseRound(couple, nextRound, nextDialsUserId, nextCluesUserId);
    broadcastLighthouseUpdate(couple.id);
    const partner = store.getPartnerForUser(uid)!;
    if (partner.notificationPrefs.puzzleEvents) {
      sendToUser(partner.id, 'nudge', {
        title: 'New Lighthouse round',
        body: `${req.user!.displayName} started Round ${nextRound} in The Lighthouse.`,
        tab: 'play',
      });
    }
    res.json({ lighthouse: projectLighthouseForUser(couple.lighthouse, uid, partner.displayName) });
  });

  // Truth or Dare
  app.post('/api/play/tod/mode', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || !couple.truthOrDare) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const mode = req.body?.mode === 'flirty' ? ('flirty' as TodMode) : ('sweet' as TodMode);
    if (!couple.truthOrDare.selectedPromptText) {
      couple.truthOrDare.mode = mode;
    }
    broadcastDuoUpdate(couple.id);
    res.json({ ok: true });
  });

  app.post('/api/play/tod/choice', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || !couple.truthOrDare) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const tod = couple.truthOrDare;
    if (tod.answererUserId !== uid) {
      res.status(403).json({ error: 'It is your partner’s turn to pick Truth or Dare.' });
      return;
    }
    const choice: TodChoice = req.body?.choice === 'dare' ? 'dare' : 'truth';
    tod.choice = choice;
    broadcastDuoUpdate(couple.id);
    maybeSendDuoNudge(tod.askerUserId, 'Truth or Dare', `${req.user!.displayName} picked ${choice}! Choose a prompt.`);
    res.json({ ok: true });
  });

  app.post('/api/play/tod/prompt', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || !couple.truthOrDare) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const tod = couple.truthOrDare;
    if (tod.askerUserId !== uid) {
      res.status(403).json({ error: 'Only the asker can choose the prompt.' });
      return;
    }
    const promptId = typeof req.body?.promptId === 'string' ? req.body.promptId : null;
    const customText = typeof req.body?.customText === 'string' ? req.body.customText.trim().slice(0, 300) : '';
    let finalText = customText;
    if (promptId) {
      const found = store.questionBank.find((q) => q.id === promptId);
      if (found) {
        finalText = found.text;
        if (!tod.usedPromptIds.includes(found.id)) tod.usedPromptIds.push(found.id);
      }
    }
    if (!finalText) {
      res.status(400).json({ error: 'Pick a prompt or write your own.' });
      return;
    }
    tod.selectedPromptId = promptId;
    tod.selectedPromptText = finalText;
    broadcastDuoUpdate(couple.id);
    maybeSendDuoNudge(tod.answererUserId, 'Your Truth or Dare is ready', `${req.user!.displayName} sent you a ${tod.choice}.`);
    res.json({ ok: true });
  });

  app.post('/api/play/tod/answer', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || !couple.truthOrDare) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const tod = couple.truthOrDare;
    if (tod.answererUserId !== uid) {
      res.status(403).json({ error: 'Only the answering partner can answer this turn.' });
      return;
    }
    const text = String(req.body?.answerText ?? '').trim().slice(0, 800);
    const didIt = Boolean(req.body?.didIt);
    if (tod.choice === 'truth' && !text) {
      res.status(400).json({ error: 'Write your answer first.' });
      return;
    }
    tod.answerText = text || (didIt ? 'Completed the dare!' : '');
    tod.didIt = didIt;
    tod.revealed = true;

    const memId = `mem-tod-${Date.now()}`;
    const mem: MemoryItem = {
      id: memId,
      coupleId: couple.id,
      source: 'truth_or_dare',
      prompt: tod.selectedPromptText ?? 'Truth or Dare',
      createdAt: new Date().toISOString(),
      entries: [
        {
          userId: uid,
          authorName: req.user!.displayName,
          authorAvatar: req.user!.avatarUrl,
          text: tod.choice === 'dare' ? `I did it! ${text ? `— ${text}` : ''}`.trim() : tod.answerText,
        },
      ],
      meta: {
        mode: `${tod.mode === 'flirty' ? 'Flirty' : 'Sweet'} ${tod.choice === 'dare' ? 'Dare' : 'Truth'}`,
      },
    };
    store.memories.unshift(mem);
    tod.savedMemoryId = memId;
    broadcastToUsers(getCoupleMemberIds(couple.id), 'memory:created', mem);
    broadcastDuoUpdate(couple.id);
    res.json({ ok: true });
  });

  app.post('/api/play/tod/next', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || !couple.truthOrDare) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const prev = couple.truthOrDare;
    couple.truthOrDare = store.createTruthOrDareState(
      prev.roundNumber + 1,
      prev.askerUserId,
      prev.answererUserId,
      prev.usedPromptIds
    );
    couple.truthOrDare.mode = prev.mode;
    broadcastDuoUpdate(couple.id);
    res.json({ ok: true });
  });

  // Heart Sync
  app.post('/api/play/heartsync/pick', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || !couple.heartSync) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const hs = couple.heartSync;
    const round = hs.rounds[hs.currentRound];
    const optionIndex = Number(req.body?.optionIndex);
    if (!round || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= round.options.length) {
      res.status(400).json({ error: 'Choose a valid option.' });
      return;
    }
    round.picks[uid] = optionIndex;
    const partner = store.getPartnerForUser(uid)!;

    if (round.picks[uid] !== undefined && round.picks[partner.id] !== undefined && !round.revealed) {
      round.revealed = true;
      round.matched = round.picks[uid] === round.picks[partner.id];
      if (round.matched) {
        hs.score += 1;
        broadcastToUsers(getCoupleMemberIds(couple.id), 'love:pulse', {
          fromName: 'Heart Sync',
          reason: 'match',
        });
      }
      if (hs.currentRound === hs.rounds.length - 1) {
        hs.finished = true;
      }
    } else {
      maybeSendDuoNudge(partner.id, 'Heart Sync', `${req.user!.displayName} locked in their Heart Sync answer!`);
    }
    broadcastDuoUpdate(couple.id);
    res.json({ ok: true });
  });

  app.post('/api/play/heartsync/next', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || !couple.heartSync) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const hs = couple.heartSync;
    if (hs.finished || req.body?.restart) {
      couple.heartSync = store.createHeartSyncGame();
    } else if (hs.currentRound < hs.rounds.length - 1) {
      hs.currentRound += 1;
    }
    broadcastDuoUpdate(couple.id);
    res.json({ ok: true });
  });

  // Love Notes
  app.post('/api/play/lovenotes/submit', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || !couple.loveNotes) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const ln = couple.loveNotes;
    const round = ln.rounds[ln.currentRound];
    const text = String(req.body?.note ?? '').trim().slice(0, 600);
    if (!round || !text) {
      res.status(400).json({ error: 'Finish the sentence before locking in.' });
      return;
    }
    round.notes[uid] = text;
    const partner = store.getPartnerForUser(uid)!;

    if (round.notes[uid] && round.notes[partner.id] && !round.revealed) {
      round.revealed = true;
      const memId = `mem-ln-${Date.now()}`;
      const mem: MemoryItem = {
        id: memId,
        coupleId: couple.id,
        source: 'love_notes',
        prompt: round.stem,
        createdAt: new Date().toISOString(),
        entries: [
          {
            userId: uid,
            authorName: req.user!.displayName,
            authorAvatar: req.user!.avatarUrl,
            text: round.notes[uid],
          },
          {
            userId: partner.id,
            authorName: partner.displayName,
            authorAvatar: partner.avatarUrl,
            text: round.notes[partner.id],
          },
        ],
      };
      store.memories.unshift(mem);
      round.savedMemoryId = memId;
      broadcastToUsers(getCoupleMemberIds(couple.id), 'memory:created', mem);
      if (ln.currentRound === ln.rounds.length - 1) {
        ln.finished = true;
      }
    } else {
      maybeSendDuoNudge(partner.id, 'Love Notes', `${req.user!.displayName} wrote a Love Note waiting to flip open!`);
    }
    broadcastDuoUpdate(couple.id);
    res.json({ ok: true });
  });

  app.post('/api/play/lovenotes/next', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || !couple.loveNotes) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const ln = couple.loveNotes;
    if (ln.finished || req.body?.restart) {
      couple.loveNotes = store.createLoveNotesGame();
    } else if (ln.currentRound < ln.rounds.length - 1) {
      ln.currentRound += 1;
    }
    broadcastDuoUpdate(couple.id);
    res.json({ ok: true });
  });

  // Send Love floating hearts across both screens
  app.post('/api/play/send-love', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    const members = couple ? getCoupleMemberIds(couple.id) : [req.user!.id];
    broadcastToUsers(members, 'love:pulse', {
      fromName: req.user!.displayName,
      reason: 'send_love',
    });
    res.json({ ok: true });
  });

  // ===========================================================================
  // COUPLES ARENA (B5 + C9)
  // ===========================================================================

  app.get('/api/arena/overview', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const myCoupleId = store.coupleIdByUserId.get(uid) ?? null;
    const now = Date.now();
    const openMatches = Array.from(store.arenaMatches.values())
      .filter((m) => m.isPublic || m.teams.some((t) => t.coupleId === myCoupleId) || m.spectatorUserIds.includes(uid))
      .map((m) => projectArenaForUser(m, uid, myCoupleId, now));
    const leaderboard = Array.from(store.leaderboard.values()).sort(
      (a, b) => b.wins - a.wins || b.totalPoints - a.totalPoints
    );
    res.json({ matches: openMatches, leaderboard });
  });

  app.post('/api/arena/create', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'You need an active couple to host an Arena match.' });
      return;
    }
    const allowed: ArenaGameType[] = ['sync_showdown', 'know_me', 'love_trivia', 'rapid_story'];
    const gameType: ArenaGameType = allowed.includes(req.body?.gameType) ? req.body.gameType : 'sync_showdown';
    const isPublic = req.body?.isPublic !== false;
    const includeRivalTeam = req.body?.includeRivalTeam !== false;

    const myTeam = store.buildArenaTeam(couple.id, false);
    const teams = [myTeam];
    if (includeRivalTeam) {
      const rival = Array.from(store.couples.values()).find(
        (c) => c.status === 'active' && c.id !== couple.id
      );
      if (rival) teams.push(store.buildArenaTeam(rival.id, true));
    }

    const matchId = `arena-${crypto.randomBytes(5).toString('hex')}`;
    const match = {
      id: matchId,
      code: generateInviteCode(),
      hostCoupleId: couple.id,
      gameType,
      isPublic,
      status: 'lobby' as const,
      teams,
      spectatorUserIds: [],
      currentRound: 0,
      rounds: [],
      createdAt: new Date().toISOString(),
    };
    store.arenaMatches.set(matchId, match);
    res.json({ match: projectArenaForUser(match, uid, couple.id, Date.now()) });
  });

  app.post('/api/arena/join', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    const code = String(req.body?.code ?? '').trim().toUpperCase();
    const asSpectator = Boolean(req.body?.spectate);

    const match = Array.from(store.arenaMatches.values()).find(
      (m) => m.code.toUpperCase() === code || m.id === req.body?.matchId
    );
    if (!match) {
      res.status(404).json({ error: 'No Arena lobby found with that code.' });
      return;
    }

    if (asSpectator) {
      if (!match.spectatorUserIds.includes(uid)) match.spectatorUserIds.push(uid);
    } else {
      if (!couple || couple.status !== 'active') {
        res.status(400).json({ error: 'Pair with a partner to play, or join as a spectator.' });
        return;
      }
      if (!match.teams.some((t) => t.coupleId === couple.id)) {
        if (match.status !== 'lobby') {
          res.status(400).json({ error: 'This match already started. You can still spectate!' });
          return;
        }
        if (match.teams.length >= 4) {
          res.status(400).json({ error: 'This Arena lobby is full (4 teams max).' });
          return;
        }
        match.teams.push(store.buildArenaTeam(couple.id, false));
      }
    }
    broadcastArenaMatch(match.id);
    res.json({ match: projectArenaForUser(match, uid, couple?.id ?? null, Date.now()) });
  });

  app.post('/api/arena/:matchId/start', requireAuth, (req: AuthedRequest, res) => {
    const match = store.arenaMatches.get(String(req.params.matchId));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    if (match.teams.length < 2) {
      // Auto-invite a waiting rival couple so 2+ teams are always ready
      const rival = Array.from(store.couples.values()).find(
        (c) => c.status === 'active' && !match.teams.some((t) => t.coupleId === c.id)
      );
      if (rival) match.teams.push(store.buildArenaTeam(rival.id, true));
    }
    if (match.teams.length < 2) {
      res.status(400).json({ error: 'At least two teams are needed to start.' });
      return;
    }
    for (const t of match.teams) t.score = 0;
    match.rounds = store.buildArenaRounds(match.gameType, match.teams);
    match.currentRound = 0;
    match.status = 'playing';
    store.autoFillBotPicksForArenaRound(match, match.rounds[0]);
    broadcastArenaMatch(match.id);
    res.json({ match: projectArenaForUser(match, req.user!.id, store.coupleIdByUserId.get(req.user!.id) ?? null, Date.now()) });
  });

  app.post('/api/arena/:matchId/pick', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const match = store.arenaMatches.get(String(req.params.matchId));
    if (!match || match.status !== 'playing') {
      res.status(400).json({ error: 'Match is not active.' });
      return;
    }
    const round = match.rounds[match.currentRound];
    const optionIndex = Number(req.body?.optionIndex);
    if (!round || round.revealed || !Number.isInteger(optionIndex) || optionIndex < 0 || optionIndex >= round.options.length) {
      res.status(400).json({ error: 'Invalid answer choice.' });
      return;
    }
    const isPlayer = match.teams.some((t) => t.partnerA.id === uid || t.partnerB.id === uid);
    if (!isPlayer) {
      res.status(403).json({ error: 'Spectators cannot submit answers.' });
      return;
    }
    round.picks[uid] = optionIndex;

    const allPlayerIds = match.teams.flatMap((t) => [t.partnerA.id, t.partnerB.id]);
    if (allPlayerIds.every((id) => round.picks[id] !== undefined)) {
      store.scoreAndRevealArenaRound(match);
    }
    broadcastArenaMatch(match.id);
    res.json({ match: projectArenaForUser(match, uid, store.coupleIdByUserId.get(uid) ?? null, Date.now()) });
  });

  app.post('/api/arena/:matchId/continue', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const match = store.arenaMatches.get(String(req.params.matchId));
    if (!match || match.status !== 'playing') {
      res.status(400).json({ error: 'Match is not active.' });
      return;
    }
    const round = match.rounds[match.currentRound];
    if (!round) {
      res.status(400).json({ error: 'No active round.' });
      return;
    }
    if (!round.revealed) {
      const elapsed = Math.floor((Date.now() - Date.parse(round.startedAt)) / 1000);
      if (elapsed < ARENA_TIMEOUT_SEC && !req.body?.forceDemoReveal) {
        res.status(400).json({ error: `Wait ${ARENA_TIMEOUT_SEC - elapsed}s before continuing without everyone.` });
        return;
      }
      store.scoreAndRevealArenaRound(match);
    } else if (match.currentRound < match.rounds.length - 1) {
      match.currentRound += 1;
      match.rounds[match.currentRound].startedAt = new Date().toISOString();
      store.autoFillBotPicksForArenaRound(match, match.rounds[match.currentRound]);
    }
    broadcastArenaMatch(match.id);
    res.json({ match: projectArenaForUser(match, uid, store.coupleIdByUserId.get(uid) ?? null, Date.now()) });
  });

  app.post('/api/arena/:matchId/rematch', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const match = store.arenaMatches.get(String(req.params.matchId));
    if (!match) {
      res.status(404).json({ error: 'Match not found.' });
      return;
    }
    for (const t of match.teams) t.score = 0;
    match.rounds = store.buildArenaRounds(match.gameType, match.teams);
    match.currentRound = 0;
    match.status = 'playing';
    store.autoFillBotPicksForArenaRound(match, match.rounds[0]);
    broadcastArenaMatch(match.id);
    res.json({ match: projectArenaForUser(match, uid, store.coupleIdByUserId.get(uid) ?? null, Date.now()) });
  });

  // ===========================================================================
  // CHAT, MEDIA, REPLIES, WHATSAPP EXTRAS & MODERATION (B7-B9 + C4 + C5 + C10)
  // ===========================================================================

  app.get('/api/chat/rooms', requireAuth, (req: AuthedRequest, res) => {
    res.json({ rooms: buildRoomSummariesForUser(req.user!.id) });
  });

  app.post('/api/chat/groups', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner before creating a couples group.' });
      return;
    }
    const name = String(req.body?.name ?? '').trim().slice(0, 48);
    if (!name) {
      res.status(400).json({ error: 'Give your couples group a name.' });
      return;
    }
    const id = `room-group-${crypto.randomBytes(5).toString('hex')}`;
    const room = {
      id,
      type: 'group' as const,
      name,
      inviteCode: generateInviteCode(),
      coupleIds: [couple.id],
      maxCouples: 10,
      createdAt: new Date().toISOString(),
    };
    store.rooms.set(id, room);
    store.messagesByRoom.set(id, [
      {
        id: `msg-sys-${Date.now()}`,
        roomId: id,
        senderId: 'system',
        senderName: 'Twinlight',
        senderAvatar: '',
        text: `${req.user!.displayName} created "${name}". Share code ${room.inviteCode} to invite up to 10 couples.`,
        kind: 'system',
        reactions: {},
        readByUserIds: [uid],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: new Date().toISOString(),
      },
    ]);
    res.json({ roomId: id, inviteCode: room.inviteCode, rooms: buildRoomSummariesForUser(uid) });
  });

  app.post('/api/chat/groups/join', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const couple = store.getCoupleForUser(uid);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner before joining a couples group.' });
      return;
    }
    const code = String(req.body?.inviteCode ?? '').trim().toUpperCase();
    const room = Array.from(store.rooms.values()).find(
      (r) => r.type === 'group' && r.inviteCode?.toUpperCase() === code
    );
    if (!room) {
      res.status(404).json({ error: 'No group found with that invite code.' });
      return;
    }
    if (!room.coupleIds.includes(couple.id)) {
      if (room.coupleIds.length >= (room.maxCouples ?? 10)) {
        res.status(400).json({ error: 'This group already has 10 couples.' });
        return;
      }
      room.coupleIds.push(couple.id);
    }
    res.json({ roomId: room.id, rooms: buildRoomSummariesForUser(uid) });
  });

  app.post('/api/chat/rooms/:roomId/mute', requireAuth, (req: AuthedRequest, res) => {
    const roomId = String(req.params.roomId);
    const muted = Boolean(req.body?.muted);
    const list = req.user!.notificationPrefs.mutedRoomIds;
    if (muted && !list.includes(roomId)) list.push(roomId);
    if (!muted) {
      req.user!.notificationPrefs.mutedRoomIds = list.filter((id) => id !== roomId);
    }
    res.json({ muted, rooms: buildRoomSummariesForUser(req.user!.id) });
  });

  app.get('/api/chat/rooms/:roomId/messages', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.params.roomId);
    if (!store.userBelongsToRoom(uid, roomId)) {
      res.status(403).json({ error: 'You are not a member of this chat.' });
      return;
    }
    const q = String(req.query.q ?? '').trim().toLowerCase();
    const blocked = new Set(req.user!.blockedUserIds);
    const msgs = (store.messagesByRoom.get(roomId) ?? [])
      .filter((m) => !m.deletedForUserIds.includes(uid) && !blocked.has(m.senderId))
      .filter((m) => (!q ? true : m.text.toLowerCase().includes(q) || m.senderName.toLowerCase().includes(q)))
      .map((m) => {
        if (!m.readByUserIds.includes(uid)) m.readByUserIds.push(uid);
        // Refresh short-lived signed URL for private attachments
        if (m.attachment) {
          return {
            ...m,
            attachment: {
              ...m.attachment,
              signedUrl: signMediaUrl(m.attachment.id),
            },
          };
        }
        return m;
      });
    store.readCursorByUserRoom.set(`${uid}:${roomId}`, Date.now());
    broadcastToUsers(getRoomMemberUserIds(roomId), 'chat:read', { roomId, userId: uid });
    res.json({ messages: msgs });
  });

  app.post('/api/chat/rooms/:roomId/messages', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.params.roomId);
    if (!store.userBelongsToRoom(uid, roomId)) {
      res.status(403).json({ error: 'You are not a member of this chat.' });
      return;
    }

    // Rate limit: 8 messages per 10 seconds
    const rl = checkSlidingWindowRateLimit(
      store.messageRateLimits.get(uid) ?? [],
      Date.now(),
      MESSAGE_RATE_LIMIT.max,
      MESSAGE_RATE_LIMIT.windowMs
    );
    store.messageRateLimits.set(uid, rl.nextTimestamps);
    if (!rl.allowed) {
      res.status(429).json({ error: `Slow down a moment — try again in ${rl.retryAfterSec}s.` });
      return;
    }

    const room = store.rooms.get(roomId)!;
    let text = String(req.body?.text ?? '').trim().slice(0, 2000);
    const mediaId = typeof req.body?.mediaId === 'string' ? req.body.mediaId : null;
    const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 400) : '';
    const durationSec = typeof req.body?.durationSec === 'number' ? Math.min(120, Math.max(1, Math.round(req.body.durationSec))) : undefined;
    const replyToId = typeof req.body?.replyToId === 'string' ? req.body.replyToId : null;
    const forwarded = Boolean(req.body?.forwarded);

    let attachment: ChatMessage['attachment'] = null;
    if (mediaId) {
      const stored = store.media.get(mediaId);
      if (!stored || stored.roomId !== roomId || stored.uploaderId !== uid) {
        res.status(400).json({ error: 'Uploaded file could not be verified for this chat.' });
        return;
      }
      attachment = {
        id: stored.id,
        kind: stored.kind,
        mimeType: stored.mimeType,
        sizeBytes: stored.sizeBytes,
        signedUrl: signMediaUrl(stored.id),
        durationSec,
        caption: caption || undefined,
      };
      if (!text && caption) text = caption;
    }

    if (!text && !attachment) {
      res.status(400).json({ error: 'Write a message or attach media.' });
      return;
    }

    // Profanity filter on General chat (C5)
    if (room.type === 'general' && text) {
      const filtered = filterProfanity(text);
      text = filtered.cleaned;
    }

    let replyTo: ChatMessage['replyTo'] = null;
    if (replyToId) {
      const orig = (store.messagesByRoom.get(roomId) ?? []).find((m) => m.id === replyToId);
      if (orig) {
        const snippet = orig.deletedForEveryone
          ? 'Removed message'
          : orig.kind === 'media'
            ? orig.attachment?.kind === 'photo'
              ? 'Photo'
              : orig.attachment?.kind === 'video'
                ? 'Video'
                : 'Voice message'
            : orig.text.slice(0, 72);
        replyTo = {
          messageId: orig.id,
          senderName: orig.senderName,
          snippet,
        };
      }
    }

    const msg: ChatMessage = {
      id: `msg-${Date.now()}-${crypto.randomInt(100, 999)}`,
      roomId,
      senderId: uid,
      senderName: req.user!.displayName,
      senderAvatar: req.user!.avatarUrl,
      text,
      kind: attachment ? 'media' : 'text',
      attachment,
      replyTo,
      forwarded,
      reactions: {},
      readByUserIds: [uid],
      editedAt: null,
      deletedForEveryone: false,
      deletedForUserIds: [],
      linkPreview: text ? extractSafeLinkPreview(text) : null,
      createdAt: new Date().toISOString(),
    };

    const list = store.messagesByRoom.get(roomId) ?? [];
    list.push(msg);
    store.messagesByRoom.set(roomId, list);
    store.readCursorByUserRoom.set(`${uid}:${roomId}`, Date.now());

    broadcastToUsers(getRoomMemberUserIds(roomId), 'chat:message', msg);
    res.status(201).json({ message: msg });
  });

  app.patch('/api/chat/messages/:messageId', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.body?.roomId ?? '');
    const list = store.messagesByRoom.get(roomId);
    const msg = list?.find((m) => m.id === req.params.messageId);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (msg.senderId !== uid) {
      res.status(403).json({ error: 'You can only edit your own messages.' });
      return;
    }
    if (!canEditMessage(msg.createdAt, Date.now())) {
      res.status(400).json({ error: 'Messages can only be edited within 15 minutes.' });
      return;
    }
    let nextText = String(req.body?.text ?? '').trim().slice(0, 2000);
    if (!nextText) {
      res.status(400).json({ error: 'Edited message cannot be empty.' });
      return;
    }
    if (store.rooms.get(roomId)?.type === 'general') {
      nextText = filterProfanity(nextText).cleaned;
    }
    msg.text = nextText;
    msg.editedAt = new Date().toISOString();
    msg.linkPreview = extractSafeLinkPreview(nextText);
    broadcastToUsers(getRoomMemberUserIds(roomId), 'chat:update', msg);
    res.json({ message: msg });
  });

  app.post('/api/chat/messages/:messageId/react', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.body?.roomId ?? '');
    const emoji = String(req.body?.emoji ?? '').slice(0, 8);
    const allowed = ['❤️', '🥰', '😂', '✨', '🔥', '🥺'];
    if (!allowed.includes(emoji)) {
      res.status(400).json({ error: 'Unsupported reaction.' });
      return;
    }
    const msg = (store.messagesByRoom.get(roomId) ?? []).find((m) => m.id === req.params.messageId);
    if (!msg || !store.userBelongsToRoom(uid, roomId)) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const arr = msg.reactions[emoji] ?? [];
    if (arr.includes(uid)) {
      msg.reactions[emoji] = arr.filter((id) => id !== uid);
      if (msg.reactions[emoji].length === 0) delete msg.reactions[emoji];
    } else {
      msg.reactions[emoji] = [...arr, uid];
    }
    broadcastToUsers(getRoomMemberUserIds(roomId), 'chat:update', msg);
    res.json({ message: msg });
  });

  app.post('/api/chat/messages/:messageId/delete', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.body?.roomId ?? '');
    const scope = req.body?.scope === 'everyone' ? 'everyone' : 'me';
    const msg = (store.messagesByRoom.get(roomId) ?? []).find((m) => m.id === req.params.messageId);
    if (!msg || !store.userBelongsToRoom(uid, roomId)) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    if (scope === 'everyone') {
      if (msg.senderId !== uid && !req.user!.isAdmin) {
        res.status(403).json({ error: 'You can only delete your own messages for everyone.' });
        return;
      }
      msg.deletedForEveryone = true;
      msg.text = '';
      if (msg.attachment) {
        store.media.delete(msg.attachment.id);
        msg.attachment = null;
      }
      broadcastToUsers(getRoomMemberUserIds(roomId), 'chat:update', msg);
    } else {
      if (!msg.deletedForUserIds.includes(uid)) msg.deletedForUserIds.push(uid);
    }
    res.json({ ok: true });
  });

  app.post('/api/chat/messages/:messageId/forward', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const fromRoomId = String(req.body?.fromRoomId ?? '');
    const toRoomId = String(req.body?.toRoomId ?? '');
    if (!store.userBelongsToRoom(uid, fromRoomId) || !store.userBelongsToRoom(uid, toRoomId)) {
      res.status(403).json({ error: 'Cannot forward across chats you do not belong to.' });
      return;
    }
    const orig = (store.messagesByRoom.get(fromRoomId) ?? []).find((m) => m.id === req.params.messageId);
    if (!orig || orig.deletedForEveryone) {
      res.status(404).json({ error: 'Message not available to forward.' });
      return;
    }
    const copy: ChatMessage = {
      id: `msg-fwd-${Date.now()}-${crypto.randomInt(100, 999)}`,
      roomId: toRoomId,
      senderId: uid,
      senderName: req.user!.displayName,
      senderAvatar: req.user!.avatarUrl,
      text: orig.text,
      kind: orig.kind === 'call_log' ? 'text' : orig.kind,
      attachment: orig.attachment ? { ...orig.attachment, signedUrl: signMediaUrl(orig.attachment.id) } : null,
      forwarded: true,
      reactions: {},
      readByUserIds: [uid],
      editedAt: null,
      deletedForEveryone: false,
      deletedForUserIds: [],
      linkPreview: orig.linkPreview,
      createdAt: new Date().toISOString(),
    };
    const dest = store.messagesByRoom.get(toRoomId) ?? [];
    dest.push(copy);
    store.messagesByRoom.set(toRoomId, dest);
    broadcastToUsers(getRoomMemberUserIds(toRoomId), 'chat:message', copy);
    res.json({ message: copy });
  });

  app.post('/api/chat/messages/:messageId/report', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.body?.roomId ?? '');
    const reason = String(req.body?.reason ?? 'Inappropriate content').trim().slice(0, 200);
    const msg = (store.messagesByRoom.get(roomId) ?? []).find((m) => m.id === req.params.messageId);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    store.reports.unshift({
      id: `rep-${Date.now()}`,
      roomId,
      messageId: msg.id,
      messageSnippet: msg.text.slice(0, 120) || `[${msg.attachment?.kind ?? 'media'}]`,
      reportedByUserId: uid,
      reportedByName: req.user!.displayName,
      reason,
      createdAt: new Date().toISOString(),
      resolved: false,
    });
    res.json({ ok: true });
  });

  // Two-step signed media upload + private signed download (B8 + C10)
  app.post('/api/media/ticket', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.body?.roomId ?? '');
    const kind = req.body?.kind as 'photo' | 'video' | 'voice';
    const mimeType = String(req.body?.mimeType ?? '');
    const sizeBytes = Number(req.body?.sizeBytes ?? 0);

    if (!store.userBelongsToRoom(uid, roomId)) {
      res.status(403).json({ error: 'You do not belong to this chat.' });
      return;
    }
    const rl = checkSlidingWindowRateLimit(
      store.uploadRateLimits.get(uid) ?? [],
      Date.now(),
      UPLOAD_RATE_LIMIT.max,
      UPLOAD_RATE_LIMIT.windowMs
    );
    store.uploadRateLimits.set(uid, rl.nextTimestamps);
    if (!rl.allowed) {
      res.status(429).json({ error: `Upload limit reached. Try again in ${rl.retryAfterSec}s.` });
      return;
    }

    const allowedMimes: Record<string, string[]> = {
      photo: ['image/jpeg', 'image/png', 'image/webp'],
      video: ['video/mp4', 'video/quicktime', 'video/webm'],
      voice: ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg', 'audio/wav'],
    };
    const maxBytes = kind === 'video' ? 25 * 1024 * 1024 : 5 * 1024 * 1024;
    if (!allowedMimes[kind]?.some((m) => mimeType.startsWith(m))) {
      res.status(400).json({ error: 'Unsupported media format.' });
      return;
    }
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > maxBytes) {
      res.status(400).json({ error: `File exceeds limit (${Math.round(maxBytes / (1024 * 1024))} MB).` });
      return;
    }

    const ticketId = `tkt-${crypto.randomBytes(12).toString('hex')}`;
    store.uploadTickets.set(ticketId, {
      id: ticketId,
      userId: uid,
      roomId,
      kind,
      mimeType,
      maxBytes,
      expiresAt: Date.now() + 120_000,
      used: false,
    });
    res.json({ ticketId, uploadUrl: `/api/media/upload/${ticketId}` });
  });

  app.post(
    '/api/media/upload/:ticketId',
    requireAuth,
    express.raw({ type: '*/*', limit: '26mb' }),
    (req: AuthedRequest, res) => {
      const ticket = store.uploadTickets.get(String(req.params.ticketId));
      if (!ticket || ticket.used || ticket.userId !== req.user!.id || Date.now() > ticket.expiresAt) {
        res.status(400).json({ error: 'Upload ticket is invalid or expired.' });
        return;
      }
      const buf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (buf.length === 0 || buf.length > ticket.maxBytes) {
        res.status(400).json({ error: 'Uploaded payload is empty or exceeds size limit.' });
        return;
      }
      ticket.used = true;
      const mediaId = `med-${crypto.randomBytes(10).toString('hex')}`;
      store.media.set(mediaId, {
        id: mediaId,
        roomId: ticket.roomId,
        uploaderId: ticket.userId,
        kind: ticket.kind,
        mimeType: ticket.mimeType,
        buffer: buf,
        sizeBytes: buf.length,
        createdAt: new Date().toISOString(),
      });
      res.json({ mediaId, signedUrl: signMediaUrl(mediaId) });
    }
  );

  app.get('/api/media/:mediaId', (req, res) => {
    const mediaId = String(req.params.mediaId);
    const exp = Number(req.query.exp);
    const sig = String(req.query.sig ?? '');
    if (!verifyMediaSignature(mediaId, exp, sig)) {
      res.status(403).json({ error: 'Signed media link expired or invalid.' });
      return;
    }
    const item = store.media.get(mediaId);
    if (!item) {
      res.status(404).json({ error: 'Media no longer exists.' });
      return;
    }
    res.setHeader('Content-Type', item.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(item.buffer);
  });

  // ===========================================================================
  // VOICE CALLS & GROUP CALLS (B10 + C1)
  // ===========================================================================

  app.post('/api/calls/:roomId/join', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.params.roomId);
    if (!store.userBelongsToRoom(uid, roomId)) {
      res.status(403).json({ error: 'Cannot join a call in this chat.' });
      return;
    }
    const room = store.rooms.get(roomId)!;
    let call = store.activeCalls.get(roomId);
    const nowIso = new Date().toISOString();

    if (!call) {
      const partner = room.type === 'couple' ? store.getPartnerForUser(uid) : null;
      call = {
        callId: `call-${crypto.randomBytes(5).toString('hex')}`,
        roomId,
        roomName: partner ? `Just us · ${partner.petName || partner.displayName}` : room.name,
        roomType: room.type,
        startedByUserId: uid,
        startedByName: req.user!.displayName,
        startedAt: nowIso,
        participants: [],
        ringingTargetUserId: partner ? partner.id : null,
      };
      store.activeCalls.set(roomId, call);
    }

    const existing = call.participants.find((p) => p.userId === uid);
    if (existing) {
      existing.lastHeartbeatAt = nowIso;
    } else {
      if (call.participants.length >= 6) {
        res.status(400).json({ error: 'Voice calls support up to 6 people.' });
        return;
      }
      call.participants.push({
        userId: uid,
        displayName: req.user!.displayName,
        avatarUrl: req.user!.avatarUrl,
        muted: false,
        speaking: false,
        joinedAt: nowIso,
        lastHeartbeatAt: nowIso,
      });
      if (call.ringingTargetUserId === uid) {
        call.ringingTargetUserId = null;
      }
    }

    broadcastToUsers(getRoomMemberUserIds(roomId), 'call:state', call);
    res.json({ call });
  });

  app.post('/api/calls/:roomId/heartbeat', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.params.roomId);
    const call = store.activeCalls.get(roomId);
    if (!call) {
      res.json({ call: null });
      return;
    }
    const p = call.participants.find((x) => x.userId === uid);
    if (p) {
      p.lastHeartbeatAt = new Date().toISOString();
      if (typeof req.body?.muted === 'boolean') p.muted = req.body.muted;
      if (typeof req.body?.speaking === 'boolean') p.speaking = req.body.speaking;
      broadcastToUsers(getRoomMemberUserIds(roomId), 'call:state', call);
    }
    res.json({ call });
  });

  app.post('/api/calls/:roomId/leave', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.params.roomId);
    const call = store.activeCalls.get(roomId);
    if (call) {
      call.participants = call.participants.filter((p) => p.userId !== uid);
      if (call.ringingTargetUserId === uid) call.ringingTargetUserId = null;
      if (call.participants.length === 0) {
        endCallIfEmpty(roomId);
      } else {
        broadcastToUsers(getRoomMemberUserIds(roomId), 'call:state', call);
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/calls/:roomId/dismiss', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.user!.id;
    const roomId = String(req.params.roomId);
    const call = store.activeCalls.get(roomId);
    if (call && call.ringingTargetUserId === uid) {
      call.ringingTargetUserId = null;
      broadcastToUsers(getRoomMemberUserIds(roomId), 'call:state', call);
    }
    res.json({ ok: true });
  });

  // ===========================================================================
  // MEMORIES (B3)
  // ===========================================================================

  app.get('/api/memories', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.json({ memories: [] });
      return;
    }
    res.json({ memories: store.memories.filter((m) => m.coupleId === couple.id) });
  });

  app.post('/api/memories', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with a partner to save shared memories.' });
      return;
    }
    const prompt = String(req.body?.prompt ?? '').trim().slice(0, 140);
    const text = String(req.body?.text ?? '').trim().slice(0, 1000);
    if (!prompt || !text) {
      res.status(400).json({ error: 'Add both a title and a note for this memory.' });
      return;
    }
    const mem: MemoryItem = {
      id: `mem-ms-${Date.now()}`,
      coupleId: couple.id,
      source: 'milestone',
      prompt,
      createdAt: new Date().toISOString(),
      entries: [
        {
          userId: req.user!.id,
          authorName: req.user!.displayName,
          authorAvatar: req.user!.avatarUrl,
          text,
        },
      ],
    };
    store.memories.unshift(mem);
    broadcastToUsers(getCoupleMemberIds(couple.id), 'memory:created', mem);
    res.status(201).json({ memory: mem });
  });

  // ===========================================================================
  // ADMIN: QUESTION BANK & MODERATION (C5 + C7)
  // ===========================================================================

  app.get('/api/admin/questions', requireAuth, (req: AuthedRequest, res) => {
    res.json({
      isAdmin: req.user!.isAdmin,
      questions: store.questionBank,
      reports: req.user!.isAdmin ? store.reports : [],
    });
  });

  app.post('/api/admin/questions', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { category, difficulty, text, options } = req.body ?? {};
    const cleanText = String(text ?? '').trim().slice(0, 280);
    if (!cleanText) {
      res.status(400).json({ error: 'Question text is required.' });
      return;
    }
    const item: QuestionBankItem = {
      id: `q-custom-${Date.now()}`,
      category: category || 'cross_disciplinary',
      difficulty: (['Gentle', 'Deep', 'Playful'].includes(difficulty) ? difficulty : 'Gentle') as DifficultyLevel,
      text: cleanText,
      options: Array.isArray(options) ? options.map((o) => String(o).trim()).filter(Boolean) : undefined,
      retired: false,
    };
    store.questionBank.unshift(item);
    res.status(201).json({ question: item });
  });

  app.patch('/api/admin/questions/:id', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const item = store.questionBank.find((q) => q.id === req.params.id);
    if (!item) {
      res.status(404).json({ error: 'Question not found.' });
      return;
    }
    if (typeof req.body?.text === 'string' && req.body.text.trim()) {
      item.text = req.body.text.trim().slice(0, 280);
    }
    if (typeof req.body?.retired === 'boolean') {
      item.retired = req.body.retired;
    }
    if (['Gentle', 'Deep', 'Playful'].includes(req.body?.difficulty)) {
      item.difficulty = req.body.difficulty;
    }
    res.json({ question: item });
  });

  app.post('/api/admin/reports/:reportId/resolve', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const rep = store.reports.find((r) => r.id === req.params.reportId);
    if (!rep) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    rep.resolved = true;
    if (req.body?.removeMessage) {
      const msg = (store.messagesByRoom.get(rep.roomId) ?? []).find((m) => m.id === rep.messageId);
      if (msg) {
        msg.deletedForEveryone = true;
        msg.text = '';
        if (msg.attachment) {
          store.media.delete(msg.attachment.id);
          msg.attachment = null;
        }
        broadcastToUsers(getRoomMemberUserIds(rep.roomId), 'chat:update', msg);
      }
    }
    res.json({ report: rep });
  });

  registerSweetRoutes({
    app,
    requireAuth,
    sendToUser,
    broadcastToUsers,
    getCoupleMemberIds,
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get('/favicon.ico', (_req, res) => {
    res.redirect(301, '/logo.svg');
  });

  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // ===========================================================================
  // VITE MIDDLEWARE (DEV) OR STATIC DIST (PROD)
  // ===========================================================================

  let viteInstance: Awaited<ReturnType<(typeof import('vite'))['createServer']>> | null = null;
  const hmrDisabled = process.env.DISABLE_HMR === 'true';

  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    viteInstance = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: !hmrDisabled,
      },
      appType: 'spa',
    });
    app.use(viteInstance.middlewares);
  }

  // ===========================================================================
  // HTTP + WEBSOCKET SERVER ON PORT 3000 (C2)
  // ===========================================================================

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '/', 'http://localhost:3000');
      if (url.pathname !== '/ws') {
        if (hmrDisabled) {
          socket.destroy();
        }
        return;
      }
      const ticket = url.searchParams.get('ticket');
      let authenticatedUserId: string | null = null;
      if (ticket) {
        const ticketHash = hashSessionToken(ticket);
        const entry = store.wsTickets.get(ticketHash);
        store.wsTickets.delete(ticketHash);
        if (entry && entry.expiresAtMs > Date.now() && store.users.has(entry.userId)) {
          authenticatedUserId = entry.userId;
        }
      } else {
        const cookies = parseCookies(request.headers.cookie);
        const cookieToken = cookies[SESSION_COOKIE_NAME];
        if (cookieToken) {
          const session = store.sessions.get(hashSessionToken(cookieToken));
          if (session && Date.parse(session.expiresAt) >= Date.now() && store.users.has(session.userId)) {
            authenticatedUserId = session.userId;
          }
        }
      }
      if (!authenticatedUserId) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, authenticatedUserId!);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws: WebSocket, userId: string) => {
    let set = socketsByUser.get(userId);
    if (!set) {
      set = new Set();
      socketsByUser.set(userId, set);
    }
    set.add(ws);
    store.onlineUserIds.add(userId);
    const user = store.users.get(userId);
    if (user) user.lastSeenAt = new Date().toISOString();

    const partner = store.getPartnerForUser(userId);
    if (partner) {
      sendToUser(partner.id, 'presence:update', { userId, online: true, lastSeenAt: new Date().toISOString() });
    }

    ws.on('message', (raw) => {
      try {
        const parsed = JSON.parse(String(raw));
        if (parsed.type === 'typing' && typeof parsed.roomId === 'string') {
          if (store.userBelongsToRoom(userId, parsed.roomId)) {
            const members = getRoomMemberUserIds(parsed.roomId).filter((id) => id !== userId);
            broadcastToUsers(members, 'chat:typing', {
              roomId: parsed.roomId,
              userId,
              displayName: store.users.get(userId)?.displayName ?? 'Partner',
              isTyping: Boolean(parsed.isTyping),
            });
          }
        } else if (parsed.type === 'call:signal' && typeof parsed.toUserId === 'string') {
          // Relay WebRTC SDP offer/answer/ICE candidate cleanly to target participant
          sendToUser(parsed.toUserId, 'call:signal', {
            fromUserId: userId,
            roomId: parsed.roomId,
            signal: parsed.signal,
          });
        }
      } catch {
        // Ignore malformed client frames
      }
    });

    ws.on('close', () => {
      const current = socketsByUser.get(userId);
      if (current) {
        current.delete(ws);
        if (current.size === 0) {
          socketsByUser.delete(userId);
          store.onlineUserIds.delete(userId);
          const u = store.users.get(userId);
          if (u) u.lastSeenAt = new Date().toISOString();
          const p = store.getPartnerForUser(userId);
          if (p) {
            sendToUser(p.id, 'presence:update', {
              userId,
              online: false,
              lastSeenAt: u?.lastSeenAt ?? new Date().toISOString(),
            });
          }
        }
      }
    });
  });

  const resolvePort = (): number => {
    const portFlagIdx = process.argv.indexOf('--port');
    if (portFlagIdx !== -1 && process.argv[portFlagIdx + 1]) {
      const parsed = Number(process.argv[portFlagIdx + 1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    const eqArg = process.argv.find((arg) => arg.startsWith('--port='));
    if (eqArg) {
      const parsed = Number(eqArg.split('=')[1]);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    const envPort = Number(process.env.PORT);
    const nginxPort = Number(process.env.NGINX_PORT);
    if (Number.isFinite(envPort) && envPort > 0 && envPort !== nginxPort) {
      return envPort;
    }
    return Number(process.env.DEFAULT_APP_PORT) || 3000;
  };

  const PORT = resolvePort();
  server.listen(PORT, () => {
    console.log(`Twinlight server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    for (const client of wss.clients) {
      client.terminate();
    }
    wss.close();
    viteInstance?.close().catch(() => {});
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Twinlight server:', err);
  process.exit(1);
});
