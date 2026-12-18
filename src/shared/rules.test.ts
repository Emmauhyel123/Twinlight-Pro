import test from 'node:test';
import assert from 'node:assert/strict';
import { buildInitialQuestionBank } from './content';
import {
  calculateAnniversaryStats,
  calculateDialCellsLit,
  canEditMessage,
  checkSlidingWindowRateLimit,
  extractSafeLinkPreview,
  filterProfanity,
  formatCrossDisciplinaryPrompt,
  generateLighthouseClue,
  isLighthouseSolved,
  projectArenaForUser,
  projectHeartSyncForUser,
  projectLighthouseForUser,
  projectLoveNotesForUser,
  projectTruthOrDareForUser,
  selectNextCrossDisciplinaryPrompt,
  validatePassword,
  validateUsername,
} from './rules';
import type {
  ArenaMatchServer,
  HeartSyncState,
  LighthouseServerState,
  LoveNotesState,
  TruthOrDareState,
} from './types';

test('question bank has at least 100 cross-disciplinary prompts and 30+ items per duo game list', () => {
  const bank = buildInitialQuestionBank();
  const cd = bank.filter((q) => q.category === 'cross_disciplinary');
  const tst = bank.filter((q) => q.category === 'tod_sweet_truth');
  const tft = bank.filter((q) => q.category === 'tod_flirty_truth');
  const tsd = bank.filter((q) => q.category === 'tod_sweet_dare');
  const tfd = bank.filter((q) => q.category === 'tod_flirty_dare');
  const hs = bank.filter((q) => q.category === 'heart_sync');
  const ln = bank.filter((q) => q.category === 'love_notes');

  assert.ok(cd.length >= 100, `Expected >= 100 cross-disciplinary prompts, got ${cd.length}`);
  assert.ok(tst.length >= 30);
  assert.ok(tft.length >= 30);
  assert.ok(tsd.length >= 30);
  assert.ok(tfd.length >= 30);
  assert.ok(hs.length >= 30);
  assert.ok(ln.length >= 30);
});

test('Lighthouse secret-hiding: Player One never receives targets or clues, Player Two never receives exact targets', () => {
  const state: LighthouseServerState = {
    roundNumber: 1,
    dialsRoleUserId: 'u1',
    cluesRoleUserId: 'u2',
    dials: { lamp: 50, tide: 50, wind: 50, fog: 50 },
    targets: { lamp: 73, tide: 28, wind: 64, fog: 17 },
    clues: {
      lamp: generateLighthouseClue('lamp', 73),
      tide: generateLighthouseClue('tide', 28),
      wind: generateLighthouseClue('wind', 64),
      fog: generateLighthouseClue('fog', 17),
    },
    solved: false,
    solvedAt: null,
    progressionLog: [],
    reflectionPromptId: 'cd-1',
    reflectionQuestion: 'Sample reflection?',
    reflectionAnswers: { u1: 'My secret answer' },
    reflectionSavedMemoryId: null,
  };

  // Clues must never leak exact target numbers
  assert.ok(!state.clues.lamp.includes('73'));
  assert.ok(!state.clues.tide.includes('28'));
  assert.ok(!state.clues.wind.includes('64'));
  assert.ok(!state.clues.fog.includes('17'));

  const p1View = projectLighthouseForUser(state, 'u1', 'Liam');
  assert.equal(p1View.role, 'dials');
  assert.equal(p1View.clues, null);
  assert.equal('targets' in (p1View as unknown as Record<string, unknown>), false);

  const p2View = projectLighthouseForUser(state, 'u2', 'Maya');
  assert.equal(p2View.role, 'clues');
  assert.ok(p2View.clues !== null);
  assert.equal('targets' in (p2View as unknown as Record<string, unknown>), false);
  // Reflection answer stays hidden until both answer
  assert.equal(p2View.partnerHasAnswered, true);
  assert.equal(p2View.partnerReflectionAnswer, null);

  // Once both answer, both can read each other's answer
  state.reflectionAnswers.u2 = 'Partner answer';
  const p2After = projectLighthouseForUser(state, 'u2', 'Maya');
  assert.equal(p2After.partnerReflectionAnswer, 'My secret answer');
});

test('Lighthouse proximity cells and 5% solve threshold', () => {
  assert.equal(calculateDialCellsLit(70, 75), 5);
  assert.equal(calculateDialCellsLit(65, 75), 4);
  assert.equal(calculateDialCellsLit(10, 85), 0);

  const targets = { lamp: 72, tide: 30, wind: 60, fog: 20 };
  assert.equal(isLighthouseSolved({ lamp: 76, tide: 25, wind: 65, fog: 16 }, targets), true);
  assert.equal(isLighthouseSolved({ lamp: 78, tide: 30, wind: 60, fog: 20 }, targets), false);
});

test('Truth or Dare hides prompt list from answerer and shows 10 unused prompts to asker', () => {
  const bank = buildInitialQuestionBank();
  const state: TruthOrDareState = {
    roundNumber: 1,
    mode: 'sweet',
    answererUserId: 'u1',
    askerUserId: 'u2',
    choice: 'truth',
    selectedPromptId: null,
    selectedPromptText: null,
    answerText: null,
    didIt: false,
    revealed: false,
    usedPromptIds: ['tst-1'],
    savedMemoryId: null,
  };

  const answererView = projectTruthOrDareForUser(state, 'u1', { u1: 'Maya', u2: 'Liam' }, bank);
  assert.equal(answererView.promptChoices, null);

  const askerView = projectTruthOrDareForUser(state, 'u2', { u1: 'Maya', u2: 'Liam' }, bank);
  assert.ok(askerView.promptChoices);
  assert.equal(askerView.promptChoices.length, 10);
  assert.equal(askerView.promptChoices.some((p) => p.id === 'tst-1'), false);
});

test('Heart Sync and Love Notes hide partner secrets until both lock in', () => {
  const hs: HeartSyncState = {
    gameId: 'hs-1',
    currentRound: 0,
    score: 0,
    finished: false,
    rounds: [
      {
        promptId: 'hs-1',
        question: 'Q?',
        options: ['A', 'B', 'C', 'D'],
        picks: { u2: 2 },
        revealed: false,
        matched: false,
      },
    ],
  };

  const hsViewHidden = projectHeartSyncForUser(hs, 'u1', 'u2');
  assert.equal(hsViewHidden.rounds[0].partnerPicked, true);
  assert.equal(hsViewHidden.rounds[0].partnerPick, null);

  hs.rounds[0].picks.u1 = 2;
  hs.rounds[0].revealed = true;
  hs.rounds[0].matched = true;
  const hsViewRevealed = projectHeartSyncForUser(hs, 'u1', 'u2');
  assert.equal(hsViewRevealed.rounds[0].partnerPick, 2);

  const ln: LoveNotesState = {
    gameId: 'ln-1',
    currentRound: 0,
    finished: false,
    rounds: [
      {
        promptId: 'ln-1',
        stem: 'I knew you were special when...',
        notes: { u2: 'You laughed at my terrible pun.' },
        revealed: false,
        savedMemoryId: null,
      },
    ],
  };

  const lnHidden = projectLoveNotesForUser(ln, 'u1', 'u2');
  assert.equal(lnHidden.rounds[0].partnerWrote, true);
  assert.equal(lnHidden.rounds[0].partnerNote, null);
});

test('Arena hides all picks until revealed and enables 45-second timeout continuation', () => {
  const startMs = Date.UTC(2026, 5, 1, 12, 0, 0);
  const match: ArenaMatchServer = {
    id: 'm1',
    code: 'ARENA1',
    hostCoupleId: 'c1',
    gameType: 'love_trivia',
    isPublic: true,
    status: 'playing',
    teams: [
      {
        coupleId: 'c1',
        teamName: 'Maya & Liam',
        partnerA: { id: 'u1', displayName: 'Maya', petName: 'Starlight', avatarUrl: '' },
        partnerB: { id: 'u2', displayName: 'Liam', petName: 'Sunbeam', avatarUrl: '' },
        score: 0,
      },
    ],
    spectatorUserIds: [],
    currentRound: 0,
    rounds: [
      {
        index: 0,
        question: 'Trivia?',
        options: ['A', 'B', 'C', 'D'],
        correctOptionIndex: 1,
        picks: { u2: 1 },
        revealed: false,
        startedAt: new Date(startMs).toISOString(),
        pointsAwarded: {},
      },
    ],
    createdAt: new Date(startMs).toISOString(),
  };

  const at20s = projectArenaForUser(match, 'u1', 'c1', startMs + 20_000);
  assert.equal(at20s.round?.picks, null);
  assert.equal(at20s.round?.correctOptionIndex, null);
  assert.equal(at20s.canForceContinue, false);

  const at46s = projectArenaForUser(match, 'u1', 'c1', startMs + 46_000);
  assert.equal(at46s.canForceContinue, true);
});

test('Validation, profanity filter, rate limiting, edit window, link preview, and anniversary stats', () => {
  assert.equal(validateUsername('maya_01'), null);
  assert.notEqual(validateUsername('ab'), null);
  assert.notEqual(validateUsername('bad name!'), null);
  assert.equal(validatePassword('secret123'), null);
  assert.notEqual(validatePassword('12345'), null);

  const filtered = filterProfanity('What the fuck is this');
  assert.equal(filtered.flagged, true);
  assert.ok(!filtered.cleaned.toLowerCase().includes('fuck'));

  // Rate limit: 8 in 10 seconds
  let stamps: number[] = [];
  for (let i = 0; i < 8; i++) {
    const r = checkSlidingWindowRateLimit(stamps, 1000 + i * 100, 8, 10_000);
    assert.equal(r.allowed, true);
    stamps = r.nextTimestamps;
  }
  const ninth = checkSlidingWindowRateLimit(stamps, 2000, 8, 10_000);
  assert.equal(ninth.allowed, false);

  // Edit window 15 minutes
  const now = Date.UTC(2026, 5, 1, 12, 20, 0);
  assert.equal(canEditMessage(new Date(now - 10 * 60_000).toISOString(), now), true);
  assert.equal(canEditMessage(new Date(now - 16 * 60_000).toISOString(), now), false);

  // Safe URL preview rejects javascript:
  assert.equal(extractSafeLinkPreview('Click javascript:alert(1)'), null);
  const preview = extractSafeLinkPreview('Look at https://example.com/romantic-lighthouse');
  assert.equal(preview?.host, 'example.com');

  // Cross-disciplinary profession formatting & never-repeat
  const bank = buildInitialQuestionBank();
  const formatted = formatCrossDisciplinaryPrompt('A {p1} and a {p2} build together', 'Nurse', 'Architect');
  assert.equal(formatted, 'A nurse and a architect build together');
  const first = selectNextCrossDisciplinaryPrompt(bank, [], 'Nurse', 'Architect');
  const second = selectNextCrossDisciplinaryPrompt(bank, [first.prompt.id], 'Nurse', 'Architect');
  assert.notEqual(first.prompt.id, second.prompt.id);

  // Anniversary stats
  const stats = calculateAnniversaryStats('2024-06-01', new Date(Date.UTC(2026, 5, 1)));
  assert.equal(stats?.yearsCompleted, 2);
  assert.equal(stats?.daysUntilNextAnniversary, 0);
});
