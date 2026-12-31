import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluatePassportBadges } from './passportBadges.js';

test('evaluatePassportBadges returns zero earned badges for a brand-new learner', () => {
  const badges = evaluatePassportBadges({
    metrics: { lessonsLogged: 0, streakDays: 0, overallProgress: 0 },
    skillProfile: { listeningScore: 0, speakingScore: 0, readingScore: 0, writingScore: 0 },
    activities: [],
  });

  assert.equal(badges.length, 8);
  assert.equal(badges.filter((b) => b.earned).length, 0);
  assert.equal(badges.find((b) => b.id === 'first-step')?.progress, '0 / 1 session');
  assert.equal(badges.find((b) => b.id === 'placement-complete')?.progress, 'Not taken yet');
  assert.equal(badges.find((b) => b.id === 'high-scorer')?.progress, 'Target: 80%');
});

test('evaluatePassportBadges unlocks earned badges strictly from real scores and activities', () => {
  const badges = evaluatePassportBadges({
    metrics: { lessonsLogged: 5, streakDays: 4, overallProgress: 65 },
    skillProfile: { listeningScore: 70, speakingScore: 60, readingScore: 72, writingScore: 58 },
    activities: [
      { id: '1', skill: 'listening', score: 85 },
      { id: '2', skill: 'speaking', score: 65 },
      { id: '3', skill: 'reading', score: 78 },
      { id: '4', skill: 'writing', score: 60 },
      { id: '5', skill: 'listening', score: 72 },
    ],
  });

  const byId = Object.fromEntries(badges.map((b) => [b.id, b]));
  assert.equal(byId['first-step'].earned, true);
  assert.equal(byId['placement-complete'].earned, true);
  assert.equal(byId['three-day-streak'].earned, true);
  assert.equal(byId['seven-day-streak'].earned, false);
  assert.equal(byId['seven-day-streak'].progress, '4 / 7 days');
  assert.equal(byId['four-skill-explorer'].earned, true);
  assert.equal(byId['consistent-learner'].earned, true);
  assert.equal(byId['high-scorer'].earned, true);
  assert.equal(byId['fluency-climber'].earned, true);
});

test('evaluatePassportBadges counts practiced skills from activities even before placement', () => {
  const badges = evaluatePassportBadges({
    metrics: { lessonsLogged: 4, streakDays: 1, overallProgress: 0 },
    skillProfile: { listeningScore: 0, speakingScore: 0, readingScore: 0, writingScore: 0 },
    activities: [
      { skill: 'Listening', score: 75 },
      { skill: 'Speaking', score: 70 },
      { module: 'reading', score: 72 },
      { module: 'writing', score: 68 },
    ],
  });

  const byId = Object.fromEntries(badges.map((b) => [b.id, b]));
  assert.equal(byId['placement-complete'].earned, false);
  assert.equal(byId['four-skill-explorer'].earned, true);
  assert.equal(byId['high-scorer'].earned, false);
  assert.equal(byId['high-scorer'].progress, 'Best: 75%');
});
