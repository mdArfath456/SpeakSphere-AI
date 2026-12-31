import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreToLevel,
  evaluatePlacementAnswers,
  detectLearningGaps,
  generateStudyPlan,
  calculateNextReview,
  calculateReadingWpm,
} from './lsrwEngine.js';

test('scoreToLevel maps all five proficiency tiers accurately', () => {
  assert.equal(scoreToLevel(0), 'Beginner');
  assert.equal(scoreToLevel(29), 'Beginner');
  assert.equal(scoreToLevel(30), 'Elementary');
  assert.equal(scoreToLevel(55), 'Intermediate');
  assert.equal(scoreToLevel(75), 'Upper Intermediate');
  assert.equal(scoreToLevel(92), 'Advanced');
});

test('evaluatePlacementAnswers scores all four LSRW skills independently', () => {
  const questions = [
    { id: 'l1', skill: 'listening', correctIndex: 1 },
    { id: 'l2', skill: 'listening', correctIndex: 0 },
    { id: 's1', skill: 'speaking', correctIndex: 2 },
    { id: 'r1', skill: 'reading', correctIndex: 0 },
    { id: 'w1', skill: 'writing', correctIndex: 3 },
  ];
  const result = evaluatePlacementAnswers(questions, {
    l1: 1,
    l2: 2,
    s1: 0,
    r1: 0,
    w1: 3,
  });

  assert.equal(result.listeningScore, 50);
  assert.equal(result.listeningLevel, 'Intermediate');
  assert.equal(result.speakingScore, 0);
  assert.equal(result.speakingLevel, 'Beginner');
  assert.equal(result.readingScore, 100);
  assert.equal(result.readingLevel, 'Advanced');
  assert.equal(result.writingScore, 100);
  assert.equal(result.writingLevel, 'Advanced');
});

test('detectLearningGaps identifies uneven skill gaps decoupled from overall average', () => {
  const analysis = detectLearningGaps({
    listeningScore: 68,
    listeningLevel: 'Intermediate',
    speakingScore: 28,
    speakingLevel: 'Beginner',
    readingScore: 90,
    readingLevel: 'Advanced',
    writingScore: 44,
    writingLevel: 'Elementary',
  });

  assert.equal(analysis.weakestSkill, 'speaking');
  assert.equal(analysis.strongestSkill, 'reading');
  assert.ok(analysis.gaps.some((g) => g.skill === 'speaking' && g.severity === 'High priority'));
  assert.ok(analysis.gaps.some((g) => g.skill === 'writing'));
});

test('generateStudyPlan prioritizes the weakest LSRW skill', () => {
  const plan = generateStudyPlan({
    listeningScore: 70,
    listeningLevel: 'Upper Intermediate',
    speakingScore: 25,
    speakingLevel: 'Beginner',
    readingScore: 85,
    readingLevel: 'Upper Intermediate',
    writingScore: 60,
    writingLevel: 'Intermediate',
  });

  assert.equal(plan.focusSkill, 'speaking');
  assert.equal(plan.schedule.length, 7);
  assert.equal(plan.schedule[0].skill, 'speaking');
});

test('calculateNextReview implements SM-2 reset on low recall and expansion on high recall', () => {
  const first = calculateNextReview({ repetitions: 0, intervalDays: 0, easeFactor: 2.5 }, 4);
  assert.equal(first.repetitions, 1);
  assert.equal(first.intervalDays, 1);

  const second = calculateNextReview(first, 5);
  assert.equal(second.repetitions, 2);
  assert.equal(second.intervalDays, 6);

  const reset = calculateNextReview(second, 1);
  assert.equal(reset.repetitions, 0);
  assert.equal(reset.intervalDays, 1);
});

test('calculateReadingWpm computes positive words per minute', () => {
  assert.equal(calculateReadingWpm(180, 60), 180);
  assert.equal(calculateReadingWpm(120, 30), 240);
});

test('levelToCefrEstimate and buildSkillMasteryMap categorize all three mastery states', async () => {
  const { levelToCefrEstimate, buildSkillMasteryMap } = await import('./lsrwEngine.js');
  assert.equal(levelToCefrEstimate('Beginner'), 'A1');
  assert.equal(levelToCefrEstimate('Intermediate'), 'B1');
  assert.equal(levelToCefrEstimate('Advanced'), 'C1–C2');

  const map = buildSkillMasteryMap({
    listeningScore: 60,
    listeningLevel: 'Intermediate',
    speakingScore: 28,
    speakingLevel: 'Beginner',
    readingScore: 88,
    readingLevel: 'Advanced',
    writingScore: 40,
    writingLevel: 'Elementary',
  });

  assert.equal(map.find((s) => s.id === 'reading').status, 'Mastered');
  assert.equal(map.find((s) => s.id === 'listening').status, 'In Progress');
  assert.equal(map.find((s) => s.id === 'speaking').status, 'Needs Attention');
  assert.equal(map.find((s) => s.id === 'speaking').cefrEstimate, 'A1');
});

test('analyzeStudentGap flags supportive recommendations and buildCsvReport escapes commas and quotes', async () => {
  const { analyzeStudentGap, buildCsvReport } = await import('./gapDetection.js');
  const report = analyzeStudentGap({
    listeningScore: 70,
    speakingScore: 28,
    readingScore: 86,
    writingScore: 52,
    repeatedMistakes: 4,
    scoreTrend: -8,
  });

  assert.equal(report.weakestSkill, 'Speaking');
  assert.equal(report.status, 'Needs extra support');
  assert.ok(report.signals.length >= 2);
  assert.ok(report.recommendedAction.length > 10);

  const csv = buildCsvReport(['Student', 'Note'], [['Asha, R', 'Said "hello"']]);
  assert.equal(csv, 'Student,Note\n"Asha, R","Said ""hello"""');
});
