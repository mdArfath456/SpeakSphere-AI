import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EDUCATION_STAGES,
  QUESTION_TYPES,
  resolveEducationStage,
  getLocalDateKey,
  getSessionDocId,
  computeAdaptiveDifficulty,
  computeSeed,
  buildPersonalizedBlueprint,
  validateGeneratedQuestion,
  deduplicateQuestions,
  shouldGenerateNewSession,
  computeSessionStats,
} from './questionEngine.js';

test('supports all 12 educational stages and resolves labels accurately', () => {
  assert.equal(EDUCATION_STAGES.length, 12);
  assert.equal(QUESTION_TYPES.length, 12);
  assert.equal(resolveEducationStage('Classes 1–2').id, 'classes-1-2');
  assert.equal(resolveEducationStage('Class 6–8').id, 'classes-6-8');
  assert.equal(resolveEducationStage('B.Tech / Engineering').id, 'engineering');
  assert.equal(resolveEducationStage('Job Seeker').id, 'job-seekers');
  assert.equal(resolveEducationStage('Working Professional').id, 'workplace');
  assert.equal(resolveEducationStage('Postgraduate').id, 'postgraduate');
});

test('getSessionDocId produces deterministic, Firestore-safe daily IDs', () => {
  const day1 = getSessionDocId('user_123', '2026-12-29');
  const day2 = getSessionDocId('user_123', '2026-12-30');
  assert.equal(day1, 'user_123_20261229');
  assert.notEqual(day1, day2);
  assert.match(day1, /^[a-zA-Z0-9_-]+$/);
});

test('computeAdaptiveDifficulty calibrates to proficiency score', () => {
  assert.equal(computeAdaptiveDifficulty(25), 'easy');
  assert.equal(computeAdaptiveDifficulty(55), 'medium');
  assert.equal(computeAdaptiveDifficulty(82), 'difficult');
});

test('different students in the same class receive different seeds and blueprints', () => {
  const stage = resolveEducationStage('Classes 6–8');
  const profile = { listeningScore: 60, speakingScore: 30, readingScore: 80, writingScore: 45 };
  const a = buildPersonalizedBlueprint({ uid: 'student_alpha', dateKey: '2026-12-29', stage, skillProfile: profile, count: 6 });
  const b = buildPersonalizedBlueprint({ uid: 'student_beta', dateKey: '2026-12-29', stage, skillProfile: profile, count: 6 });
  const aNextDay = buildPersonalizedBlueprint({ uid: 'student_alpha', dateKey: '2026-12-30', stage, skillProfile: profile, count: 6 });

  assert.notEqual(a.studentSeed, b.studentSeed);
  assert.notEqual(a.studentSeed, aNextDay.studentSeed);

  // All 4 LSRW skills guaranteed in a daily session
  const skillsA = new Set(a.requestedSlots.map((s) => s.skill));
  assert.deepEqual([...skillsA].sort(), ['listening', 'reading', 'speaking', 'writing']);

  // Weakest skill (speaking: 30) gets easy difficulty and extra focus slot
  const speakingSlots = a.requestedSlots.filter((s) => s.skill === 'speaking');
  assert.ok(speakingSlots.length >= 2);
  assert.ok(speakingSlots.every((s) => s.difficulty === 'easy'));

  // Strongest skill (reading: 80) gets difficult difficulty
  const readingSlots = a.requestedSlots.filter((s) => s.skill === 'reading');
  assert.ok(readingSlots.every((s) => s.difficulty === 'difficult'));
});

test('validateGeneratedQuestion enforces schema quality and rejects incomplete questions', () => {
  const valid = validateGeneratedQuestion({
    id: 'q1',
    skill: 'reading',
    type: 'mcq',
    topic: 'Main Idea',
    difficulty: 'medium',
    classLabel: 'Classes 6–8',
    question: 'Which statement best summarizes the short passage about rainwater harvesting?',
    options: ['It saves water', 'It wastes electricity', 'It blocks roads', 'It dries wells'],
    correctOptionIndex: 0,
    learningObjective: 'Identify the central idea of a short informational text.',
    evaluationCriteria: 'Selects the option supported by key facts.',
    expectedAnswerGuidance: 'Option A captures the main benefit described in the passage.',
    estimatedMinutes: 3,
  });
  assert.ok(valid);
  assert.equal(valid.skill, 'reading');
  assert.equal(valid.status, 'pending');

  // Rejects MCQ with fewer than 3 options
  assert.equal(
    validateGeneratedQuestion({
      skill: 'reading',
      type: 'mcq',
      topic: 'Main Idea',
      question: 'Choose the right summary option.',
      options: ['Only one'],
      learningObjective: 'Read carefully',
      evaluationCriteria: 'Accuracy',
      expectedAnswerGuidance: 'First option',
    }),
    null
  );

  // Rejects question missing learning objective / evaluation criteria
  assert.equal(
    validateGeneratedQuestion({
      skill: 'writing',
      type: 'writing_task',
      topic: 'Emails',
      question: 'Write a short polite email asking your teacher for leave tomorrow.',
    }),
    null
  );
});

test('deduplicateQuestions removes repeats and previously completed fingerprints', () => {
  const q1 = validateGeneratedQuestion({
    skill: 'speaking',
    type: 'speaking_prompt',
    topic: 'Daily Routine',
    question: 'Describe your morning routine in three clear sentences.',
    learningObjective: 'Use present simple tense naturally.',
    evaluationCriteria: 'Clear sequence and correct verb forms.',
    expectedAnswerGuidance: 'Include time markers such as first, then, and finally.',
  });
  const q2Dup = { ...q1, id: 'q1_dup' };
  const q3Fresh = validateGeneratedQuestion({
    skill: 'writing',
    type: 'short_answer',
    topic: 'Library Visit',
    question: 'Explain why visiting your school library helped you last week.',
    learningObjective: 'Use past tense verbs accurately.',
    evaluationCriteria: 'Past tense accuracy and clarity.',
    expectedAnswerGuidance: 'Mention one book or skill you practiced.',
  });

  const filtered = deduplicateQuestions([q1, q2Dup, q3Fresh], [q1.fingerprint]);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].skill, 'writing');
});

test('shouldGenerateNewSession restores same-day sessions and refreshes on new day', () => {
  const today = getLocalDateKey(new Date('2026-12-29T10:00:00Z'));
  const tomorrow = getLocalDateKey(new Date('2026-12-30T10:00:00Z'));
  const active = { ownerId: 'u1', sessionDate: today, questions: [{ id: 'q1' }] };
  assert.equal(shouldGenerateNewSession({ existingSession: active, expectedDateKey: today, uid: 'u1' }), false);
  assert.equal(shouldGenerateNewSession({ existingSession: active, expectedDateKey: tomorrow, uid: 'u1' }), true);
  assert.equal(shouldGenerateNewSession({ existingSession: active, expectedDateKey: today, uid: 'u2' }), true);
  assert.equal(shouldGenerateNewSession({ existingSession: null, expectedDateKey: today, uid: 'u1' }), true);
});

test('computeSessionStats summarizes completed progress and skill scores', () => {
  const stats = computeSessionStats([
    { skill: 'listening', status: 'completed', score: 80 },
    { skill: 'speaking', status: 'completed', score: 60 },
    { skill: 'reading', status: 'pending', score: null },
    { skill: 'writing', status: 'pending', score: null },
  ]);
  assert.equal(stats.totalCount, 4);
  assert.equal(stats.completedCount, 2);
  assert.equal(stats.averageScore, 70);
  assert.equal(stats.isCompleted, false);
  assert.equal(stats.skillBreakdown.listening.averageScore, 80);
  assert.equal(stats.skillBreakdown.reading.averageScore, null);
});

test('computeSeed is deterministic, varies by date/student, and safely handles invalid inputs', () => {
  const s1 = computeSeed('u1|2026-12-30|Classes 9–10|missions|');
  const s2 = computeSeed('u1|2026-12-30|Classes 9–10|missions|');
  const sOtherDay = computeSeed('u1|2026-12-31|Classes 9–10|missions|');
  const sOtherStudent = computeSeed('u2|2026-12-30|Classes 9–10|missions|');
  const sRefresh = computeSeed('u1|2026-12-30|Classes 9–10|missions|nonce1');

  assert.equal(Number.isInteger(s1), true);
  assert.ok(s1 >= 0);
  assert.equal(s1, s2);
  assert.notEqual(s1, sOtherDay);
  assert.notEqual(s1, sOtherStudent);
  assert.notEqual(s1, sRefresh);

  // Handles null, undefined, arrays, objects, and empty string without throwing
  assert.equal(computeSeed(null), computeSeed(undefined));
  assert.equal(computeSeed(''), computeSeed(undefined));
  assert.equal(computeSeed(['u1', '2026-12-30']), computeSeed('u1|2026-12-30'));
  assert.ok(Number.isInteger(computeSeed({ uid: 'u1', stage: 'ug' })));
});
