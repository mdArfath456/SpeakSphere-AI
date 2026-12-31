import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ZERO_SKILL_PROFILE,
  clearUserScopedBrowserCaches,
  computeDashboardMetrics,
  computeStreakFromActivities,
  normalizeSkillProfile,
  toLocalDateKey,
} from './progressStats.js';

test('normalizeSkillProfile defaults missing or null profiles to all zeros and Beginner', () => {
  const fromNull = normalizeSkillProfile(null, 'uid_new');
  assert.deepEqual(fromNull, {
    ...ZERO_SKILL_PROFILE,
    ownerId: 'uid_new',
  });
  assert.equal(fromNull.listeningScore, 0);
  assert.equal(fromNull.speakingScore, 0);
  assert.equal(fromNull.readingScore, 0);
  assert.equal(fromNull.writingScore, 0);
  assert.equal(fromNull.listeningLevel, 'Beginner');
});

test('normalizeSkillProfile preserves real saved scores and clamps out-of-range values', () => {
  const normalized = normalizeSkillProfile({
    ownerId: 'uid_a',
    listeningScore: 60,
    speakingScore: 25,
    readingScore: 140,
    writingScore: -5,
  });
  assert.equal(normalized.ownerId, 'uid_a');
  assert.equal(normalized.listeningScore, 60);
  assert.equal(normalized.listeningLevel, 'Intermediate');
  assert.equal(normalized.speakingScore, 25);
  assert.equal(normalized.speakingLevel, 'Beginner');
  assert.equal(normalized.readingScore, 100);
  assert.equal(normalized.writingScore, 0);
});

test('computeStreakFromActivities returns 0 for new users with no activities', () => {
  assert.equal(computeStreakFromActivities([], new Date('2026-12-31T12:00:00')), 0);
  assert.equal(computeStreakFromActivities(null, new Date('2026-12-31T12:00:00')), 0);
});

test('computeStreakFromActivities counts consecutive days ending today or yesterday and breaks on gaps', () => {
  const now = new Date(2026, 11, 31, 12, 0, 0);
  const acts = [
    { createdAt: new Date(2026, 11, 31, 9, 0, 0) },
    { createdAt: new Date(2026, 11, 31, 10, 0, 0) }, // duplicate same day
    { createdAt: new Date(2026, 11, 30, 18, 0, 0) },
    { createdAt: new Date(2026, 11, 29, 8, 0, 0) },
    { createdAt: new Date(2026, 11, 27, 8, 0, 0) }, // gap on Dec 28
  ];
  assert.equal(computeStreakFromActivities(acts, now), 3);

  // Yesterday only -> streak is 1
  const yesterdayOnly = [{ createdAt: new Date(2026, 11, 30, 18, 0, 0) }];
  assert.equal(computeStreakFromActivities(yesterdayOnly, now), 1);

  // 2 days ago only -> streak is 0 (broken)
  const broken = [{ createdAt: new Date(2026, 11, 29, 18, 0, 0) }];
  assert.equal(computeStreakFromActivities(broken, now), 0);

  // Supports Firestore Timestamp-like objects
  const tsLike = [{ createdAt: { toDate: () => new Date(2026, 11, 31, 8, 0, 0) } }];
  assert.equal(computeStreakFromActivities(tsLike, now), 1);
  assert.equal(toLocalDateKey(tsLike[0].createdAt), '2026-12-31');
});

test('computeDashboardMetrics isolates completely new user (all zeros) from active user', () => {
  const now = new Date(2026, 11, 31, 12, 0, 0);

  const brandNew = computeDashboardMetrics({
    profile: { uid: 'uid_b', xp: 0, streakDays: 0 },
    skillProfile: null,
    activities: [],
    now,
  });
  assert.equal(brandNew.xp, 0);
  assert.equal(brandNew.streakDays, 0);
  assert.equal(brandNew.totalMinutesLogged, 0);
  assert.equal(brandNew.lessonsLogged, 0);
  assert.equal(brandNew.overallProgress, 0);
  assert.equal(brandNew.hasAnyProgress, false);
  assert.equal(brandNew.strongestSkill, '');
  assert.equal(brandNew.weakestSkill, '');

  const activeUser = computeDashboardMetrics({
    profile: { uid: 'uid_a', xp: 140 },
    skillProfile: {
      listeningScore: 60,
      speakingScore: 25,
      readingScore: 70,
      writingScore: 40,
    },
    activities: [
      { minutes: 10, score: 80, createdAt: new Date(2026, 11, 31, 9, 0, 0) },
      { minutes: 15, score: 70, createdAt: new Date(2026, 11, 30, 9, 0, 0) },
    ],
    now,
  });
  assert.equal(activeUser.xp, 140);
  assert.equal(activeUser.streakDays, 2);
  assert.equal(activeUser.totalMinutesLogged, 25);
  assert.equal(activeUser.lessonsLogged, 2);
  assert.equal(activeUser.overallProgress, 49);
  assert.equal(activeUser.hasAnyProgress, true);
  assert.equal(activeUser.strongestSkill, 'reading');
  assert.equal(activeUser.weakestSkill, 'speaking');
});

test('clearUserScopedBrowserCaches removes only user-scoped session cache keys', () => {
  const store = new Map([
    ['ss_daily_session_uidA_20261231', '{}'],
    ['ss_mod_session_uidA_20261231_reading', '{}'],
    ['ss_lsrw_act_v2_uidA_listening', '{}'],
    ['ss_qhist_uidA_reading', '[]'],
    ['unrelated_ui_key', 'keep'],
  ]);
  const mockStorage = {
    get length() { return store.size; },
    key(i) { return Array.from(store.keys())[i] || null; },
    removeItem(k) { store.delete(k); },
  };
  clearUserScopedBrowserCaches(mockStorage);
  assert.equal(store.size, 1);
  assert.equal(store.get('unrelated_ui_key'), 'keep');
});
