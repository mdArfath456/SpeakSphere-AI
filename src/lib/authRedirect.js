import { ROLE_META } from './lsrwEngine.js';
import { isGuestUid } from './guestSession.js';

export const MASTER_ADMIN_EMAIL = 'arfath12356@gmail.com';

export const LEARNER_AND_NON_ADMIN_ROLES = [
  'student',
  'learner',
  'guest',
  'teacher',
  'parent',
  'school_admin',
  'college_admin',
];

const ROUTE_ROLE_RULES = [
  { prefix: '/super-admin', roles: ['super_admin'] },
  { prefix: '/student', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/learner', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/placement', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/curriculum', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/missions', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/passport', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/notifications', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/learn', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/ai', roles: LEARNER_AND_NON_ADMIN_ROLES },
  { prefix: '/settings', roles: ['student', 'learner', 'super_admin'] },
  { prefix: '/onboarding', roles: ['student', 'learner'] },
];

/**
 * Accepts only safe internal relative application paths (prevents open redirects).
 */
export function isSafeInternalPath(rawPath) {
  if (typeof rawPath !== 'string') return false;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/')) return false;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return false;
  if (/[\r\n\t\0]/.test(trimmed)) return false;

  const pathname = trimmed.split(/[?#]/)[0];
  if (!pathname || pathname.includes(':')) return false;
  return true;
}

/**
 * Serializes a React Router location object into a safe internal path string.
 */
export function formatLocationDestination(location) {
  if (!location || typeof location.pathname !== 'string') return '';
  const combined = `${location.pathname}${location.search || ''}${location.hash || ''}`;
  return isSafeInternalPath(combined) ? combined : '';
}

/**
 * Checks whether a user role is permitted to enter a given pathname.
 * Strictly separates Master Admin (/super-admin*, /settings) from learner routes.
 */
export function isRoleAllowedOnPath(role, rawPath) {
  if (!isSafeInternalPath(rawPath)) return false;
  if (!role) return false;

  const pathname = rawPath.split(/[?#]/)[0];
  const rule = ROUTE_ROLE_RULES.find(
    (entry) => pathname === entry.prefix || pathname.startsWith(`${entry.prefix}/`),
  );
  if (!rule) {
    return role !== 'super_admin';
  }
  return rule.roles.includes(role);
}

/**
 * Returns the canonical dashboard route for a given user role.
 */
export function getDashboardPathForRole(role) {
  if (role && ROLE_META[role]?.home) {
    return ROLE_META[role].home;
  }
  return '/student';
}

/**
 * Resolves where an authenticated user should land after login or when visiting `/`.
 */
export function resolvePostLoginPath({
  role,
  onboardingComplete = true,
  requestedFrom = '',
  homePath = '',
} = {}) {
  const safeHome = isSafeInternalPath(homePath) ? homePath : getDashboardPathForRole(role);

  if (!onboardingComplete && (role === 'student' || role === 'learner')) {
    return '/onboarding';
  }

  if (typeof requestedFrom === 'string' && isSafeInternalPath(requestedFrom)) {
    const cleanPath = requestedFrom.split(/[?#]/)[0];
    const isAuthOrRoot = cleanPath === '/' || cleanPath === '/login' || cleanPath === '/onboarding';
    if (!isAuthOrRoot && isRoleAllowedOnPath(role, requestedFrom)) {
      return requestedFrom;
    }
  }

  return safeHome;
}

/**
 * Pure route guard state resolver so protected and public-home routes behave identically.
 * Strictly enforces allowedRoles without bypassing for super_admin on learner-only routes.
 */
export function resolveRouteAccess({
  authReady,
  profileLoading,
  user,
  profile,
  profileError,
  allowedRoles,
} = {}) {
  if (!authReady) return 'loading';
  if (!user) return 'unauthenticated';
  if (profileLoading) return 'loading';
  if (!profile) return profileError ? 'profile-error' : 'loading';

  const isMasterAdmin = String(user.email || '').toLowerCase() === MASTER_ADMIN_EMAIL;
  if (!isMasterAdmin && profile.accountStatus === 'suspended') {
    return 'suspended';
  }

  if (
    Array.isArray(allowedRoles)
    && allowedRoles.length > 0
    && !allowedRoles.includes(profile.role)
  ) {
    return 'forbidden';
  }

  return 'allowed';
}

export function getOnboardingStorageKey(uid) {
  const clean = typeof uid === 'string' ? uid.trim() : '';
  return clean ? `ss_onboarding_done_${clean}` : '';
}

function getDefaultStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function isOnboardingCompletedLocally(uid, storage = getDefaultStorage()) {
  if (isGuestUid(uid)) return true;
  const key = getOnboardingStorageKey(uid);
  if (!key || !storage) return false;
  try {
    return storage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingCompletedLocally(uid, storage = getDefaultStorage()) {
  if (isGuestUid(uid)) return;
  const key = getOnboardingStorageKey(uid);
  if (!key || !storage) return;
  try {
    storage.setItem(key, '1');
  } catch {
    // Ignore storage quota/privacy-mode errors
  }
}

/**
 * Resolves effective onboarding completion combining profile state and per-user local persistence.
 * Ensures unverified email users or users who skipped/saved onboarding are never looped back on reload.
 */
export function resolveEffectiveOnboardingComplete(profile, uid, storage = getDefaultStorage()) {
  if (profile?.isGuest || profile?.role === 'guest' || isGuestUid(uid || profile?.uid)) return true;
  if (profile?.onboardingComplete !== false) return true;
  return isOnboardingCompletedLocally(uid || profile?.uid, storage);
}
