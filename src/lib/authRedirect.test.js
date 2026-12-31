import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatLocationDestination,
  getDashboardPathForRole,
  getOnboardingStorageKey,
  isOnboardingCompletedLocally,
  isRoleAllowedOnPath,
  isSafeInternalPath,
  markOnboardingCompletedLocally,
  resolveEffectiveOnboardingComplete,
  resolvePostLoginPath,
  resolveRouteAccess,
} from './authRedirect.js';

test('isSafeInternalPath accepts valid relative app routes and rejects open redirects', () => {
  assert.equal(isSafeInternalPath('/student'), true);
  assert.equal(isSafeInternalPath('/ai/storyworld?tab=library#top'), true);
  assert.equal(isSafeInternalPath('/super-admin'), true);

  assert.equal(isSafeInternalPath('https://evil.example/phish'), false);
  assert.equal(isSafeInternalPath('//evil.example/path'), false);
  assert.equal(isSafeInternalPath('/\\evil.example'), false);
  assert.equal(isSafeInternalPath('javascript:alert(1)'), false);
  assert.equal(isSafeInternalPath('/foo\nbar'), false);
  assert.equal(isSafeInternalPath('student'), false);
  assert.equal(isSafeInternalPath(''), false);
});

test('formatLocationDestination preserves pathname, search, and hash safely', () => {
  assert.equal(
    formatLocationDestination({ pathname: '/ai/storyworld', search: '?view=read', hash: '#scene-2' }),
    '/ai/storyworld?view=read#scene-2',
  );
  assert.equal(formatLocationDestination({ pathname: '//evil.com' }), '');
});

test('getDashboardPathForRole sends admin to /super-admin and learners/guests to /student or /learner', () => {
  assert.equal(getDashboardPathForRole('super_admin'), '/super-admin');
  assert.equal(getDashboardPathForRole('student'), '/student');
  assert.equal(getDashboardPathForRole('learner'), '/learner');
  assert.equal(getDashboardPathForRole('guest'), '/student');
  assert.equal(getDashboardPathForRole('unknown_role'), '/student');
});

test('isRoleAllowedOnPath strictly separates Master Admin routes from learner routes', () => {
  assert.equal(isRoleAllowedOnPath('student', '/super-admin'), false);
  assert.equal(isRoleAllowedOnPath('student', '/super-admin/users'), false);
  assert.equal(isRoleAllowedOnPath('student', '/placement'), true);
  assert.equal(isRoleAllowedOnPath('student', '/ai/storyworld'), true);
  assert.equal(isRoleAllowedOnPath('student', '/missions'), true);
  assert.equal(isRoleAllowedOnPath('student', '/settings'), true);
  assert.equal(isRoleAllowedOnPath('guest', '/student'), true);
  assert.equal(isRoleAllowedOnPath('guest', '/placement'), true);
  assert.equal(isRoleAllowedOnPath('guest', '/ai/storyworld'), true);
  assert.equal(isRoleAllowedOnPath('guest', '/missions'), true);
  assert.equal(isRoleAllowedOnPath('guest', '/settings'), false);
  assert.equal(isRoleAllowedOnPath('guest', '/onboarding'), false);
  assert.equal(isRoleAllowedOnPath('guest', '/super-admin'), false);
  assert.equal(isRoleAllowedOnPath('guest', '/super-admin/users'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/super-admin'), true);
  assert.equal(isRoleAllowedOnPath('super_admin', '/super-admin/users'), true);
  assert.equal(isRoleAllowedOnPath('super_admin', '/settings'), true);
  assert.equal(isRoleAllowedOnPath('super_admin', '/student'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/learner'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/placement'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/learn/listening'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/ai/tutor'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/ai/live-voice'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/missions'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/curriculum'), false);
  assert.equal(isRoleAllowedOnPath('super_admin', '/notifications'), false);
  assert.equal(isRoleAllowedOnPath('teacher', '/student'), true);
  assert.equal(isRoleAllowedOnPath('teacher', '/super-admin'), false);
});

test('resolvePostLoginPath preserves requested protected destination when permitted', () => {
  assert.equal(
    resolvePostLoginPath({ role: 'student', onboardingComplete: true, requestedFrom: '/ai/storyworld' }),
    '/ai/storyworld',
  );
  assert.equal(
    resolvePostLoginPath({ role: 'student', onboardingComplete: true, requestedFrom: '/super-admin' }),
    '/student',
  );
  assert.equal(
    resolvePostLoginPath({ role: 'super_admin', onboardingComplete: true, requestedFrom: '/student' }),
    '/super-admin',
  );
  assert.equal(
    resolvePostLoginPath({ role: 'super_admin', onboardingComplete: true, requestedFrom: '/super-admin/users' }),
    '/super-admin/users',
  );
  assert.equal(
    resolvePostLoginPath({ role: 'super_admin', onboardingComplete: true, requestedFrom: '/' }),
    '/super-admin',
  );
  assert.equal(
    resolvePostLoginPath({ role: 'super_admin', onboardingComplete: true, requestedFrom: '/login' }),
    '/super-admin',
  );
  assert.equal(
    resolvePostLoginPath({ role: 'student', onboardingComplete: true, requestedFrom: 'https://evil.com' }),
    '/student',
  );
  assert.equal(
    resolvePostLoginPath({ role: 'student', onboardingComplete: false, requestedFrom: '/ai/storyworld' }),
    '/onboarding',
  );
});

test('resolveRouteAccess handles loading, unauthenticated, profile-error, suspended, and forbidden cleanly', () => {
  assert.equal(resolveRouteAccess({ authReady: false }), 'loading');
  assert.equal(resolveRouteAccess({ authReady: true, user: null }), 'unauthenticated');
  assert.equal(resolveRouteAccess({ authReady: true, user: { uid: 'u1' }, profileLoading: true }), 'loading');
  assert.equal(
    resolveRouteAccess({ authReady: true, user: { uid: 'u1' }, profileLoading: false, profile: null, profileError: 'Network error' }),
    'profile-error',
  );
  assert.equal(
    resolveRouteAccess({ authReady: true, user: { uid: 'u1', email: 'a@b.com' }, profile: { role: 'student', accountStatus: 'suspended' } }),
    'suspended',
  );
  assert.equal(
    resolveRouteAccess({ authReady: true, user: { uid: 'u1', email: 'a@b.com' }, profile: { role: 'student' }, allowedRoles: ['super_admin'] }),
    'forbidden',
  );
  assert.equal(
    resolveRouteAccess({ authReady: true, user: { uid: 'u1', email: 'a@b.com' }, profile: { role: 'super_admin' }, allowedRoles: ['student', 'learner', 'guest'] }),
    'forbidden',
  );
  assert.equal(
    resolveRouteAccess({ authReady: true, user: { uid: 'u1', email: 'a@b.com' }, profile: { role: 'super_admin' }, allowedRoles: ['super_admin'] }),
    'allowed',
  );
});

test('onboarding completion persists per user via local fallback without leaking across users', () => {
  const map = new Map();
  const mockStorage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };

  assert.equal(getOnboardingStorageKey('uid-123'), 'ss_onboarding_done_uid-123');
  assert.equal(getOnboardingStorageKey(''), '');
  assert.equal(isOnboardingCompletedLocally('uid-123', mockStorage), false);
  assert.equal(resolveEffectiveOnboardingComplete({ uid: 'uid-123', onboardingComplete: false }, 'uid-123', mockStorage), false);
  assert.equal(resolveEffectiveOnboardingComplete({ uid: 'uid-123' }, 'uid-123', mockStorage), true);

  markOnboardingCompletedLocally('uid-123', mockStorage);

  assert.equal(isOnboardingCompletedLocally('uid-123', mockStorage), true);
  assert.equal(resolveEffectiveOnboardingComplete({ uid: 'uid-123', onboardingComplete: false }, 'uid-123', mockStorage), true);
  assert.equal(resolveEffectiveOnboardingComplete({ uid: 'uid-other', onboardingComplete: false }, 'uid-other', mockStorage), false);
});
