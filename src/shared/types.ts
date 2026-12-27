export type NavTab = 'play' | 'arena' | 'chat' | 'us' | 'memories' | 'me';
export type ThemeMode = 'dark' | 'light';
export type AppLanguage = 'en' | 'fr' | 'es';
export type DifficultyLevel = 'Gentle' | 'Deep' | 'Playful';

export interface NotificationPrefs {
  coupleMessages: boolean;
  groupMessages: boolean;
  incomingCalls: boolean;
  duoGameNudges: boolean;
  arenaEvents: boolean;
  puzzleEvents: boolean;
  dailyLighthouseReminder: boolean;
  mutedRoomIds: string[];
}

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  petName: string; // What their lover calls them
  profession: string;
  mood: string;
  avatarUrl: string;
  avatarVersion: number;
  bannerUrl: string;
  bannerVersion: number;
  isAdmin: boolean;
  lastSeenAt: string;
  online: boolean;
  blockedUserIds: string[];
  notificationPrefs: NotificationPrefs;
}

export interface SessionInfo {
  id: string;
  createdAt: string;
  lastUsedAt: string;
  expiresAt: string;
  userAgent: string;
  isCurrent: boolean;
}

export interface CoupleInfo {
  id: string;
  inviteCode: string;
  status: 'pending' | 'active';
  partnerAId: string;
  partnerBId: string | null;
  relationshipStartDate: string | null; // YYYY-MM-DD
  createdAt: string;
  partner?: UserProfile | null;
}

export type LighthouseDialKey = 'lamp' | 'tide' | 'wind' | 'fog';

export interface LighthouseLogEntry {
  id: string;
  at: string;
  actorName: string;
  dial: LighthouseDialKey;
  value: number;
  cellsLit: number;
}

export interface LighthouseServerState {
  roundNumber: number;
  dialsRoleUserId: string; // Player One: sees dials + 5-cell proximity grid, NEVER targets or clues
  cluesRoleUserId: string; // Player Two: sees written clues ONLY, NEVER exact target numbers
  dials: Record<LighthouseDialKey, number>;
  targets: Record<LighthouseDialKey, number>;
  clues: Record<LighthouseDialKey, string>;
  solved: boolean;
  solvedAt: string | null;
  progressionLog: LighthouseLogEntry[];
  reflectionPromptId: string | null;
  reflectionQuestion: string | null;
  reflectionAnswers: Record<string, string>; // userId -> answer (hidden until both answer)
  reflectionSavedMemoryId: string | null;
}

export interface LighthouseClientView {
  roundNumber: number;
  role: 'dials' | 'clues';
  partnerName: string;
  dials: Record<LighthouseDialKey, number>;
  cellsLit: Record<LighthouseDialKey, number>; // 0..5 cells per dial
  clues: Record<LighthouseDialKey, string> | null; // ONLY populated for role === 'clues'
  solved: boolean;
  solvedAt: string | null;
  progressionLog: LighthouseLogEntry[];
  reflectionQuestion: string | null;
  myReflectionAnswer: string | null;
  partnerHasAnswered: boolean;
  partnerReflectionAnswer: string | null; // ONLY populated once both answered
  reflectionSavedMemoryId: string | null;
}

export type TodMode = 'sweet' | 'flirty';
export type TodChoice = 'truth' | 'dare';

export interface TruthOrDareState {
  roundNumber: number;
  mode: TodMode;
  answererUserId: string;
  askerUserId: string;
  choice: TodChoice | null;
  selectedPromptId: string | null;
  selectedPromptText: string | null;
  answerText: string | null;
  didIt: boolean;
  revealed: boolean;
  usedPromptIds: string[];
  savedMemoryId: string | null;
}

export interface TruthOrDareClientView {
  roundNumber: number;
  mode: TodMode;
  myRole: 'answerer' | 'asker';
  answererName: string;
  askerName: string;
  choice: TodChoice | null;
  promptChoices: Array<{ id: string; text: string }> | null; // ONLY populated for asker when choice picked and not yet selected
  selectedPromptText: string | null;
  answerText: string | null;
  didIt: boolean;
  revealed: boolean;
  savedMemoryId: string | null;
}

export interface HeartSyncRound {
  promptId: string;
  question: string;
  options: string[];
  picks: Record<string, number>; // userId -> optionIndex
  revealed: boolean;
  matched: boolean;
}

export interface HeartSyncState {
  gameId: string;
  currentRound: number; // 0..4
  rounds: HeartSyncRound[];
  score: number;
  finished: boolean;
}

export interface HeartSyncClientView {
  gameId: string;
  currentRound: number;
  totalRounds: number;
  score: number;
  finished: boolean;
  resultMessage: string | null;
  rounds: Array<{
    promptId: string;
    question: string;
    options: string[];
    myPick: number | null;
    partnerPicked: boolean;
    partnerPick: number | null; // null until revealed
    revealed: boolean;
    matched: boolean;
  }>;
}

export interface LoveNotesRound {
  promptId: string;
  stem: string;
  notes: Record<string, string>; // userId -> text
  revealed: boolean;
  savedMemoryId: string | null;
}

export interface LoveNotesState {
  gameId: string;
  currentRound: number; // 0..2
  rounds: LoveNotesRound[];
  finished: boolean;
}

export interface LoveNotesClientView {
  gameId: string;
  currentRound: number;
  totalRounds: number;
  finished: boolean;
  rounds: Array<{
    promptId: string;
    stem: string;
    myNote: string | null;
    partnerWrote: boolean;
    partnerNote: string | null; // null until revealed
    revealed: boolean;
  }>;
}

export type ArenaGameType = 'sync_showdown' | 'know_me' | 'love_trivia' | 'rapid_story';

export interface ArenaTeam {
  coupleId: string;
  teamName: string;
  partnerA: { id: string; displayName: string; petName: string; avatarUrl: string };
  partnerB: { id: string; displayName: string; petName: string; avatarUrl: string };
  score: number;
  isBotTeam?: boolean;
}

export interface ArenaRoundServer {
  index: number;
  question: string;
  options: string[];
  correctOptionIndex?: number; // For love_trivia
  subjectByTeam?: Record<string, string>; // For know_me: coupleId -> subject userId
  picks: Record<string, number>; // userId -> optionIndex
  revealed: boolean;
  startedAt: string;
  pointsAwarded: Record<string, number>; // coupleId -> points earned this round
}

export interface ArenaMatchServer {
  id: string;
  code: string;
  hostCoupleId: string;
  gameType: ArenaGameType;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  teams: ArenaTeam[];
  spectatorUserIds: string[];
  currentRound: number;
  rounds: ArenaRoundServer[];
  createdAt: string;
}

export interface ArenaMatchClientView {
  id: string;
  code: string;
  hostCoupleId: string;
  gameType: ArenaGameType;
  isPublic: boolean;
  status: 'lobby' | 'playing' | 'finished';
  teams: ArenaTeam[];
  spectatorCount: number;
  amISpectator: boolean;
  myCoupleId: string | null;
  currentRound: number;
  totalRounds: number;
  canForceContinue: boolean; // True after 45 seconds of round start
  secondsElapsedInRound: number;
  round: {
    index: number;
    question: string;
    options: string[];
    correctOptionIndex: number | null; // Only visible once revealed
    myRoleInKnowMe: 'subject' | 'guesser' | null;
    myPick: number | null;
    lockedPlayerIds: string[];
    picks: Record<string, number> | null; // Null until revealed
    revealed: boolean;
    pointsAwarded: Record<string, number>;
  } | null;
}

export interface LeaderboardEntry {
  coupleId: string;
  teamName: string;
  partnerAName: string;
  partnerAAvatar: string;
  partnerBName: string;
  partnerBAvatar: string;
  wins: number;
  totalPoints: number;
  gamesPlayed: number;
}

export type ChatRoomType = 'couple' | 'group' | 'general';

export interface ChatRoomSummary {
  id: string;
  type: ChatRoomType;
  name: string;
  inviteCode?: string;
  coupleCount?: number;
  maxCouples?: number;
  unreadCount: number;
  muted: boolean;
  lastMessagePreview: string;
  lastMessageAt: string | null;
  partnerProfile?: UserProfile | null;
  activeCallCount: number;
}

export interface ChatAttachment {
  id: string;
  kind: 'photo' | 'video' | 'voice';
  mimeType: string;
  sizeBytes: number;
  signedUrl: string;
  durationSec?: number;
  caption?: string;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  kind: 'text' | 'media' | 'call_log' | 'system';
  attachment?: ChatAttachment | null;
  replyTo?: {
    messageId: string;
    senderName: string;
    snippet: string;
  } | null;
  forwarded?: boolean;
  reactions: Record<string, string[]>; // emoji -> userIds[]
  readByUserIds: string[];
  editedAt: string | null;
  deletedForEveryone: boolean;
  deletedForUserIds: string[];
  linkPreview?: {
    url: string;
    host: string;
    title: string;
  } | null;
  createdAt: string;
}

export interface VoiceCallParticipant {
  userId: string;
  displayName: string;
  avatarUrl: string;
  muted: boolean;
  speaking: boolean;
  joinedAt: string;
  lastHeartbeatAt: string;
}

export interface VoiceCallRoomState {
  callId: string;
  roomId: string;
  roomName: string;
  roomType: ChatRoomType;
  startedByUserId: string;
  startedByName: string;
  startedAt: string;
  participants: VoiceCallParticipant[];
  ringingTargetUserId: string | null;
}

export interface MemoryItem {
  id: string;
  coupleId: string;
  source: 'lighthouse' | 'truth_or_dare' | 'love_notes' | 'milestone' | 'bucket_list' | 'canvas';
  prompt: string;
  createdAt: string;
  imageDataUrl?: string;
  entries: Array<{
    userId: string;
    authorName: string;
    authorAvatar: string;
    text: string;
  }>;
  meta?: {
    roundNumber?: number;
    mode?: string;
    professions?: [string, string];
  };
}

export interface QuestionBankItem {
  id: string;
  category: 'cross_disciplinary' | 'tod_sweet_truth' | 'tod_flirty_truth' | 'tod_sweet_dare' | 'tod_flirty_dare' | 'heart_sync' | 'love_notes';
  difficulty: DifficultyLevel;
  text: string;
  options?: string[];
  professionPair?: [string, string];
  retired: boolean;
}

export interface ChatReport {
  id: string;
  roomId: string;
  messageId: string;
  messageSnippet: string;
  reportedByUserId: string;
  reportedByName: string;
  reason: string;
  createdAt: string;
  resolved: boolean;
}

// =============================================================================
// SWEET SANCTUARY ("US") & EXTRA COUPLE FEATURES
// =============================================================================

export type LoveJarCategory = 'sweet' | 'memory' | 'promise' | 'spicy' | 'gratitude';

export interface LoveJarNote {
  id: string;
  coupleId: string;
  authorId: string;
  authorName: string;
  category: LoveJarCategory;
  text: string;
  pinned: boolean;
  createdAt: string;
}

export type CouponStatus = 'available' | 'redeemed' | 'fulfilled';

export interface LoveCoupon {
  id: string;
  coupleId: string;
  createdByUserId: string;
  createdByName: string;
  title: string;
  description: string;
  status: CouponStatus;
  redeemedAt: string | null;
  redeemedByName: string | null;
  fulfilledAt: string | null;
  createdAt: string;
}

export type BucketCategory = 'date' | 'travel' | 'cozy' | 'milestone';

export interface BucketListItem {
  id: string;
  coupleId: string;
  title: string;
  category: BucketCategory;
  note: string;
  completed: boolean;
  completedAt: string | null;
  completedByName: string | null;
  addedByName: string;
  createdAt: string;
}

export interface TimeCapsuleItem {
  id: string;
  coupleId: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string;
  unlockAt: string | null;
  openWhen: string | null;
  openedAt: string | null;
  createdAt: string;
}

export interface TimeCapsuleClientItem {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  body: string | null; // Hidden server-side until unlocked
  unlocked: boolean;
  unlockAt: string | null;
  openWhen: string | null;
  openedAt: string | null;
  createdAt: string;
}

export interface MoodOption {
  id: string;
  label: string;
  emoji: string;
}

export interface PingPreset {
  id: string;
  label: string;
  message: string;
}

export interface SweetRitualPing {
  id: string;
  fromUserId: string;
  fromName: string;
  presetId: string;
  label: string;
  message: string;
  at: string;
}

export interface PartnerMoodState {
  moodId: string;
  label: string;
  emoji: string;
  note: string;
  updatedAt: string;
}

export type QuickChoiceGameKey = 'this_or_that' | 'would_you_rather';

export interface QuickChoiceRoundState {
  gameKey: QuickChoiceGameKey;
  roundIndex: number;
  totalMatches: number;
  totalPlayed: number;
  prompt: string;
  optionA: string;
  optionB: string;
  picks: Record<string, 'a' | 'b'>;
  revealed: boolean;
  matched: boolean;
}

export interface QuickChoiceClientView {
  gameKey: QuickChoiceGameKey;
  roundIndex: number;
  totalMatches: number;
  totalPlayed: number;
  prompt: string;
  optionA: string;
  optionB: string;
  myPick: 'a' | 'b' | null;
  partnerPicked: boolean;
  partnerPick: 'a' | 'b' | null;
  revealed: boolean;
  matched: boolean;
}

export interface CanvasPoint {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

export interface CanvasStroke {
  id: string;
  userId: string;
  color: string;
  size: number;
  eraser?: boolean;
  points: CanvasPoint[];
}

export interface SweetSanctuaryOverview {
  jarNotes: LoveJarNote[];
  coupons: LoveCoupon[];
  bucketItems: BucketListItem[];
  capsules: TimeCapsuleClientItem[];
  moodsByUserId: Record<string, PartnerMoodState>;
  recentPings: SweetRitualPing[];
  pingCountToday: number;
  relationshipStartDate: string | null;
}
