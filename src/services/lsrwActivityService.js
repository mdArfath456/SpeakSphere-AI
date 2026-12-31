import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { callAiEndpoint } from '../lib/apiClient.js';
import { recordSkillPracticeScore } from './studentLearningProfileService.js';
import {
  addGuestActivity,
  guestCacheGet,
  guestCacheSet,
  isGuestUid,
  isGuestUser,
} from '../lib/guestSession.js';

const STORAGE_PREFIX = 'ss_lsrw_act_v2_';
const HISTORY_PREFIX = 'ss_lsrw_titles_v2_';
const clientInFlight = new Map();

function buildStorageKey({ uid, skill, stageId, difficulty, mode }) {
  const safeUid = String(uid || 'guest_anon').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  const safeMode = String(mode || 'default').toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24);
  return `${STORAGE_PREFIX}${safeUid}_${skill}_${stageId}_${difficulty}_${safeMode}`;
}

function getRecentTitles(uid, skill) {
  const safeUid = uid || 'guest_anon';
  const key = `${HISTORY_PREFIX}${safeUid}_${skill}`;
  if (isGuestUid(safeUid)) {
    const list = guestCacheGet('lsrwTitles', key);
    return Array.isArray(list) ? list.slice(-12) : [];
  }
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(key);
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.slice(-12) : [];
  } catch {
    return [];
  }
}

function recordRecentTitle(uid, skill, title) {
  if (!title) return;
  const safeUid = uid || 'guest_anon';
  const key = `${HISTORY_PREFIX}${safeUid}_${skill}`;
  const next = [...getRecentTitles(safeUid, skill).filter((t) => t !== title), title].slice(-12);
  if (isGuestUid(safeUid)) {
    guestCacheSet('lsrwTitles', key, next);
    return;
  }
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(next));
  } catch {
    // ignore quota issues
  }
}

export function readCachedLsrwActivity(params) {
  const key = buildStorageKey(params);
  if (isGuestUid(params?.uid)) {
    return guestCacheGet('lsrwActivities', key);
  }
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeCachedLsrwActivity(params, activity) {
  if (!activity) return;
  const key = buildStorageKey(params);
  if (isGuestUid(params?.uid)) {
    guestCacheSet('lsrwActivities', key, activity);
    return;
  }
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(key, JSON.stringify(activity));
  } catch {
    // ignore storage quota
  }
}

/**
 * Fetches or generates a fresh, cohesive LSRW activity via isolated Service 1 (/api/lsrw/generate).
 * Features in-flight deduplication and non-repeating title history.
 */
export async function fetchOrGenerateLsrwActivity({
  uid,
  skill,
  stageId,
  stageLabel,
  ageGroup = '',
  programme = '',
  subject = 'English',
  level = 'Intermediate',
  difficulty = 'medium',
  mode = '',
  forceRegenerate = false,
}) {
  const keyParams = { uid, skill, stageId, difficulty, mode };
  if (!forceRegenerate) {
    const cached = readCachedLsrwActivity(keyParams);
    if (cached && cached.id) {
      return { activity: cached, cached: true, latencyMs: 0, model: cached._model || '' };
    }
  }

  const flightKey = `${buildStorageKey(keyParams)}_${forceRegenerate ? 'fresh' : 'init'}`;
  if (clientInFlight.has(flightKey)) {
    return clientInFlight.get(flightKey);
  }

  const avoidTitles = getRecentTitles(uid, skill);
  const promise = callAiEndpoint('/api/lsrw/generate', {
    skill,
    stageId,
    stageLabel,
    ageGroup,
    programme,
    subject,
    level,
    difficulty,
    mode,
    avoidTitles,
    forceRegenerate,
    variationNonce: forceRegenerate ? `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}` : '',
  })
    .then((result) => {
      if (!result?.activity) {
        throw new Error(`Could not generate a valid ${skill} activity. Please try again.`);
      }
      const enriched = { ...result.activity, _model: result.model || '' };
      writeCachedLsrwActivity(keyParams, enriched);
      recordRecentTitle(uid, skill, enriched.title);
      return {
        activity: enriched,
        cached: Boolean(result.cached),
        latencyMs: Number(result.latencyMs) || 0,
        model: result.model || '',
        keySource: result.keySource || '',
      };
    })
    .finally(() => {
      clientInFlight.delete(flightKey);
    });

  clientInFlight.set(flightKey, promise);
  return promise;
}

/**
 * Evaluates a Listening or Reading question via /api/lsrw/evaluate.
 * MCQ and True/False grade instantaneously (0ms) on the server without consuming Gemini quota.
 */
export async function evaluateLsrwActivityAnswer({
  question,
  passage = '',
  userAnswer,
  language = 'English',
  explainInMyLanguage = false,
  level = 'Intermediate',
  stageLabel = 'Learner',
}) {
  return callAiEndpoint('/api/lsrw/evaluate', {
    question,
    passage,
    userAnswer,
    language,
    explainInMyLanguage,
    level,
    stageLabel,
  });
}

/**
 * Persists a completed LSRW activity record and updates the learner's skill profile in Firestore.
 */
export async function saveLsrwActivityCompletion({
  user,
  skillProfile,
  skill,
  title,
  score,
  minutes = 8,
  onSkillProfileUpdated = null,
}) {
  const safeScore = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  if (isGuestUser(user)) {
    addGuestActivity({
      skill,
      title: String(title || `${skill} Activity`).slice(0, 140),
      minutes,
      score: safeScore,
    });
    recordSkillPracticeScore({
      user,
      currentProfile: skillProfile,
      skill,
      activityScore: safeScore,
      weight: 0.2,
      onUpdated: onSkillProfileUpdated,
    }).catch(() => {});
    return;
  }
  if (!user?.emailVerified) return;
  try {
    await addDoc(collection(db, 'dailyActivities'), {
      ownerId: user.uid,
      skill,
      title: String(title || `${skill} Activity`).slice(0, 140),
      minutes,
      score: safeScore,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking save
  }
  recordSkillPracticeScore({
    user,
    currentProfile: skillProfile,
    skill,
    activityScore: safeScore,
    weight: 0.2,
    onUpdated: onSkillProfileUpdated,
  }).catch(() => {});
}
