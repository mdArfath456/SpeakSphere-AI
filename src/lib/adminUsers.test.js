import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAdminStats,
  enrichOwnAdminRecord,
  filterAdminUsers,
  formatAdminDate,
  getRecentlyRegisteredUsers,
  getRecentlyUpdatedUsers,
  getSafePhotoUrl,
  getUserAccountStatus,
  getUserInitials,
  isProtectedAdminUser,
  resolveProviderLabel,
  toEpochMs,
} from './adminUsers.js';

test('computeAdminStats accurately calculates total, active, inactive, and 7-day registrations', () => {
  const now = Date.parse('2026-12-31T10:00:00Z');
  const users = [
    { id: '1', email: 'a@test.com', accountStatus: 'active', createdAt: '2026-12-30T10:00:00Z' },
    { id: '2', email: 'b@test.com', accountStatus: 'suspended', createdAt: '2026-12-26T10:00:00Z' },
    { id: '3', email: 'c@test.com', createdAt: '2026-11-01T10:00:00Z' },
    { id: '4', email: 'd@test.com', accountStatus: 'active', createdAt: null },
  ];

  const stats = computeAdminStats(users, now);
  assert.deepEqual(stats, {
    totalUsers: 4,
    activeUsers: 3,
    inactiveUsers: 1,
    newLast7Days: 2,
  });
});

test('toEpochMs and formatAdminDate handle Firestore-like timestamps, strings, and missing values honestly', () => {
  assert.equal(toEpochMs({ toMillis: () => 1700000000000 }), 1700000000000);
  assert.equal(toEpochMs({ seconds: 1700000000 }), 1700000000000);
  assert.equal(toEpochMs(null), null);
  assert.equal(formatAdminDate(null), 'Not recorded');
  assert.notEqual(formatAdminDate('2026-12-30T10:00:00Z'), 'Not recorded');
});

test('resolveProviderLabel, getUserInitials, getSafePhotoUrl, and status helpers work safely', () => {
  assert.equal(resolveProviderLabel('google.com'), 'Google');
  assert.equal(resolveProviderLabel('password'), 'Email & Password');
  assert.equal(resolveProviderLabel(''), 'Not recorded');

  assert.equal(getUserInitials({ displayName: 'Arfath Mohammed' }), 'AM');
  assert.equal(getUserInitials({ email: 'alice@example.com' }), 'A');
  assert.equal(getUserInitials({}), 'U');

  assert.equal(getSafePhotoUrl('https://lh3.googleusercontent.com/pic.png'), 'https://lh3.googleusercontent.com/pic.png');
  assert.equal(getSafePhotoUrl('javascript:alert(1)'), '');
  assert.equal(getSafePhotoUrl('data:image/png;base64,abc'), '');

  assert.equal(getUserAccountStatus({ accountStatus: 'suspended' }), 'inactive');
  assert.equal(getUserAccountStatus({ accountStatus: 'active' }), 'active');
  assert.equal(getUserAccountStatus({}), 'active');

  assert.equal(isProtectedAdminUser({ id: 'u1', email: 'arfath12356@gmail.com' }, 'u2'), true);
  assert.equal(isProtectedAdminUser({ id: 'u2', email: 'other@test.com' }, 'u2'), true);
  assert.equal(isProtectedAdminUser({ id: 'u3', email: 'learner@test.com' }, 'u2'), false);
});

test('sorting and filtering return accurate lists without mutating source arrays', () => {
  const users = [
    { id: '1', displayName: 'Zara Khan', email: 'zara@test.com', accountStatus: 'active', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-10T00:00:00Z' },
    { id: '2', displayName: 'Arjun Rao', email: 'arjun@test.com', accountStatus: 'suspended', createdAt: '2026-12-20T00:00:00Z', updatedAt: '2026-12-21T00:00:00Z' },
    { id: '3', displayName: 'Maya Patel', email: 'maya@test.com', accountStatus: 'active', createdAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-29T00:00:00Z' },
  ];

  assert.deepEqual(getRecentlyRegisteredUsers(users, 2).map((u) => u.id), ['2', '3']);
  assert.deepEqual(getRecentlyUpdatedUsers(users, 2).map((u) => u.id), ['3', '2']);
  assert.deepEqual(filterAdminUsers(users, { statusFilter: 'inactive' }).map((u) => u.id), ['2']);
  assert.deepEqual(filterAdminUsers(users, { search: 'maya' }).map((u) => u.id), ['3']);
  assert.deepEqual(filterAdminUsers(users, { statusFilter: 'active', search: 'zara' }).map((u) => u.id), ['1']);
});

test('enrichOwnAdminRecord augments only the matching authenticated user record', () => {
  const authUser = {
    uid: 'admin-1',
    photoURL: 'https://example.com/a.jpg',
    emailVerified: true,
    providerData: [{ providerId: 'google.com' }],
    metadata: { lastSignInTime: '2026-12-31T08:00:00Z', creationTime: '2026-01-01T00:00:00Z' },
  };
  const enriched = enrichOwnAdminRecord({ id: 'admin-1', uid: 'admin-1', email: 'arfath12356@gmail.com' }, authUser);
  assert.equal(enriched.authProvider, 'google.com');
  assert.equal(enriched.emailVerified, true);
  assert.equal(enriched.photoURL, 'https://example.com/a.jpg');

  const other = { id: 'learner-2', uid: 'learner-2', email: 'learner@test.com' };
  assert.equal(enrichOwnAdminRecord(other, authUser), other);
});
