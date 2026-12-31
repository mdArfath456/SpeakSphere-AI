import { scoreToLevel, clampScore } from './lsrwEngine.js';

export const ZERO_SKILL_PROFILE = Object.freeze({
  listeningLevel: 'Beginner',
  speakingLevel: 'Beginner',
  readingLevel: 'Beginner',
  writingLevel: 'Beginner',
  listeningScore: 0,
  speakingScore: 0,
  readingScore: 0,
  writingScore: 0,
});

export const USER_SCOPED_SESSION_PREFIXES = Object.freeze([
  'ss_daily_session_',
  'ss_mod_session_',
  'ss_lsrw_act_v2_',
  'ss_qhist_',
]);

/**
 * Returns a clean, normalized LSRW skill profile guaranteed to default to 0 / Beginner
 * when a user has no saved profile yet (never returns fabricated demo scores).
 */
export function normalizeSkillProfile(raw, ownerId = '') {
  if (!raw || typeof raw !== 'object') {
    return {
      ...ZERO_SKILL_PROFILE,
      ...(ownerId ? { ownerId } : {}),
    };
  }
  const listeningScore = clampScore(raw.listeningScore ?? 0);
  const speakingScore = clampScore(raw.speakingScore ?? 0);
  const readingScore = clampScore(raw.readingScore ?? 0);
  const writingScore = clampScore(raw.writingScore ?? 0);
  return {
    ...(ownerId ? { ownerId } : raw.ownerId ? { ownerId: raw.ownerId } : {}),
    listeningScore,
    speakingScore,
    readingScore,
    writingScore,
    listeningLevel: raw.listeningLevel || scoreToLevel(listeningScore),
    speakingLevel: raw.speakingLevel || scoreToLevel(speakingScore),
    readingLevel: raw.readingLevel || scoreToLevel(readingScore),
    writingLevel: raw.writingLevel || scoreToLevel(writingScore),
    ...(raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  };
}

/**
 * Converts a Firestore Timestamp, Date, number, or ISO string to a YYYY-MM-DD local date key.
 */
export function toLocalDateKey(value) {
  if (!value) return '';
  let dateObj = null;
  if (typeof value?.toDate === 'function') {
    dateObj = value.toDate();
  } else if (typeof value?.toMillis === 'function') {
    dateObj = new Date(value.toMillis());
  } else if (value instanceof Date) {
    dateObj = value;
  } else if (typeof value === 'number' || typeof value === 'string') {
    dateObj = new Date(value);
  }
  if (!dateObj || Number.isNaN(dateObj.getTime())) return '';
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, '0');
  const day = String(dateObj.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftLocalDateKey(dateKey, deltaDays) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(y, m - 1, d + deltaDays);
  return toLocalDateKey(dt);
}

/**
 * Calculates the true consecutive learning day streak strictly from a user's
 * completed activity records. Returns 0 when no activities exist or the streak is broken.
 */
export function computeStreakFromActivities(activities, now = new Date()) {
  if (!Array.isArray(activities) || activities.length === 0) return 0;

  const uniqueDays = new Set();
  for (const act of activities) {
    const key = toLocalDateKey(act?.createdAt || act?.completedAt);
    if (key) uniqueDays.add(key);
  }
  if (uniqueDays.size === 0) return 0;

  const todayKey = toLocalDateKey(now);
  const yesterdayKey = shiftLocalDateKey(todayKey, -1);

  let cursor = '';
  if (uniqueDays.has(todayKey)) {
    cursor = todayKey;
  } else if (uniqueDays.has(yesterdayKey)) {
    cursor = yesterdayKey;
  } else {
    return 0;
  }

  let streak = 0;
  while (cursor && uniqueDays.has(cursor)) {
    streak += 1;
    cursor = shiftLocalDateKey(cursor, -1);
  }
  return streak;
}

/**
 * Computes all real user-specific dashboard summary numbers strictly from
 * the authenticated user's profile, skill profile, and activity records.
 */
export function computeDashboardMetrics({ profile, skillProfile, activities = [], now = new Date() } = {}) {
  const safeSkills = normalizeSkillProfile(skillProfile);
  const safeActivities = Array.isArray(activities) ? activities : [];

  const listeningScore = safeSkills.listeningScore;
  const speakingScore = safeSkills.speakingScore;
  const readingScore = safeSkills.readingScore;
  const writingScore = safeSkills.writingScore;
  const hasSkillScores = listeningScore > 0 || speakingScore > 0 || readingScore > 0 || writingScore > 0;
  const hasActivities = safeActivities.length > 0;
  const overallProgress = Math.round((listeningScore + speakingScore + readingScore + writingScore) / 4);

  const xp = Math.max(0, Math.round(Number(profile?.xp) || 0));
  const activityStreak = computeStreakFromActivities(safeActivities, now);
  // Only trust activityStreak when activities were actually queried; never invent a 1-day streak.
  const streakDays = activityStreak;
  const totalMinutesLogged = safeActivities.reduce(
    (sum, item) => sum + Math.max(0, Number(item?.minutes) || 0),
    0,
  );
  const lessonsLogged = safeActivities.length;

  const hasAnyProgress = hasSkillScores || hasActivities || xp > 0;
  const rankedSkills = [
    { skill: 'listening', score: listeningScore },
    { skill: 'speaking', score: speakingScore },
    { skill: 'reading', score: readingScore },
    { skill: 'writing', score: writingScore },
  ].sort((a, b) => a.score - b.score);

  return {
    xp,
    streakDays,
    totalMinutesLogged,
    lessonsLogged,
    overallProgress,
    hasSkillScores,
    hasActivities,
    hasAnyProgress,
    weakestSkill: hasSkillScores ? rankedSkills[0].skill : '',
    strongestSkill: hasSkillScores ? rankedSkills[rankedSkills.length - 1].skill : '',
  };
}

/**
 * Clears ephemeral user-scoped session caches on logout or account switching
 * so one user's cached sessions can never flash for another user in the same tab.
 */
export function clearUserScopedBrowserCaches(targetSessionStorage = typeof sessionStorage !== 'undefined' ? sessionStorage : null) {
  if (!targetSessionStorage) return;
  try {
    const keysToDelete = [];
    for (let i = 0; i < targetSessionStorage.length; i += 1) {
      const key = targetSessionStorage.key(i);
      if (key && USER_SCOPED_SESSION_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keysToDelete.push(key);
      }
    }
    for (const key of keysToDelete) {
      targetSessionStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors in restricted browsing modes
  }
}
