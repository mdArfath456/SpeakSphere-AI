import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addGuestActivity,
  addGuestVocabulary,
  addOrIncrementGuestMistake,
  clearGuestSession,
  getGuestActivities,
  getGuestMistakes,
  getGuestSession,
  getGuestVocabulary,
  guestCacheGet,
  guestCacheSet,
  isGuestSessionActive,
  isGuestUid,
  isGuestUser,
  setGuestSession,
} from './guestSession.js';

test('isGuestUser and isGuestUid recognize guest accounts strictly without misclassifying regular users', () => {
  assert.equal(isGuestUid('guest_abc123'), true);
  assert.equal(isGuestUid('uid_regular_123'), false);

  assert.equal(isGuestUser({ uid: 'guest_abc123', isGuest: true }), true);
  assert.equal(isGuestUser({ uid: 'xyz', role: 'guest' }), true);
  assert.equal(isGuestUser({ uid: 'uid_regular_123', email: 'student@school.edu' }), false);
  assert.equal(isGuestUser(null), false);
});

test('guest session and temporary stores exist only in JS memory and reset cleanly on clearGuestSession', () => {
  clearGuestSession();
  assert.equal(isGuestSessionActive(), false);
  assert.equal(getGuestSession(), null);

  setGuestSession({
    uid: 'guest_temp01',
    token: 'ssg1.payload.sig',
    expiresAt: '2026-12-30T10:00:00.000Z',
    expMs: 9999999999999,
  });

  assert.equal(isGuestSessionActive(), true);
  assert.equal(getGuestSession().uid, 'guest_temp01');

  addGuestActivity({ skill: 'speaking', title: 'Quick roleplay', minutes: 6, score: 84 });
  addGuestVocabulary({ word: 'articulate', meaning: 'clear in speech' });
  addOrIncrementGuestMistake({ category: 'Grammar', original: 'He go home', corrected: 'He went home' });
  guestCacheSet('dailySessions', 'guest_temp01_20261230', { status: 'active' });

  assert.equal(getGuestActivities().length, 1);
  assert.equal(getGuestVocabulary().length, 1);
  assert.equal(getGuestMistakes().length, 1);
  assert.deepEqual(guestCacheGet('dailySessions', 'guest_temp01_20261230'), { status: 'active' });

  clearGuestSession();
  assert.equal(isGuestSessionActive(), false);
  assert.equal(getGuestSession(), null);
  assert.equal(getGuestActivities().length, 0);
  assert.equal(getGuestVocabulary().length, 0);
  assert.equal(getGuestMistakes().length, 0);
  assert.equal(guestCacheGet('dailySessions', 'guest_temp01_20261230'), null);
});
