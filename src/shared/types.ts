export type NavTab = 'play' | 'arena' | 'chat' | 'memories' | 'me';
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
  source: 'lighthouse' | 'truth_or_dare' | 'love_notes' | 'milestone';
  prompt: string;
  createdAt: string;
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
