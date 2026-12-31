import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildStudentContextSnapshot,
  computeMissionSessionStats,
  computeMissionXp,
  computeWordMatchReport,
  formatUserFriendlyMissionError,
  generateVocabQuizQuestions,
  getMissionSessionDocId,
  mergeRefreshedMissions,
  normalizeDailyMissions,
  normalizeMistakeKey,
  validateMissionCompletion,
} from './learningLabs.js';

test('computeMissionXp rejects unverified or low-effort submissions', () => {
  assert.equal(computeMissionXp({ difficulty: 'medium', score: 95, verified: false }), 0);
  assert.equal(computeMissionXp({ difficulty: 'difficult', score: 20, verified: true }), 0);
  assert.equal(computeMissionXp({ difficulty: 'easy', score: 90, baseXp: 40, verified: true }), 55);
  assert.equal(computeMissionXp({ difficulty: 'medium', score: 75, baseXp: 50, verified: true }), 50);
  assert.equal(computeMissionXp({ difficulty: 'medium', score: 45, baseXp: 50, verified: true }), 35);
});

test('validateMissionCompletion requires both submission and AI evaluation', () => {
  assert.equal(validateMissionCompletion({ userSubmission: '', evaluation: { score: 80 } }).valid, false);
  assert.equal(validateMissionCompletion({ userSubmission: 'Yesterday I went to school.', evaluation: null }).valid, false);
  assert.equal(
    validateMissionCompletion({ userSubmission: 'Yesterday I went to school.', evaluation: { score: 82 } }).valid,
    true
  );
});

test('getMissionSessionDocId produces firestore-safe deterministic keys', () => {
  const id = getMissionSessionDocId('user/123+abc', '2026-12-29');
  assert.equal(id, 'user123abc_20261229_missions');
  assert.match(id, /^[a-zA-Z0-9_-]+$/);
});

test('computeWordMatchReport performs honest word-level comparison without fake phonemes', () => {
  const report = computeWordMatchReport(
    'Could you please repeat that slowly?',
    'Could you repeat that please now'
  );
  assert.equal(report.matchedCount, 5);
  assert.equal(report.targetCount, 6);
  assert.equal(report.matchPercent, 83);
  assert.deepEqual(report.missingWords, ['slowly']);
  assert.deepEqual(report.extraWords, ['now']);
});

test('normalizeMistakeKey deduplicates case and punctuation variations', () => {
  const k1 = normalizeMistakeKey('Verb Tense', 'Yesterday I go to school.');
  const k2 = normalizeMistakeKey('verb tense', 'yesterday   i go to school!');
  assert.equal(k1, k2);
});

test('buildStudentContextSnapshot unifies class, LSRW levels, goals, and top mistakes', () => {
  const ctx = buildStudentContextSnapshot({
    profile: { educationStage: 'Engineering', preferredLanguage: 'Telugu', learningGoals: ['Placements'] },
    skillProfile: { speakingScore: 35, speakingLevel: 'Elementary', writingScore: 72, writingLevel: 'Intermediate' },
    mistakes: [
      { category: 'Preposition', original: 'good in English', corrected: 'good at English', occurrences: 4, resolved: false },
      { category: 'Tense', original: 'I gone', corrected: 'I went', occurrences: 1, resolved: true },
    ],
  });
  assert.equal(ctx.stageId, 'engineering');
  assert.equal(ctx.preferredLanguage, 'Telugu');
  assert.equal(ctx.recentMistakes.length, 1);
  assert.ok(ctx.recentMistakes[0].includes('good in English'));
});

test('computeMissionSessionStats tracks only verified completed missions', () => {
  const stats = computeMissionSessionStats([
    { status: 'completed', verified: true, score: 80, xpReward: 50, xpAwarded: 50 },
    { status: 'completed', verified: false, score: 100, xpReward: 50, xpAwarded: 0 },
    { status: 'pending', verified: false, score: null, xpReward: 40, xpAwarded: 0 },
  ]);
  assert.equal(stats.completedCount, 1);
  assert.equal(stats.totalCount, 3);
  assert.equal(stats.averageScore, 80);
  assert.equal(stats.xpEarned, 50);
  assert.equal(stats.isCompleted, false);
});

test('generateVocabQuizQuestions builds valid multiple choice items from deck', () => {
  const deck = [
    { id: '1', word: 'articulate', meaning: 'express ideas clearly' },
    { id: '2', word: 'resilient', meaning: 'recover quickly from difficulty' },
    { id: '3', word: 'concise', meaning: 'brief and clear' },
  ];
  const quiz = generateVocabQuizQuestions(deck, 2);
  assert.equal(quiz.length, 2);
  assert.equal(quiz[0].options[quiz[0].correctIndex], deck[0].meaning);
  assert.equal(quiz[0].options.length, 3);
});

test('normalizeDailyMissions deduplicates skills, enforces passages, and orders LSRW', () => {
  const normalized = normalizeDailyMissions(
    [
      { title: 'Write a campus notice', skill: 'writing', difficulty: 'easy', prompt: 'Write a concise notice announcing the science fair.' },
      { title: 'Solar rooftop debate', skill: 'reading', difficulty: 'medium', passage: 'Our school recently installed twenty rooftop solar panels to power computer labs during sunny afternoons.', prompt: 'Why did the school install solar panels?' },
      { title: 'Train announcement check', skill: 'listening', difficulty: 'medium', passage: 'Attention passengers: the morning express to Hyderabad will now depart from Platform Four ten minutes later than scheduled.', prompt: 'Which platform will the train depart from?' },
      { title: 'Broken listening missing audio', skill: 'listening', difficulty: 'easy', passage: '', prompt: 'What did the speaker say about lunch?' },
      { title: 'Pitch an eco club idea', skill: 'speaking', difficulty: 'difficult', prompt: 'Present a 30-second pitch for a student recycling initiative.' },
      { title: 'Write a campus notice', skill: 'writing', difficulty: 'medium', prompt: 'Duplicate title should be dropped.' },
    ],
    { dateKey: '2026-12-30', seed: 12345 }
  );

  assert.equal(normalized.length, 4);
  assert.deepEqual(normalized.map((m) => m.skill), ['listening', 'speaking', 'reading', 'writing']);
  assert.ok(normalized.every((m) => m.status === 'pending' && m.verified === false && m.xpAwarded === 0));
  assert.equal(normalized[0].title, 'Train announcement check');
  assert.equal(normalized[1].passage, '');
});

test('mergeRefreshedMissions preserves verified missions during partial refresh', () => {
  const existing = [
    { id: 'old_l', skill: 'listening', status: 'completed', verified: true, score: 90, xpAwarded: 65, title: 'Completed L' },
    { id: 'old_s', skill: 'speaking', status: 'pending', verified: false, score: null, xpAwarded: 0, title: 'Old S' },
    { id: 'old_r', skill: 'reading', status: 'pending', verified: false, score: null, xpAwarded: 0, title: 'Old R' },
    { id: 'old_w', skill: 'writing', status: 'pending', verified: false, score: null, xpAwarded: 0, title: 'Old W' },
  ];
  const fresh = [
    { id: 'new_l', skill: 'listening', status: 'pending', verified: false, score: null, xpAwarded: 0, title: 'New L' },
    { id: 'new_s', skill: 'speaking', status: 'pending', verified: false, score: null, xpAwarded: 0, title: 'New S' },
    { id: 'new_r', skill: 'reading', status: 'pending', verified: false, score: null, xpAwarded: 0, title: 'New R' },
    { id: 'new_w', skill: 'writing', status: 'pending', verified: false, score: null, xpAwarded: 0, title: 'New W' },
  ];

  const { merged, preservedCompleted } = mergeRefreshedMissions(existing, fresh);
  assert.equal(merged.length, 4);
  assert.equal(merged[0].id, 'old_l');
  assert.equal(merged[0].verified, true);
  assert.equal(merged[1].id, 'new_s');
  assert.equal(merged[2].id, 'new_r');
  assert.equal(merged[3].id, 'new_w');
  assert.equal(preservedCompleted.length, 1);

  // When all 4 are verified, allow fresh set while returning completed history separately
  const allDone = existing.map((m) => ({ ...m, status: 'completed', verified: true, score: 85, xpAwarded: 50 }));
  const fullRefresh = mergeRefreshedMissions(allDone, fresh);
  assert.deepEqual(fullRefresh.merged.map((m) => m.id), ['new_l', 'new_s', 'new_r', 'new_w']);
  assert.equal(fullRefresh.preservedCompleted.length, 4);
});

test('formatUserFriendlyMissionError hides raw runtime errors', () => {
  assert.ok(!formatUserFriendlyMissionError(new Error('computeSeed is not defined')).includes('computeSeed'));
  assert.ok(formatUserFriendlyMissionError(new Error('Unexpected token < in JSON')).toLowerCase().includes('incomplete response'));
  assert.ok(formatUserFriendlyMissionError(new Error('Failed to fetch')).toLowerCase().includes('network'));
  assert.ok(formatUserFriendlyMissionError(new Error('Gemini API quota exceeded')).toLowerCase().includes('rate limit'));
});
