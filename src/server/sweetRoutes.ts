import crypto from 'node:crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import {
  MOOD_OPTIONS,
  PING_PRESETS,
} from '../shared/sweetContent.ts';
import {
  getNextLoveMilestone,
  isCapsuleUnlocked,
  nextCouponStatus,
  projectQuickChoiceForUser,
  validateBucketInput,
  validateCapsuleInput,
  validateCouponInput,
  validateJarNoteInput,
} from '../shared/sweetRules.ts';
import type {
  BucketListItem,
  CanvasStroke,
  ChatMessage,
  LoveCoupon,
  LoveJarNote,
  MemoryItem,
  QuickChoiceGameKey,
  SweetRitualPing,
  SweetSanctuaryOverview,
  TimeCapsuleClientItem,
  TimeCapsuleItem,
} from '../shared/types.ts';
import {
  askCupidChat,
  generateCupidDatePlan,
  generateCupidLoveLetter,
  generateCupidSparks,
} from './cupid.ts';
import { store, type StoredUser } from './store.ts';

interface AuthedRequest extends Request {
  user?: StoredUser;
}

interface RegisterSweetDeps {
  app: Express;
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  sendToUser: (userId: string, event: string, payload: unknown) => void;
  broadcastToUsers: (userIds: Iterable<string>, event: string, payload: unknown) => void;
  getCoupleMemberIds: (coupleId: string) => string[];
}

function projectCapsulesForClient(items: TimeCapsuleItem[]): TimeCapsuleClientItem[] {
  const now = Date.now();
  return items.map((c) => {
    const unlocked = isCapsuleUnlocked(c, now);
    return {
      id: c.id,
      authorId: c.authorId,
      authorName: c.authorName,
      title: c.title,
      body: unlocked ? c.body : null,
      unlocked,
      unlockAt: c.unlockAt,
      openWhen: c.openWhen,
      openedAt: c.openedAt,
      createdAt: c.createdAt,
    };
  });
}

function buildSanctuaryOverview(coupleId: string, userId: string): SweetSanctuaryOverview {
  const couple = store.couples.get(coupleId);
  const memberIds = couple
    ? couple.partnerBId
      ? [couple.partnerAId, couple.partnerBId]
      : [couple.partnerAId]
    : [userId];

  const moodsByUserId: Record<string, ReturnType<typeof store.moodsByUser.get> & object> = {};
  for (const id of memberIds) {
    const m = store.moodsByUser.get(id);
    if (m) moodsByUserId[id] = m;
  }

  const pings = store.pingsByCouple.get(coupleId) ?? [];
  const todayStart = new Date();
  todayStart.setUTCHours(0, 0, 0, 0);
  const pingCountToday = pings.filter((p) => Date.parse(p.at) >= todayStart.getTime()).length;

  return {
    jarNotes: store.jarNotesByCouple.get(coupleId) ?? [],
    coupons: store.couponsByCouple.get(coupleId) ?? [],
    bucketItems: store.bucketByCouple.get(coupleId) ?? [],
    capsules: projectCapsulesForClient(store.capsulesByCouple.get(coupleId) ?? []),
    moodsByUserId,
    recentPings: pings.slice(0, 12),
    pingCountToday,
    relationshipStartDate: couple?.relationshipStartDate ?? null,
  };
}

function buildCupidContext(user: StoredUser) {
  const partner = store.getPartnerForUser(user.id);
  const couple = store.getCoupleForUser(user.id);
  const milestone = getNextLoveMilestone(couple?.relationshipStartDate);
  return {
    userName: user.displayName,
    userPetName: user.petName || user.displayName,
    partnerName: partner?.displayName || 'your love',
    partnerPetName: partner?.petName || partner?.displayName || 'love',
    daysTogether: milestone?.daysTogether ?? null,
  };
}

export function registerSweetRoutes({
  app,
  requireAuth,
  sendToUser,
  broadcastToUsers,
  getCoupleMemberIds,
}: RegisterSweetDeps) {
  const broadcastSanctuary = (coupleId: string) => {
    for (const memberId of getCoupleMemberIds(coupleId)) {
      sendToUser(memberId, 'sweet:update', buildSanctuaryOverview(coupleId, memberId));
    }
  };

  // Overview for the "Us" Sweet Sanctuary tab
  app.get('/api/sweet/overview', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner to open your sanctuary.' });
      return;
    }
    store.ensureCoupleGamesInitialized(couple);
    res.json(buildSanctuaryOverview(couple.id, req.user!.id));
  });

  // ---------------------------------------------------------------------------
  // 1. LOVE JAR NOTES
  // ---------------------------------------------------------------------------
  app.post('/api/sweet/jar', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner first.' });
      return;
    }
    const { error, cleanText, cleanCategory } = validateJarNoteInput(req.body?.text, req.body?.category);
    if (error) {
      res.status(400).json({ error });
      return;
    }
    const note: LoveJarNote = {
      id: `jar-${Date.now()}-${crypto.randomInt(100, 999)}`,
      coupleId: couple.id,
      authorId: req.user!.id,
      authorName: req.user!.displayName,
      category: cleanCategory,
      text: cleanText,
      pinned: false,
      createdAt: new Date().toISOString(),
    };
    const list = store.jarNotesByCouple.get(couple.id) ?? [];
    list.unshift(note);
    store.jarNotesByCouple.set(couple.id, list.slice(0, 200));
    broadcastSanctuary(couple.id);
    res.status(201).json({ note, overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  app.post('/api/sweet/jar/:id/pin', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const list = store.jarNotesByCouple.get(couple.id) ?? [];
    const target = list.find((n) => n.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    target.pinned = !target.pinned;
    broadcastSanctuary(couple.id);
    res.json({ note: target, overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  app.delete('/api/sweet/jar/:id', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const list = store.jarNotesByCouple.get(couple.id) ?? [];
    const target = list.find((n) => n.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Note not found.' });
      return;
    }
    if (target.authorId !== req.user!.id) {
      res.status(403).json({ error: 'Only the note writer can remove it.' });
      return;
    }
    store.jarNotesByCouple.set(couple.id, list.filter((n) => n.id !== target.id));
    broadcastSanctuary(couple.id);
    res.json({ overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  // ---------------------------------------------------------------------------
  // 2. LOVE COUPONS
  // ---------------------------------------------------------------------------
  app.post('/api/sweet/coupons', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner first.' });
      return;
    }
    const { error, cleanTitle, cleanDescription } = validateCouponInput(req.body?.title, req.body?.description);
    if (error) {
      res.status(400).json({ error });
      return;
    }
    const coupon: LoveCoupon = {
      id: `cpn-${Date.now()}-${crypto.randomInt(100, 999)}`,
      coupleId: couple.id,
      createdByUserId: req.user!.id,
      createdByName: req.user!.displayName,
      title: cleanTitle,
      description: cleanDescription,
      status: 'available',
      redeemedAt: null,
      redeemedByName: null,
      fulfilledAt: null,
      createdAt: new Date().toISOString(),
    };
    const list = store.couponsByCouple.get(couple.id) ?? [];
    list.unshift(coupon);
    store.couponsByCouple.set(couple.id, list.slice(0, 100));
    broadcastSanctuary(couple.id);
    res.status(201).json({ coupon, overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  app.post('/api/sweet/coupons/:id/action', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const list = store.couponsByCouple.get(couple.id) ?? [];
    const target = list.find((c) => c.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Coupon not found.' });
      return;
    }
    const action = req.body?.action as 'redeem' | 'fulfill' | 'restore';
    const { next, error } = nextCouponStatus(target.status, action, target.createdByUserId === req.user!.id);
    if (error || !next) {
      res.status(400).json({ error: error || 'Could not update coupon.' });
      return;
    }
    target.status = next;
    if (next === 'redeemed') {
      target.redeemedAt = new Date().toISOString();
      target.redeemedByName = req.user!.displayName;
      broadcastToUsers(getCoupleMemberIds(couple.id), 'love:pulse', {
        fromName: req.user!.displayName,
        reason: 'coupon_redeemed',
      });
    } else if (next === 'fulfilled') {
      target.fulfilledAt = new Date().toISOString();
    } else {
      target.redeemedAt = null;
      target.redeemedByName = null;
      target.fulfilledAt = null;
    }
    broadcastSanctuary(couple.id);
    res.json({ coupon: target, overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  // ---------------------------------------------------------------------------
  // 3. BUCKET LIST
  // ---------------------------------------------------------------------------
  app.post('/api/sweet/bucket', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner first.' });
      return;
    }
    const { error, cleanTitle, cleanCategory, cleanNote } = validateBucketInput(
      req.body?.title,
      req.body?.category,
      req.body?.note
    );
    if (error) {
      res.status(400).json({ error });
      return;
    }
    const item: BucketListItem = {
      id: `bkt-${Date.now()}-${crypto.randomInt(100, 999)}`,
      coupleId: couple.id,
      title: cleanTitle,
      category: cleanCategory,
      note: cleanNote,
      completed: false,
      completedAt: null,
      completedByName: null,
      addedByName: req.user!.displayName,
      createdAt: new Date().toISOString(),
    };
    const list = store.bucketByCouple.get(couple.id) ?? [];
    list.unshift(item);
    store.bucketByCouple.set(couple.id, list.slice(0, 150));
    broadcastSanctuary(couple.id);
    res.status(201).json({ item, overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  app.post('/api/sweet/bucket/:id/toggle', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const list = store.bucketByCouple.get(couple.id) ?? [];
    const target = list.find((b) => b.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Bucket list item not found.' });
      return;
    }
    target.completed = !target.completed;
    target.completedAt = target.completed ? new Date().toISOString() : null;
    target.completedByName = target.completed ? req.user!.displayName : null;

    if (target.completed && req.body?.saveToMemories !== false) {
      const mem: MemoryItem = {
        id: `mem-bkt-${Date.now()}`,
        coupleId: couple.id,
        source: 'bucket_list',
        prompt: target.title,
        createdAt: new Date().toISOString(),
        entries: [
          {
            userId: req.user!.id,
            authorName: req.user!.displayName,
            authorAvatar: req.user!.avatarUrl,
            text: target.note || `Checked off our shared bucket list together!`,
          },
        ],
        meta: { mode: target.category },
      };
      store.memories.unshift(mem);
      broadcastToUsers(getCoupleMemberIds(couple.id), 'memory:created', mem);
      broadcastToUsers(getCoupleMemberIds(couple.id), 'love:pulse', {
        fromName: req.user!.displayName,
        reason: 'bucket_completed',
      });
    }
    broadcastSanctuary(couple.id);
    res.json({ item: target, overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  app.delete('/api/sweet/bucket/:id', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const list = store.bucketByCouple.get(couple.id) ?? [];
    store.bucketByCouple.set(couple.id, list.filter((b) => b.id !== req.params.id));
    broadcastSanctuary(couple.id);
    res.json({ overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  // ---------------------------------------------------------------------------
  // 4. TIME CAPSULE LETTERS (Server enforces lock date!)
  // ---------------------------------------------------------------------------
  app.post('/api/sweet/capsules', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner first.' });
      return;
    }
    const { error, cleanTitle, cleanBody, cleanUnlockAt, cleanOpenWhen } = validateCapsuleInput(
      req.body?.title,
      req.body?.body,
      req.body?.unlockAt,
      req.body?.openWhen
    );
    if (error) {
      res.status(400).json({ error });
      return;
    }
    const item: TimeCapsuleItem = {
      id: `cap-${Date.now()}-${crypto.randomInt(100, 999)}`,
      coupleId: couple.id,
      authorId: req.user!.id,
      authorName: req.user!.displayName,
      title: cleanTitle,
      body: cleanBody,
      unlockAt: cleanUnlockAt,
      openWhen: cleanOpenWhen,
      openedAt: null,
      createdAt: new Date().toISOString(),
    };
    const list = store.capsulesByCouple.get(couple.id) ?? [];
    list.unshift(item);
    store.capsulesByCouple.set(couple.id, list.slice(0, 80));
    broadcastSanctuary(couple.id);
    res.status(201).json({ overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  app.post('/api/sweet/capsules/:id/open', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const list = store.capsulesByCouple.get(couple.id) ?? [];
    const target = list.find((c) => c.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Letter not found.' });
      return;
    }
    if (!isCapsuleUnlocked(target)) {
      res.status(403).json({ error: 'This letter is still sealed until its unlock date.' });
      return;
    }
    if (!target.openedAt) {
      target.openedAt = new Date().toISOString();
    }
    broadcastSanctuary(couple.id);
    res.json({ overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  // ---------------------------------------------------------------------------
  // 5. MOODS & SWEET RITUAL PINGS
  // ---------------------------------------------------------------------------
  app.post('/api/sweet/mood', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner first.' });
      return;
    }
    const moodId = String(req.body?.moodId ?? '').trim();
    const chosen = MOOD_OPTIONS.find((m) => m.id === moodId) ?? MOOD_OPTIONS[0];
    const note = String(req.body?.note ?? '').trim().slice(0, 120);
    store.moodsByUser.set(req.user!.id, {
      moodId: chosen.id,
      label: chosen.label,
      emoji: chosen.emoji,
      note,
      updatedAt: new Date().toISOString(),
    });
    broadcastSanctuary(couple.id);
    res.json({ overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  app.post('/api/sweet/ping', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Pair with your partner first.' });
      return;
    }
    const preset = PING_PRESETS.find((p) => p.id === req.body?.presetId) ?? PING_PRESETS[0];
    const ping: SweetRitualPing = {
      id: `ping-${Date.now()}-${crypto.randomInt(100, 999)}`,
      fromUserId: req.user!.id,
      fromName: req.user!.displayName,
      presetId: preset.id,
      label: preset.label,
      message: preset.message,
      at: new Date().toISOString(),
    };
    const list = store.pingsByCouple.get(couple.id) ?? [];
    list.unshift(ping);
    store.pingsByCouple.set(couple.id, list.slice(0, 50));

    broadcastSanctuary(couple.id);
    broadcastToUsers(getCoupleMemberIds(couple.id), 'love:pulse', {
      fromName: req.user!.displayName,
      reason: preset.id,
    });
    const partner = store.getPartnerForUser(req.user!.id);
    if (partner) {
      sendToUser(partner.id, 'nudge', {
        title: preset.label,
        body: `${req.user!.displayName} ${preset.message}`,
        tab: 'us',
      });
    }
    if (req.body?.alsoPostToChat) {
      const coupleRoomId = `room-couple-${couple.id}`;
      const listMsgs = store.messagesByRoom.get(coupleRoomId) ?? [];
      const msg: ChatMessage = {
        id: `msg-ping-${Date.now()}`,
        roomId: coupleRoomId,
        senderId: req.user!.id,
        senderName: req.user!.displayName,
        senderAvatar: req.user!.avatarUrl,
        text: `${preset.label} — ${req.user!.displayName} ${preset.message}`,
        kind: 'text',
        reactions: {},
        readByUserIds: [req.user!.id],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: new Date().toISOString(),
      };
      listMsgs.push(msg);
      store.messagesByRoom.set(coupleRoomId, listMsgs);
      broadcastToUsers(getCoupleMemberIds(couple.id), 'chat:message', msg);
    }
    res.json({ ping, overview: buildSanctuaryOverview(couple.id, req.user!.id) });
  });

  // ---------------------------------------------------------------------------
  // 6. EXTRA PLAY GAMES: THIS OR THAT, WOULD YOU RATHER, LIVE LOVE CANVAS
  // ---------------------------------------------------------------------------
  const getQuickChoiceViews = (coupleId: string, userId: string, partnerId: string) => {
    const c = store.couples.get(coupleId)!;
    store.ensureCoupleGamesInitialized(c);
    return {
      thisOrThat: projectQuickChoiceForUser(c.thisOrThat!, userId, partnerId),
      wouldYouRather: projectQuickChoiceForUser(c.wouldYouRather!, userId, partnerId),
    };
  };

  const broadcastQuickChoice = (coupleId: string) => {
    const c = store.couples.get(coupleId);
    if (!c || !c.partnerBId) return;
    sendToUser(c.partnerAId, 'sweet:games', getQuickChoiceViews(coupleId, c.partnerAId, c.partnerBId));
    sendToUser(c.partnerBId, 'sweet:games', getQuickChoiceViews(coupleId, c.partnerBId, c.partnerAId));
  };

  app.get('/api/sweet/games', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active' || !couple.partnerBId) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    store.ensureCoupleGamesInitialized(couple);
    const partner = store.getPartnerForUser(req.user!.id)!;
    res.json({
      ...getQuickChoiceViews(couple.id, req.user!.id, partner.id),
      canvasStrokes: couple.canvasStrokes ?? [],
    });
  });

  app.post('/api/sweet/games/:gameKey/pick', requireAuth, (req: AuthedRequest, res) => {
    const gameKey = req.params.gameKey as QuickChoiceGameKey;
    if (gameKey !== 'this_or_that' && gameKey !== 'would_you_rather') {
      res.status(400).json({ error: 'Unknown game.' });
      return;
    }
    const couple = store.getCoupleForUser(req.user!.id);
    const partner = store.getPartnerForUser(req.user!.id);
    if (!couple || !partner) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    store.ensureCoupleGamesInitialized(couple);
    const choice = req.body?.choice === 'b' ? 'b' : 'a';
    const state = gameKey === 'this_or_that' ? couple.thisOrThat! : couple.wouldYouRather!;
    state.picks[req.user!.id] = choice;

    if (state.picks[req.user!.id] && state.picks[partner.id] && !state.revealed) {
      state.revealed = true;
      state.matched = state.picks[req.user!.id] === state.picks[partner.id];
      state.totalPlayed += 1;
      if (state.matched) {
        state.totalMatches += 1;
        broadcastToUsers(getCoupleMemberIds(couple.id), 'love:pulse', {
          fromName: gameKey === 'this_or_that' ? 'This or That' : 'Would You Rather',
          reason: 'match',
        });
      }
    }
    broadcastQuickChoice(couple.id);
    res.json(getQuickChoiceViews(couple.id, req.user!.id, partner.id));
  });

  app.post('/api/sweet/games/:gameKey/next', requireAuth, (req: AuthedRequest, res) => {
    const gameKey = req.params.gameKey as QuickChoiceGameKey;
    if (gameKey !== 'this_or_that' && gameKey !== 'would_you_rather') {
      res.status(400).json({ error: 'Unknown game.' });
      return;
    }
    const couple = store.getCoupleForUser(req.user!.id);
    const partner = store.getPartnerForUser(req.user!.id);
    if (!couple || !partner) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    store.ensureCoupleGamesInitialized(couple);
    const prev = gameKey === 'this_or_that' ? couple.thisOrThat! : couple.wouldYouRather!;
    const nextState = store.createQuickChoiceRound(
      gameKey,
      prev.roundIndex + 1,
      prev.totalMatches,
      prev.totalPlayed
    );
    if (gameKey === 'this_or_that') couple.thisOrThat = nextState;
    else couple.wouldYouRather = nextState;
    broadcastQuickChoice(couple.id);
    res.json(getQuickChoiceViews(couple.id, req.user!.id, partner.id));
  });

  // Live Love Canvas (server-authoritative stroke list synced over WebSocket)
  app.post('/api/sweet/canvas/stroke', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    store.ensureCoupleGamesInitialized(couple);
    const raw = req.body?.stroke as Partial<CanvasStroke> | undefined;
    if (!raw || !Array.isArray(raw.points) || raw.points.length === 0) {
      res.status(400).json({ error: 'Invalid drawing stroke.' });
      return;
    }
    const stroke: CanvasStroke = {
      id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 64) : `stk-${Date.now()}-${crypto.randomInt(100, 999)}`,
      userId: req.user!.id,
      color: typeof raw.color === 'string' ? raw.color.slice(0, 24) : '#ff7aa8',
      size: Math.max(2, Math.min(28, Number(raw.size) || 5)),
      eraser: Boolean(raw.eraser),
      points: raw.points.slice(0, 400).map((p) => ({
        x: Math.max(0, Math.min(1, Number(p.x) || 0)),
        y: Math.max(0, Math.min(1, Number(p.y) || 0)),
      })),
    };
    const list = couple.canvasStrokes ?? [];
    if (!list.some((s) => s.id === stroke.id)) {
      list.push(stroke);
      if (list.length > 180) list.splice(0, list.length - 180);
      couple.canvasStrokes = list;
      broadcastToUsers(getCoupleMemberIds(couple.id), 'canvas:stroke', stroke);
    }
    res.json({ stroke });
  });

  app.post('/api/sweet/canvas/undo', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const list = couple.canvasStrokes ?? [];
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].userId === req.user!.id) {
        list.splice(i, 1);
        break;
      }
    }
    couple.canvasStrokes = list;
    broadcastToUsers(getCoupleMemberIds(couple.id), 'canvas:replace', list);
    res.json({ strokes: list });
  });

  app.post('/api/sweet/canvas/clear', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple) {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    couple.canvasStrokes = [];
    broadcastToUsers(getCoupleMemberIds(couple.id), 'canvas:replace', []);
    res.json({ strokes: [] });
  });

  app.post('/api/sweet/canvas/save', requireAuth, (req: AuthedRequest, res) => {
    const couple = store.getCoupleForUser(req.user!.id);
    if (!couple || couple.status !== 'active') {
      res.status(400).json({ error: 'Active couple required.' });
      return;
    }
    const title = String(req.body?.title ?? '').trim().slice(0, 90) || 'Our Twilight Sketch';
    const dataUrl = String(req.body?.imageDataUrl ?? '');
    if (!dataUrl.startsWith('data:image/png;base64,') || dataUrl.length > 900_000) {
      res.status(400).json({ error: 'Canvas snapshot is invalid or too large.' });
      return;
    }
    const mem: MemoryItem = {
      id: `mem-cv-${Date.now()}`,
      coupleId: couple.id,
      source: 'canvas',
      prompt: title,
      createdAt: new Date().toISOString(),
      imageDataUrl: dataUrl,
      entries: [
        {
          userId: req.user!.id,
          authorName: req.user!.displayName,
          authorAvatar: req.user!.avatarUrl,
          text: 'Drawn together live on the Love Canvas.',
        },
      ],
    };
    store.memories.unshift(mem);
    broadcastToUsers(getCoupleMemberIds(couple.id), 'memory:created', mem);
    res.status(201).json({ memory: mem });
  });

  // ---------------------------------------------------------------------------
  // 7. CUPID — REAL SERVER-SIDE GEMINI AI ASSISTANT (gemini-helium)
  // ---------------------------------------------------------------------------
  app.post('/api/ai/cupid/chat', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const message = String(req.body?.message ?? '');
      const history = Array.isArray(req.body?.history)
        ? req.body.history
            .filter((t: unknown): t is { role: 'user' | 'model'; text: string } => {
              return (
                typeof t === 'object' &&
                t !== null &&
                ((t as { role?: string }).role === 'user' || (t as { role?: string }).role === 'model') &&
                typeof (t as { text?: unknown }).text === 'string'
              );
            })
        : [];
      const reply = await askCupidChat(buildCupidContext(req.user!), history, message);
      res.json({ reply });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message || 'Cupid could not reply right now.' });
    }
  });

  app.post('/api/ai/cupid/letter', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const letter = await generateCupidLoveLetter(
        buildCupidContext(req.user!),
        String(req.body?.tone ?? 'Heartfelt'),
        String(req.body?.occasion ?? 'Just because'),
        String(req.body?.details ?? '')
      );
      res.json({ letter });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message || 'Cupid could not write the letter.' });
    }
  });

  app.post('/api/ai/cupid/date-plan', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const plan = await generateCupidDatePlan(
        buildCupidContext(req.user!),
        String(req.body?.setting ?? 'Cozy at home'),
        String(req.body?.budget ?? 'Free or low-cost'),
        String(req.body?.extra ?? '')
      );
      res.json({ plan });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message || 'Cupid could not plan your date.' });
    }
  });

  app.post('/api/ai/cupid/sparks', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const sparks = await generateCupidSparks(
        buildCupidContext(req.user!),
        String(req.body?.category ?? 'sweet texts')
      );
      res.json({ sparks });
    } catch (err) {
      res.status(502).json({ error: (err as Error).message || 'Cupid could not generate ideas.' });
    }
  });
}
