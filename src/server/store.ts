import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  ARENA_KNOW_ME_QUESTIONS,
  ARENA_LOVE_TRIVIA,
  ARENA_RAPID_STORY,
  ARENA_SYNC_QUESTIONS,
  buildInitialQuestionBank,
} from '../shared/content.ts';
import {
  calculateDialCellsLit,
  generateLighthouseClue,
  isLighthouseSolved,
  LIGHTHOUSE_DIALS,
  selectNextCrossDisciplinaryPrompt,
} from '../shared/rules.ts';
import {
  THIS_OR_THAT_DECK,
  WOULD_YOU_RATHER_DECK,
} from '../shared/sweetContent.ts';
import type {
  ArenaGameType,
  ArenaMatchServer,
  ArenaRoundServer,
  ArenaTeam,
  BucketListItem,
  CanvasStroke,
  ChatMessage,
  ChatReport,
  ChatRoomType,
  CoupleInfo,
  HeartSyncState,
  LeaderboardEntry,
  LighthouseDialKey,
  LighthouseServerState,
  LoveCoupon,
  LoveJarNote,
  LoveNotesState,
  MemoryItem,
  NotificationPrefs,
  PartnerMoodState,
  QuestionBankItem,
  QuickChoiceGameKey,
  QuickChoiceRoundState,
  SweetRitualPing,
  TimeCapsuleItem,
  TruthOrDareState,
  UserProfile,
  VoiceCallRoomState,
} from '../shared/types.ts';

export interface StoredUser {
  id: string;
  username: string;
  firebaseUid?: string;
  passwordHash: string;
  recoveryCodeHash: string;
  displayName: string;
  petName: string;
  profession: string;
  mood: string;
  avatarUrl: string;
  avatarVersion: number;
  bannerUrl: string;
  bannerVersion: number;
  isAdmin: boolean;
  lastSeenAt: string;
  blockedUserIds: string[];
  notificationPrefs: NotificationPrefs;
  createdAt: string;
}

export interface StoredSession {
  id: string;
  tokenHash: string;
  userId: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  userAgent: string;
}

export interface StoredCouple {
  id: string;
  inviteCode: string;
  status: 'pending' | 'active';
  partnerAId: string;
  partnerBId: string | null;
  relationshipStartDate: string | null;
  createdAt: string;
  usedPromptIds: string[];
  lighthouse: LighthouseServerState | null;
  truthOrDare: TruthOrDareState | null;
  heartSync: HeartSyncState | null;
  loveNotes: LoveNotesState | null;
  thisOrThat?: QuickChoiceRoundState | null;
  wouldYouRather?: QuickChoiceRoundState | null;
  canvasStrokes?: CanvasStroke[];
}

export interface StoredChatRoom {
  id: string;
  type: ChatRoomType;
  name: string;
  inviteCode?: string;
  coupleIds: string[]; // For couple (1) or group (up to 10)
  maxCouples?: number;
  createdAt: string;
}

export interface UploadTicket {
  id: string;
  userId: string;
  roomId: string;
  kind: 'photo' | 'video' | 'voice';
  mimeType: string;
  maxBytes: number;
  expiresAt: number;
  used: boolean;
}

export interface StoredMedia {
  id: string;
  roomId: string;
  uploaderId: string;
  kind: 'photo' | 'video' | 'voice';
  mimeType: string;
  buffer: Buffer;
  sizeBytes: number;
  createdAt: string;
}

export const SIGNING_SECRET =
  process.env.TWINLIGHT_SIGNING_KEY || crypto.randomBytes(32).toString('hex');

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateInviteCode(prefix?: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let body = '';
  for (let i = 0; i < 4; i++) {
    body += chars[crypto.randomInt(0, chars.length)];
  }
  return prefix ? `${prefix}-${body}` : `${body}${chars[crypto.randomInt(0, chars.length)]}${chars[crypto.randomInt(0, chars.length)]}`;
}

export function generateRecoveryCode(): string {
  const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `TWLN-${seg()}-${seg()}`;
}

export function signMediaUrl(mediaId: string, ttlSeconds = 900): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${mediaId}:${exp}`)
    .digest('hex');
  return `/api/media/${encodeURIComponent(mediaId)}?exp=${exp}&sig=${sig}`;
}

export function verifyMediaSignature(mediaId: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const expected = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(`${mediaId}:${exp}`)
    .digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    return false;
  }
}

export function defaultNotificationPrefs(): NotificationPrefs {
  return {
    coupleMessages: true,
    groupMessages: true,
    incomingCalls: true,
    duoGameNudges: true,
    arenaEvents: true,
    puzzleEvents: true,
    dailyLighthouseReminder: false,
    mutedRoomIds: [],
  };
}

export class TwinlightStore {
  users = new Map<string, StoredUser>();
  usersByUsername = new Map<string, string>();
  usersByFirebaseUid = new Map<string, string>();
  sessions = new Map<string, StoredSession>(); // keyed by tokenHash
  wsTickets = new Map<string, { userId: string; expiresAtMs: number }>(); // keyed by SHA-256 hash of single-use ticket
  couples = new Map<string, StoredCouple>();
  coupleIdByUserId = new Map<string, string>();
  rooms = new Map<string, StoredChatRoom>();
  messagesByRoom = new Map<string, ChatMessage[]>();
  readCursorByUserRoom = new Map<string, number>(); // `${userId}:${roomId}` -> timestamp
  memories: MemoryItem[] = [];
  arenaMatches = new Map<string, ArenaMatchServer>();
  leaderboard = new Map<string, LeaderboardEntry>();
  questionBank: QuestionBankItem[] = buildInitialQuestionBank();
  reports: ChatReport[] = [];
  uploadTickets = new Map<string, UploadTicket>();
  media = new Map<string, StoredMedia>();
  activeCalls = new Map<string, VoiceCallRoomState>(); // keyed by roomId
  messageRateLimits = new Map<string, number[]>();
  uploadRateLimits = new Map<string, number[]>();
  lastNudgeByUser = new Map<string, number>();
  onlineUserIds = new Set<string>();
  // Sweet Sanctuary collections (keyed by coupleId)
  jarNotesByCouple = new Map<string, LoveJarNote[]>();
  couponsByCouple = new Map<string, LoveCoupon[]>();
  bucketByCouple = new Map<string, BucketListItem[]>();
  capsulesByCouple = new Map<string, TimeCapsuleItem[]>();
  moodsByUser = new Map<string, PartnerMoodState>();
  pingsByCouple = new Map<string, SweetRitualPing[]>();

  constructor() {
    this.seedInitialData();
  }

  private seedInitialData() {
    const demoPassSecret = process.env.DEMO_ACCOUNT_PASSWORD || crypto.randomBytes(32).toString('hex');
    const demoPassHash = bcrypt.hashSync(demoPassSecret, 10);
    const demoRecHash = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10);
    const nowIso = new Date().toISOString();
    const hourAgo = new Date(Date.now() - 3600_000).toISOString();
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const threeDaysAgo = new Date(Date.now() - 3 * 86_400_000).toISOString();

    const makeUser = (u: Partial<StoredUser> & { id: string; username: string; displayName: string }): StoredUser => ({
      id: u.id,
      username: u.username,
      passwordHash: demoPassHash,
      recoveryCodeHash: demoRecHash,
      displayName: u.displayName,
      petName: u.petName ?? u.displayName,
      profession: u.profession ?? 'Dreamer',
      mood: u.mood ?? 'Counting stars until we meet',
      avatarUrl: u.avatarUrl ?? '',
      avatarVersion: 1,
      bannerUrl: u.bannerUrl ?? '/src/assets/images/couple_banner_twilight_1797596326834.jpg',
      bannerVersion: 1,
      isAdmin: u.isAdmin ?? false,
      lastSeenAt: u.lastSeenAt ?? nowIso,
      blockedUserIds: [],
      notificationPrefs: defaultNotificationPrefs(),
      createdAt: threeDaysAgo,
    });

    const maya = makeUser({
      id: 'user-maya',
      username: 'maya_lin',
      displayName: 'Maya Lin',
      petName: 'Starlight',
      profession: 'Pediatric Nurse',
      mood: 'Brewing chamomile tea after a calm shift',
      avatarUrl: '/src/assets/images/avatar_maya_1797596326929.jpg',
      isAdmin: false,
    });
    const liam = makeUser({
      id: 'user-liam',
      username: 'liam_hart',
      displayName: 'Liam Hart',
      petName: 'Sunbeam',
      profession: 'Architect',
      mood: 'Sketching coastal lighthouses & missing you',
      avatarUrl: '/src/assets/images/avatar_liam_1797596329198.jpg',
    });

    // Rival Arena Couples for vibrant lobby & leaderboard
    const elena = makeUser({ id: 'user-elena', username: 'elena_v', displayName: 'Elena', petName: 'Honey', profession: 'Violinist' });
    const marco = makeUser({ id: 'user-marco', username: 'marco_r', displayName: 'Marco', petName: 'Chef', profession: 'Pastry Chef' });
    const sora = makeUser({ id: 'user-sora', username: 'sora_k', displayName: 'Sora', petName: 'Moonbeam', profession: 'Astronomer' });
    const dev = makeUser({ id: 'user-dev', username: 'dev_p', displayName: 'Dev', petName: 'Spark', profession: 'Writer' });
    const amara = makeUser({ id: 'user-amara', username: 'amara_o', displayName: 'Amara', petName: 'Petal', profession: 'Botanist' });
    const noah = makeUser({ id: 'user-noah', username: 'noah_t', displayName: 'Noah', petName: 'Anchor', profession: 'Marine Biologist' });

    for (const u of [maya, liam, elena, marco, sora, dev, amara, noah]) {
      this.users.set(u.id, u);
      this.usersByUsername.set(u.username.toLowerCase(), u.id);
    }

    // Active demo couple: Maya & Liam
    const coupleMain: StoredCouple = {
      id: 'couple-maya-liam',
      inviteCode: 'STAR-24',
      status: 'active',
      partnerAId: maya.id,
      partnerBId: liam.id,
      relationshipStartDate: '2024-06-14',
      createdAt: threeDaysAgo,
      usedPromptIds: ['cd-1', 'cd-2'],
      lighthouse: null,
      truthOrDare: null,
      heartSync: null,
      loveNotes: null,
    };
    coupleMain.lighthouse = this.createLighthouseRound(coupleMain, 1, maya.id, liam.id, {
      lamp: 68,
      tide: 34,
      wind: 74,
      fog: 22,
    });
    // Start with Maya's dials partially moved so the 5-cell grid already looks alive
    coupleMain.lighthouse.dials = { lamp: 55, tide: 40, wind: 60, fog: 35 };
    coupleMain.lighthouse.progressionLog = [
      {
        id: 'log-seed-1',
        at: hourAgo,
        actorName: 'Maya Lin',
        dial: 'lamp',
        value: 55,
        cellsLit: calculateDialCellsLit(55, 68),
      },
      {
        id: 'log-seed-2',
        at: hourAgo,
        actorName: 'Maya Lin',
        dial: 'wind',
        value: 60,
        cellsLit: calculateDialCellsLit(60, 74),
      },
    ];
    coupleMain.truthOrDare = this.createTruthOrDareState(1, maya.id, liam.id, []);
    coupleMain.heartSync = this.createHeartSyncGame();
    coupleMain.loveNotes = this.createLoveNotesGame();

    this.couples.set(coupleMain.id, coupleMain);
    this.coupleIdByUserId.set(maya.id, coupleMain.id);
    this.coupleIdByUserId.set(liam.id, coupleMain.id);

    // Seed rival couples
    const rivalCouples: Array<[string, StoredUser, StoredUser, number, number, number]> = [
      ['couple-elena-marco', elena, marco, 7, 34, 9],
      ['couple-sora-dev', sora, dev, 5, 29, 8],
      ['couple-amara-noah', amara, noah, 4, 24, 7],
    ];
    for (const [cid, pa, pb, wins, totalPoints, gamesPlayed] of rivalCouples) {
      this.couples.set(cid, {
        id: cid,
        inviteCode: generateInviteCode('LOVE'),
        status: 'active',
        partnerAId: pa.id,
        partnerBId: pb.id,
        relationshipStartDate: '2023-09-10',
        createdAt: threeDaysAgo,
        usedPromptIds: [],
        lighthouse: null,
        truthOrDare: null,
        heartSync: null,
        loveNotes: null,
      });
      this.coupleIdByUserId.set(pa.id, cid);
      this.coupleIdByUserId.set(pb.id, cid);
      this.leaderboard.set(cid, {
        coupleId: cid,
        teamName: `${pa.petName} & ${pb.petName}`,
        partnerAName: pa.displayName,
        partnerAAvatar: pa.avatarUrl,
        partnerBName: pb.displayName,
        partnerBAvatar: pb.avatarUrl,
        wins,
        totalPoints,
        gamesPlayed,
      });
    }
    this.leaderboard.set(coupleMain.id, {
      coupleId: coupleMain.id,
      teamName: `${maya.petName} & ${liam.petName}`,
      partnerAName: maya.displayName,
      partnerAAvatar: maya.avatarUrl,
      partnerBName: liam.displayName,
      partnerBAvatar: liam.avatarUrl,
      wins: 6,
      totalPoints: 31,
      gamesPlayed: 8,
    });

    // Seed Rooms: Private Couple Chat, Couples Group, General Chat
    const coupleRoom: StoredChatRoom = {
      id: `room-couple-${coupleMain.id}`,
      type: 'couple',
      name: 'Just us',
      coupleIds: [coupleMain.id],
      createdAt: threeDaysAgo,
    };
    const groupRoom: StoredChatRoom = {
      id: 'room-group-stargazers',
      type: 'group',
      name: 'Midnight Stargazers',
      inviteCode: 'MOON88',
      coupleIds: [coupleMain.id, 'couple-elena-marco', 'couple-sora-dev'],
      maxCouples: 10,
      createdAt: threeDaysAgo,
    };
    const generalRoom: StoredChatRoom = {
      id: 'room-general',
      type: 'general',
      name: 'General Lounge',
      coupleIds: [],
      createdAt: threeDaysAgo,
    };
    for (const r of [coupleRoom, groupRoom, generalRoom]) {
      this.rooms.set(r.id, r);
      this.messagesByRoom.set(r.id, []);
    }

    this.messagesByRoom.set(coupleRoom.id, [
      {
        id: 'msg-c1',
        roomId: coupleRoom.id,
        senderId: liam.id,
        senderName: liam.displayName,
        senderAvatar: liam.avatarUrl,
        text: 'Good evening Starlight. I pulled up our Lighthouse clues — Tide feels calm and low tonight, around 35%.',
        kind: 'text',
        reactions: { '❤️': [maya.id] },
        readByUserIds: [liam.id, maya.id],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: hourAgo,
      },
      {
        id: 'msg-c2',
        roomId: coupleRoom.id,
        senderId: maya.id,
        senderName: maya.displayName,
        senderAvatar: maya.avatarUrl,
        text: 'Got it! Moving Lamp and Wind up right now — cannot wait to see tonight’s reflection question.',
        kind: 'text',
        replyTo: {
          messageId: 'msg-c1',
          senderName: liam.displayName,
          snippet: 'Good evening Starlight. I pulled up our Lighthouse clues...',
        },
        reactions: { '✨': [liam.id] },
        readByUserIds: [maya.id, liam.id],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: new Date(Date.now() - 25 * 60_000).toISOString(),
      },
      {
        id: 'msg-c3',
        roomId: coupleRoom.id,
        senderId: liam.id,
        senderName: liam.displayName,
        senderAvatar: liam.avatarUrl,
        text: 'Voice call · 14 min 22 sec',
        kind: 'call_log',
        reactions: {},
        readByUserIds: [liam.id, maya.id],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      },
    ]);

    this.messagesByRoom.set(groupRoom.id, [
      {
        id: 'msg-g1',
        roomId: groupRoom.id,
        senderId: elena.id,
        senderName: elena.displayName,
        senderAvatar: elena.avatarUrl,
        text: 'Anyone up for a Sync Showdown in the Arena tonight? Marco swears we are unbeatable.',
        kind: 'text',
        reactions: { '😂': [sora.id, maya.id] },
        readByUserIds: [elena.id, maya.id],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: new Date(Date.now() - 40 * 60_000).toISOString(),
      },
      {
        id: 'msg-g2',
        roomId: groupRoom.id,
        senderId: sora.id,
        senderName: sora.displayName,
        senderAvatar: sora.avatarUrl,
        text: 'Count us in! Just give Dev five minutes to finish brewing his espresso.',
        kind: 'text',
        reactions: { '🔥': [liam.id] },
        readByUserIds: [sora.id],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: new Date(Date.now() - 18 * 60_000).toISOString(),
      },
    ]);

    this.messagesByRoom.set(generalRoom.id, [
      {
        id: 'msg-gen1',
        roomId: generalRoom.id,
        senderId: dev.id,
        senderName: dev.displayName,
        senderAvatar: dev.avatarUrl,
        text: 'Tip for new couples in The Lighthouse: talk through the Wind and Fog dials together on a voice call — it feels magical when the grid turns mint!',
        kind: 'text',
        reactions: { '❤️': [maya.id, elena.id] },
        readByUserIds: [dev.id, maya.id],
        editedAt: null,
        deletedForEveryone: false,
        deletedForUserIds: [],
        createdAt: dayAgo,
      },
    ]);

    // Seed Memories Timeline
    this.memories = [
      {
        id: 'mem-1',
        coupleId: coupleMain.id,
        source: 'lighthouse',
        prompt: 'Between a pediatric nurse’s healing hands and an architect’s blueprint mind, what sanctuary space would we create together?',
        createdAt: dayAgo,
        entries: [
          {
            userId: maya.id,
            authorName: maya.displayName,
            authorAvatar: maya.avatarUrl,
            text: 'A sunlit children’s garden wing where every window catches golden hour and nervous little shoulders relax the second they walk in.',
          },
          {
            userId: liam.id,
            authorName: liam.displayName,
            authorAvatar: liam.avatarUrl,
            text: 'Warm cedar arches, curved acoustic walls that hush the hallway noise, and a quiet rooftop greenhouse just for us after shifts.',
          },
        ],
        meta: { roundNumber: 1, professions: ['Pediatric Nurse', 'Architect'] },
      },
      {
        id: 'mem-2',
        coupleId: coupleMain.id,
        source: 'love_notes',
        prompt: 'I knew you were special when...',
        createdAt: new Date(Date.now() - 2 * 86_400_000).toISOString(),
        entries: [
          {
            userId: maya.id,
            authorName: maya.displayName,
            authorAvatar: maya.avatarUrl,
            text: '...you stayed on the phone through a 2 AM rainstorm sketching the floor plan of a bakery we joked about opening.',
          },
          {
            userId: liam.id,
            authorName: liam.displayName,
            authorAvatar: liam.avatarUrl,
            text: '...you remembered the exact tea I mentioned once three weeks earlier and mailed a tin with a handwritten postcard.',
          },
        ],
      },
      {
        id: 'mem-3',
        coupleId: coupleMain.id,
        source: 'truth_or_dare',
        prompt: 'What memory of us do you replay in your head when you miss me most?',
        createdAt: threeDaysAgo,
        entries: [
          {
            userId: liam.id,
            authorName: liam.displayName,
            authorAvatar: liam.avatarUrl,
            text: 'Walking back from the harbor ferry while sharing one umbrella and laughing because we took the scenic pier route twice.',
          },
        ],
        meta: { mode: 'Sweet Truth' },
      },
    ];

    // Seed one open public Arena Lobby so users can immediately join or spectate
    const openLobbyId = 'arena-open-1';
    const openMatch: ArenaMatchServer = {
      id: openLobbyId,
      code: 'GLOW77',
      hostCoupleId: 'couple-elena-marco',
      gameType: 'sync_showdown',
      isPublic: true,
      status: 'lobby',
      teams: [
        this.buildArenaTeam('couple-elena-marco', true),
        this.buildArenaTeam('couple-sora-dev', true),
      ],
      spectatorUserIds: [],
      currentRound: 0,
      rounds: [],
      createdAt: hourAgo,
    };
    this.arenaMatches.set(openLobbyId, openMatch);

    // Seed Sweet Sanctuary for Maya & Liam so every section feels alive right away
    this.jarNotesByCouple.set(coupleMain.id, [
      {
        id: 'jar-seed-1',
        coupleId: coupleMain.id,
        authorId: liam.id,
        authorName: liam.displayName,
        category: 'sweet',
        text: 'The way your voice softens when you say “goodnight” makes every long shift feel miles shorter.',
        pinned: true,
        createdAt: dayAgo,
      },
      {
        id: 'jar-seed-2',
        coupleId: coupleMain.id,
        authorId: maya.id,
        authorName: maya.displayName,
        category: 'memory',
        text: 'When you drew a tiny lighthouse in the corner of the postcard you mailed me last winter.',
        pinned: false,
        createdAt: twoDaysAgoIso(),
      },
      {
        id: 'jar-seed-3',
        coupleId: coupleMain.id,
        authorId: liam.id,
        authorName: liam.displayName,
        category: 'promise',
        text: 'Next time it rains when we are in the same city, we are skipping errands and dancing in the kitchen.',
        pinned: false,
        createdAt: threeDaysAgo,
      },
      {
        id: 'jar-seed-4',
        coupleId: coupleMain.id,
        authorId: maya.id,
        authorName: maya.displayName,
        category: 'gratitude',
        text: 'Thank you for never rushing our late-night calls, even when you have early blueprints waiting.',
        pinned: false,
        createdAt: hourAgo,
      },
      {
        id: 'jar-seed-5',
        coupleId: coupleMain.id,
        authorId: liam.id,
        authorName: liam.displayName,
        category: 'spicy',
        text: 'I still think about that slow kiss by the harbor steps longer than I admit.',
        pinned: false,
        createdAt: hourAgo,
      },
    ]);

    this.couponsByCouple.set(coupleMain.id, [
      {
        id: 'cpn-seed-1',
        coupleId: coupleMain.id,
        createdByUserId: liam.id,
        createdByName: liam.displayName,
        title: 'Breakfast in bed',
        description: 'Warm cinnamon pancakes, chamomile tea, and zero alarms.',
        status: 'available',
        redeemedAt: null,
        redeemedByName: null,
        fulfilledAt: null,
        createdAt: dayAgo,
      },
      {
        id: 'cpn-seed-2',
        coupleId: coupleMain.id,
        createdByUserId: maya.id,
        createdByName: maya.displayName,
        title: '20-minute shoulder massage',
        description: 'Candlelight, gentle playlist, no phones allowed.',
        status: 'available',
        redeemedAt: null,
        redeemedByName: null,
        fulfilledAt: null,
        createdAt: twoDaysAgoIso(),
      },
      {
        id: 'cpn-seed-3',
        coupleId: coupleMain.id,
        createdByUserId: liam.id,
        createdByName: liam.displayName,
        title: 'Movie night veto',
        description: 'You pick the film and the midnight snacks — zero debate.',
        status: 'redeemed',
        redeemedAt: hourAgo,
        redeemedByName: maya.displayName,
        fulfilledAt: null,
        createdAt: threeDaysAgo,
      },
    ]);

    this.bucketByCouple.set(coupleMain.id, [
      {
        id: 'bkt-seed-1',
        coupleId: coupleMain.id,
        title: 'Watch the sunrise from a coastal lighthouse',
        category: 'travel',
        note: 'Pack a thermos of chai and two warm blankets.',
        completed: false,
        completedAt: null,
        completedByName: null,
        addedByName: liam.displayName,
        createdAt: threeDaysAgo,
      },
      {
        id: 'bkt-seed-2',
        coupleId: coupleMain.id,
        title: 'Bake homemade cinnamon rolls together',
        category: 'cozy',
        note: 'Music up, flour everywhere.',
        completed: false,
        completedAt: null,
        completedByName: null,
        addedByName: maya.displayName,
        createdAt: twoDaysAgoIso(),
      },
      {
        id: 'bkt-seed-3',
        coupleId: coupleMain.id,
        title: 'Stargazing picnic under a meteor shower',
        category: 'date',
        note: 'Bring a constellation chart and hot cocoa.',
        completed: false,
        completedAt: null,
        completedByName: null,
        addedByName: liam.displayName,
        createdAt: dayAgo,
      },
      {
        id: 'bkt-seed-4',
        coupleId: coupleMain.id,
        title: 'First ferry ride & harbour umbrella walk',
        category: 'milestone',
        note: 'We still talk about taking the scenic pier twice.',
        completed: true,
        completedAt: dayAgo,
        completedByName: maya.displayName,
        addedByName: maya.displayName,
        createdAt: threeDaysAgo,
      },
    ]);

    const futureDate = new Date(Date.now() + 30 * 86_400_000).toISOString();
    this.capsulesByCouple.set(coupleMain.id, [
      {
        id: 'cap-seed-1',
        coupleId: coupleMain.id,
        authorId: liam.id,
        authorName: liam.displayName,
        title: 'For the quiet nights apart',
        body: 'Whenever the miles feel too loud, close your eyes and remember how calm everything feels when we laugh on the phone. You are my favorite person in every timezone, Starlight.',
        unlockAt: null,
        openWhen: 'Open when you miss me',
        openedAt: null,
        createdAt: twoDaysAgoIso(),
      },
      {
        id: 'cap-seed-2',
        coupleId: coupleMain.id,
        authorId: maya.id,
        authorName: maya.displayName,
        title: 'One month from tonight',
        body: 'I hope when this opens we are already counting down the final hours until our next airport hug. I love the life we are sketching together.',
        unlockAt: futureDate,
        openWhen: null,
        openedAt: null,
        createdAt: nowIso,
      },
    ]);

    this.moodsByUser.set(maya.id, {
      moodId: 'cozy',
      label: 'Cozy',
      emoji: '☕',
      note: 'Tea in hand, thinking about our next call',
      updatedAt: hourAgo,
    });
    this.moodsByUser.set(liam.id, {
      moodId: 'missing',
      label: 'Missing you',
      emoji: '🥺',
      note: 'Sketching by the window & wishing you were beside me',
      updatedAt: hourAgo,
    });
    this.pingsByCouple.set(coupleMain.id, [
      {
        id: 'ping-seed-1',
        fromUserId: liam.id,
        fromName: liam.displayName,
        presetId: 'thinking',
        label: 'Thinking of you',
        message: 'just paused everything because you crossed my mind.',
        at: hourAgo,
      },
    ]);

    function twoDaysAgoIso() {
      return new Date(Date.now() - 2 * 86_400_000).toISOString();
    }
  }

  public toUserProfile(u: StoredUser): UserProfile {
    return {
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      petName: u.petName,
      profession: u.profession,
      mood: u.mood,
      avatarUrl: u.avatarUrl,
      avatarVersion: u.avatarVersion,
      bannerUrl: u.bannerUrl,
      bannerVersion: u.bannerVersion,
      isAdmin: u.isAdmin,
      lastSeenAt: u.lastSeenAt,
      online: this.onlineUserIds.has(u.id),
      blockedUserIds: [...u.blockedUserIds],
      notificationPrefs: { ...u.notificationPrefs, mutedRoomIds: [...u.notificationPrefs.mutedRoomIds] },
    };
  }

  public getCoupleForUser(userId: string): StoredCouple | null {
    const cid = this.coupleIdByUserId.get(userId);
    return cid ? (this.couples.get(cid) ?? null) : null;
  }

  public getPartnerForUser(userId: string): StoredUser | null {
    const couple = this.getCoupleForUser(userId);
    if (!couple || couple.status !== 'active' || !couple.partnerBId) return null;
    const partnerId = couple.partnerAId === userId ? couple.partnerBId : couple.partnerAId;
    return this.users.get(partnerId) ?? null;
  }

  public toCoupleInfo(couple: StoredCouple, viewerUserId: string): CoupleInfo {
    const partnerId =
      couple.partnerAId === viewerUserId ? couple.partnerBId : couple.partnerAId;
    const partnerUser = partnerId ? this.users.get(partnerId) : null;
    return {
      id: couple.id,
      inviteCode: couple.inviteCode,
      status: couple.status,
      partnerAId: couple.partnerAId,
      partnerBId: couple.partnerBId,
      relationshipStartDate: couple.relationshipStartDate,
      createdAt: couple.createdAt,
      partner: partnerUser ? this.toUserProfile(partnerUser) : null,
    };
  }

  public ensureCoupleGamesInitialized(couple: StoredCouple) {
    if (couple.status !== 'active' || !couple.partnerBId) return;
    if (!couple.lighthouse) {
      couple.lighthouse = this.createLighthouseRound(couple, 1, couple.partnerAId, couple.partnerBId);
    }
    if (!couple.truthOrDare) {
      couple.truthOrDare = this.createTruthOrDareState(1, couple.partnerAId, couple.partnerBId, []);
    }
    if (!couple.heartSync) {
      couple.heartSync = this.createHeartSyncGame();
    }
    if (!couple.loveNotes) {
      couple.loveNotes = this.createLoveNotesGame();
    }
    if (!couple.thisOrThat) {
      couple.thisOrThat = this.createQuickChoiceRound('this_or_that', 0, 0, 0);
    }
    if (!couple.wouldYouRather) {
      couple.wouldYouRather = this.createQuickChoiceRound('would_you_rather', 0, 0, 0);
    }
    if (!couple.canvasStrokes) {
      couple.canvasStrokes = [];
    }
    const coupleRoomId = `room-couple-${couple.id}`;
    if (!this.rooms.has(coupleRoomId)) {
      this.rooms.set(coupleRoomId, {
        id: coupleRoomId,
        type: 'couple',
        name: 'Just us',
        coupleIds: [couple.id],
        createdAt: new Date().toISOString(),
      });
      this.messagesByRoom.set(coupleRoomId, [
        {
          id: `msg-welcome-${couple.id}`,
          roomId: coupleRoomId,
          senderId: 'system',
          senderName: 'Twinlight',
          senderAvatar: '',
          text: 'Your private space is lit. Everything shared here stays just between the two of you.',
          kind: 'system',
          reactions: {},
          readByUserIds: [couple.partnerAId, couple.partnerBId],
          editedAt: null,
          deletedForEveryone: false,
          deletedForUserIds: [],
          createdAt: new Date().toISOString(),
        },
      ]);
    }
  }

  public createLighthouseRound(
    couple: StoredCouple,
    roundNumber: number,
    dialsUserId: string,
    cluesUserId: string,
    overrideTargets?: Record<LighthouseDialKey, number>
  ): LighthouseServerState {
    const targets: Record<LighthouseDialKey, number> = overrideTargets ?? {
      lamp: crypto.randomInt(15, 86),
      tide: crypto.randomInt(15, 86),
      wind: crypto.randomInt(15, 86),
      fog: crypto.randomInt(15, 86),
    };
    const clues: Record<LighthouseDialKey, string> = {
      lamp: generateLighthouseClue('lamp', targets.lamp),
      tide: generateLighthouseClue('tide', targets.tide),
      wind: generateLighthouseClue('wind', targets.wind),
      fog: generateLighthouseClue('fog', targets.fog),
    };

    const userA = this.users.get(couple.partnerAId);
    const userB = couple.partnerBId ? this.users.get(couple.partnerBId) : null;
    const { prompt, formatted } = selectNextCrossDisciplinaryPrompt(
      this.questionBank,
      couple.usedPromptIds,
      userA?.profession ?? 'dreamer',
      userB?.profession ?? 'creator'
    );

    return {
      roundNumber,
      dialsRoleUserId: dialsUserId,
      cluesRoleUserId: cluesUserId,
      dials: { lamp: 50, tide: 50, wind: 50, fog: 50 },
      targets,
      clues,
      solved: false,
      solvedAt: null,
      progressionLog: [],
      reflectionPromptId: prompt.id,
      reflectionQuestion: formatted,
      reflectionAnswers: {},
      reflectionSavedMemoryId: null,
    };
  }

  public updateLighthouseDial(
    couple: StoredCouple,
    userId: string,
    dial: LighthouseDialKey,
    value: number
  ): { solvedJustNow: boolean } {
    this.ensureCoupleGamesInitialized(couple);
    const lh = couple.lighthouse!;
    if (lh.dialsRoleUserId !== userId) {
      throw new Error('Only the dial keeper can turn the dials this round.');
    }
    const clamped = Math.max(0, Math.min(100, Math.round(value)));
    lh.dials[dial] = clamped;
    const cellsLit = calculateDialCellsLit(clamped, lh.targets[dial]);
    const actor = this.users.get(userId);
    lh.progressionLog.push({
      id: `log-${Date.now()}-${crypto.randomInt(100, 999)}`,
      at: new Date().toISOString(),
      actorName: actor?.displayName ?? 'Partner',
      dial,
      value: clamped,
      cellsLit,
    });
    if (lh.progressionLog.length > 40) {
      lh.progressionLog = lh.progressionLog.slice(-40);
    }

    let solvedJustNow = false;
    if (!lh.solved && isLighthouseSolved(lh.dials, lh.targets)) {
      lh.solved = true;
      lh.solvedAt = new Date().toISOString();
      solvedJustNow = true;
      if (lh.reflectionPromptId && !couple.usedPromptIds.includes(lh.reflectionPromptId)) {
        couple.usedPromptIds.push(lh.reflectionPromptId);
      }
    }
    return { solvedJustNow };
  }

  public createTruthOrDareState(
    roundNumber: number,
    answererUserId: string,
    askerUserId: string,
    usedPromptIds: string[]
  ): TruthOrDareState {
    return {
      roundNumber,
      mode: 'sweet',
      answererUserId,
      askerUserId,
      choice: null,
      selectedPromptId: null,
      selectedPromptText: null,
      answerText: null,
      didIt: false,
      revealed: false,
      usedPromptIds: [...usedPromptIds],
      savedMemoryId: null,
    };
  }

  public createHeartSyncGame(): HeartSyncState {
    const pool = this.questionBank.filter((q) => q.category === 'heart_sync' && !q.retired && q.options);
    const shuffled = [...pool].sort(() => crypto.randomInt(-1, 2));
    const chosen = shuffled.slice(0, 5);
    return {
      gameId: `hs-${Date.now()}`,
      currentRound: 0,
      score: 0,
      finished: false,
      rounds: chosen.map((q) => ({
        promptId: q.id,
        question: q.text,
        options: q.options ?? ['Option A', 'Option B', 'Option C', 'Option D'],
        picks: {},
        revealed: false,
        matched: false,
      })),
    };
  }

  public createLoveNotesGame(): LoveNotesState {
    const pool = this.questionBank.filter((q) => q.category === 'love_notes' && !q.retired);
    const shuffled = [...pool].sort(() => crypto.randomInt(-1, 2));
    const chosen = shuffled.slice(0, 3);
    return {
      gameId: `ln-${Date.now()}`,
      currentRound: 0,
      finished: false,
      rounds: chosen.map((q) => ({
        promptId: q.id,
        stem: q.text,
        notes: {},
        revealed: false,
        savedMemoryId: null,
      })),
    };
  }

  public createQuickChoiceRound(
    gameKey: QuickChoiceGameKey,
    roundIndex: number,
    totalMatches: number,
    totalPlayed: number
  ): QuickChoiceRoundState {
    const deck = gameKey === 'this_or_that' ? THIS_OR_THAT_DECK : WOULD_YOU_RATHER_DECK;
    const safeIdx = ((roundIndex % deck.length) + deck.length) % deck.length;
    const card = deck[safeIdx];
    return {
      gameKey,
      roundIndex: safeIdx,
      totalMatches,
      totalPlayed,
      prompt: card.prompt,
      optionA: card.a,
      optionB: card.b,
      picks: {},
      revealed: false,
      matched: false,
    };
  }

  public buildArenaTeam(coupleId: string, isBotTeam = false): ArenaTeam {
    const c = this.couples.get(coupleId);
    if (!c || !c.partnerBId) {
      throw new Error('Active couple required for Couples Arena.');
    }
    const pa = this.users.get(c.partnerAId)!;
    const pb = this.users.get(c.partnerBId)!;
    return {
      coupleId: c.id,
      teamName: `${pa.petName} & ${pb.petName}`,
      partnerA: { id: pa.id, displayName: pa.displayName, petName: pa.petName, avatarUrl: pa.avatarUrl },
      partnerB: { id: pb.id, displayName: pb.displayName, petName: pb.petName, avatarUrl: pb.avatarUrl },
      score: 0,
      isBotTeam,
    };
  }

  public buildArenaRounds(gameType: ArenaGameType, teams: ArenaTeam[]): ArenaRoundServer[] {
    const source =
      gameType === 'sync_showdown'
        ? ARENA_SYNC_QUESTIONS
        : gameType === 'know_me'
          ? ARENA_KNOW_ME_QUESTIONS
          : gameType === 'love_trivia'
            ? ARENA_LOVE_TRIVIA
            : ARENA_RAPID_STORY;

    const picked = [...source].sort(() => crypto.randomInt(-1, 2)).slice(0, 6);
    const nowIso = new Date().toISOString();

    return picked.map((q, index) => {
      let subjectByTeam: Record<string, string> | undefined;
      let questionText = q.question;
      if (gameType === 'know_me') {
        subjectByTeam = {};
        for (const t of teams) {
          subjectByTeam[t.coupleId] = index % 2 === 0 ? t.partnerA.id : t.partnerB.id;
        }
        questionText = q.question.replace(/\{subject\}/g, 'your partner');
      }
      return {
        index,
        question: questionText,
        options: q.options,
        correctOptionIndex: q.correctOptionIndex,
        subjectByTeam,
        picks: {},
        revealed: false,
        startedAt: nowIso,
        pointsAwarded: {},
      };
    });
  }

  public autoFillBotPicksForArenaRound(match: ArenaMatchServer, round: ArenaRoundServer) {
    for (const team of match.teams) {
      if (!team.isBotTeam) continue;
      if (round.picks[team.partnerA.id] === undefined) {
        const pickA =
          match.gameType === 'love_trivia' && round.correctOptionIndex !== undefined && crypto.randomInt(0, 10) < 7
            ? round.correctOptionIndex
            : crypto.randomInt(0, round.options.length);
        round.picks[team.partnerA.id] = pickA;
      }
      if (round.picks[team.partnerB.id] === undefined) {
        const matchRoll = crypto.randomInt(0, 10) < 6;
        const pickB =
          match.gameType === 'love_trivia' && round.correctOptionIndex !== undefined && crypto.randomInt(0, 10) < 6
            ? round.correctOptionIndex
            : matchRoll
              ? round.picks[team.partnerA.id]
              : crypto.randomInt(0, round.options.length);
        round.picks[team.partnerB.id] = pickB;
      }
    }
  }

  public scoreAndRevealArenaRound(match: ArenaMatchServer) {
    const round = match.rounds[match.currentRound];
    if (!round || round.revealed) return;
    round.revealed = true;
    round.pointsAwarded = {};

    for (const team of match.teams) {
      let pts = 0;
      const pickA = round.picks[team.partnerA.id];
      const pickB = round.picks[team.partnerB.id];

      if (match.gameType === 'love_trivia') {
        if (pickA !== undefined && pickA === round.correctOptionIndex) pts += 1;
        if (pickB !== undefined && pickB === round.correctOptionIndex) pts += 1;
      } else {
        // sync_showdown, know_me, rapid_story -> point when partner picks match
        if (pickA !== undefined && pickB !== undefined && pickA === pickB) {
          pts += 1;
        }
      }
      round.pointsAwarded[team.coupleId] = pts;
      team.score += pts;
    }

    if (match.currentRound >= match.rounds.length - 1) {
      match.status = 'finished';
      const maxScore = Math.max(...match.teams.map((t) => t.score));
      for (const team of match.teams) {
        const prev = this.leaderboard.get(team.coupleId) ?? {
          coupleId: team.coupleId,
          teamName: team.teamName,
          partnerAName: team.partnerA.displayName,
          partnerAAvatar: team.partnerA.avatarUrl,
          partnerBName: team.partnerB.displayName,
          partnerBAvatar: team.partnerB.avatarUrl,
          wins: 0,
          totalPoints: 0,
          gamesPlayed: 0,
        };
        prev.gamesPlayed += 1;
        prev.totalPoints += team.score;
        if (team.score === maxScore && maxScore > 0) prev.wins += 1;
        this.leaderboard.set(team.coupleId, prev);
      }
    }
  }

  public userBelongsToRoom(userId: string, roomId: string): boolean {
    const room = this.rooms.get(roomId);
    if (!room) return false;
    if (room.type === 'general') return true;
    const coupleId = this.coupleIdByUserId.get(userId);
    if (!coupleId) return false;
    return room.coupleIds.includes(coupleId);
  }

  public getRoomsForUser(userId: string): StoredChatRoom[] {
    const coupleId = this.coupleIdByUserId.get(userId);
    const list: StoredChatRoom[] = [];
    for (const room of this.rooms.values()) {
      if (room.type === 'general') {
        list.push(room);
      } else if (coupleId && room.coupleIds.includes(coupleId)) {
        list.push(room);
      }
    }
    const order: Record<ChatRoomType, number> = { couple: 0, group: 1, general: 2 };
    return list.sort((a, b) => order[a.type] - order[b.type]);
  }
}

export const store = new TwinlightStore();
