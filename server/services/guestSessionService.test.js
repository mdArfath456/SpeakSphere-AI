import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUEST_TOKEN_PREFIX,
  GUEST_UID_PREFIX,
  deleteGuestStoryAssets,
  findGuestStoryImage,
  isGuestTokenCandidate,
  issueGuestSessionToken,
  saveGuestStoryImage,
  verifyGuestSessionToken,
} from './guestSessionService.js';

test('issueGuestSessionToken issues verifiable guest token with guest role and zero personal claims', () => {
  const now = 1_750_000_000_000;
  const issued = issueGuestSessionToken({ nowMs: now, ttlMs: 3600_000 });
  assert.ok(issued.uid.startsWith(GUEST_UID_PREFIX));
  assert.ok(issued.token.startsWith(`${GUEST_TOKEN_PREFIX}.`));
  assert.equal(isGuestTokenCandidate(issued.token), true);

  const verified = verifyGuestSessionToken(issued.token, { nowMs: now + 1000 });
  assert.equal(verified.ok, true);
  assert.equal(verified.user.uid, issued.uid);
  assert.equal(verified.user.isGuest, true);
  assert.equal(verified.user.role, 'guest');
  assert.equal(verified.user.emailVerified, false);
  assert.equal(verified.user.email, '');
});

test('verifyGuestSessionToken rejects tampered, malformed, and expired guest tokens', () => {
  const now = 1_750_000_000_000;
  const issued = issueGuestSessionToken({ nowMs: now, ttlMs: 120_000 });

  const parts = issued.token.split('.');
  const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}xx`;
  assert.equal(verifyGuestSessionToken(tampered, { nowMs: now + 1000 }).ok, false);

  assert.equal(verifyGuestSessionToken('not-a-guest-token', { nowMs: now }).ok, false);
  assert.equal(verifyGuestSessionToken(issued.token, { nowMs: now + 125_000 }).ok, false);
});

test('ephemeral guest story image cache saves, finds, and deletes in memory only', () => {
  const uid = 'guest_test123';
  const storyId = 'st_abc';
  const assetId = 'cover';
  const buf = Buffer.from('<svg></svg>', 'utf-8');

  saveGuestStoryImage({ uid, storyId, assetId, mimeType: 'image/svg+xml', ext: 'svg', buffer: buf });
  const found = findGuestStoryImage({ uid, storyId, assetId });
  assert.ok(found);
  assert.equal(found.inMemory, true);
  assert.equal(found.renderMode, 'svg');
  assert.equal(found.buffer.toString('utf-8'), '<svg></svg>');

  assert.equal(deleteGuestStoryAssets({ uid, storyId }), true);
  assert.equal(findGuestStoryImage({ uid, storyId, assetId }), null);
});
