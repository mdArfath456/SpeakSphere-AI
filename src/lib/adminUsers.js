/**
 * Pure helper functions for Master Admin overview stats, user table formatting,
 * search/status filtering, and safe display fallbacks (zero fake/mock values).
 */

export const MASTER_ADMIN_EMAIL = 'arfath12356@gmail.com';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Safely converts Firestore Timestamp, Date, ISO string, or epoch ms to epoch ms.
 * Returns null if missing or invalid.
 */
export function toEpochMs(value) {
  if (!value) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof value === 'object') {
    if (typeof value.toMillis === 'function') {
      const ms = value.toMillis();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof value.toDate === 'function') {
      const ms = value.toDate()?.getTime?.();
      return Number.isFinite(ms) ? ms : null;
    }
    if (typeof value.seconds === 'number') {
      return Math.round(value.seconds * 1000);
    }
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function formatAdminDate(value) {
  const ms = toEpochMs(value);
  if (ms === null) return 'Not recorded';
  try {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(ms));
  } catch {
    return 'Not recorded';
  }
}

export function formatAdminDateTime(value) {
  const ms = toEpochMs(value);
  if (ms === null) return 'Not recorded';
  try {
    return new Intl.DateTimeFormat('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  } catch {
    return 'Not recorded';
  }
}

export function getUserAccountStatus(userDoc) {
  return userDoc?.accountStatus === 'suspended' ? 'inactive' : 'active';
}

export function isProtectedAdminUser(userDoc, currentUid = '') {
  if (!userDoc) return false;
  const uid = String(userDoc.uid || userDoc.id || '');
  const email = String(userDoc.email || '').toLowerCase();
  return (Boolean(currentUid) && uid === currentUid) || email === MASTER_ADMIN_EMAIL;
}

export function getUserInitials(userDoc) {
  const source = String(userDoc?.displayName || userDoc?.email || 'U').trim();
  if (!source) return 'U';
  const clean = source.includes('@') ? source.split('@')[0] : source;
  const parts = clean.split(/[\s._-]+/).filter(Boolean).slice(0, 2);
  const initials = parts.map((part) => part[0]?.toUpperCase() || '').join('');
  return initials || 'U';
}

export function resolveProviderLabel(rawProvider) {
  const clean = String(rawProvider || '').trim().toLowerCase();
  if (!clean) return 'Not recorded';
  if (clean.includes('google')) return 'Google';
  if (clean.includes('password') || clean.includes('email')) return 'Email & Password';
  return rawProvider;
}

export function getSafePhotoUrl(url) {
  if (typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) return trimmed;
  return '';
}

/**
 * Computes real overview KPI counts strictly from loaded Firestore user records.
 */
export function computeAdminStats(users = [], nowMs = Date.now()) {
  const list = Array.isArray(users) ? users : [];
  let activeUsers = 0;
  let inactiveUsers = 0;
  let newLast7Days = 0;
  const cutoff = nowMs - SEVEN_DAYS_MS;

  for (const u of list) {
    if (getUserAccountStatus(u) === 'inactive') {
      inactiveUsers += 1;
    } else {
      activeUsers += 1;
    }
    const createdMs = toEpochMs(u?.createdAt);
    if (createdMs !== null && createdMs >= cutoff && createdMs <= nowMs + 60_000) {
      newLast7Days += 1;
    }
  }

  return {
    totalUsers: list.length,
    activeUsers,
    inactiveUsers,
    newLast7Days,
  };
}

export function getRecentlyRegisteredUsers(users = [], maxItems = 5) {
  const list = Array.isArray(users) ? [...users] : [];
  list.sort((a, b) => (toEpochMs(b?.createdAt) || 0) - (toEpochMs(a?.createdAt) || 0));
  return list.slice(0, Math.max(0, maxItems));
}

export function getRecentlyUpdatedUsers(users = [], maxItems = 5) {
  const list = Array.isArray(users) ? [...users] : [];
  list.sort(
    (a, b) =>
      (toEpochMs(b?.updatedAt || b?.createdAt) || 0) - (toEpochMs(a?.updatedAt || a?.createdAt) || 0),
  );
  return list.slice(0, Math.max(0, maxItems));
}

export function filterAdminUsers(users = [], { search = '', statusFilter = 'all' } = {}) {
  const list = Array.isArray(users) ? users : [];
  const q = String(search || '').trim().toLowerCase();

  return list.filter((u) => {
    const status = getUserAccountStatus(u);
    if (statusFilter === 'active' && status !== 'active') return false;
    if (statusFilter === 'inactive' && status !== 'inactive') return false;
    if (!q) return true;
    return (
      String(u?.displayName || '').toLowerCase().includes(q)
      || String(u?.email || '').toLowerCase().includes(q)
      || String(u?.uid || u?.id || '').toLowerCase().includes(q)
    );
  });
}

/**
 * Enriches ONLY the signed-in Master Admin's own record with live metadata
 * directly available from Firebase Auth (never fabricates fields for other users).
 */
export function enrichOwnAdminRecord(userDoc, authUser) {
  if (!userDoc || !authUser) return userDoc;
  const uid = String(userDoc.uid || userDoc.id || '');
  if (!uid || uid !== authUser.uid) return userDoc;

  const providerId = authUser.providerData?.[0]?.providerId || '';
  return {
    ...userDoc,
    photoURL: userDoc.photoURL || authUser.photoURL || '',
    authProvider: userDoc.authProvider || providerId || '',
    lastLoginAt: userDoc.lastLoginAt || authUser.metadata?.lastSignInTime || null,
    emailVerified: typeof userDoc.emailVerified === 'boolean'
      ? userDoc.emailVerified
      : Boolean(authUser.emailVerified),
    createdAt: userDoc.createdAt || authUser.metadata?.creationTime || null,
  };
}
