import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { buildQuestionFingerprint } from '../lib/questionEngine.js';
import {
  guestCacheDelete,
  guestCacheGet,
  guestCacheSet,
  isGuestUid,
  isGuestUser,
} from '../lib/guestSession.js';

const MAX_HISTORY_PER_SKILL = 40;
const MAX_LEDGER_FINGERPRINTS = 160;
const STORAGE_PREFIX = 'ss_qhist_';

function storageKey(uid, skill) {
  const safeUid = String(uid || 'guest_anon').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeSkill = String(skill || 'general').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${STORAGE_PREFIX}${safeUid}_${safeSkill}`;
}

export { buildQuestionFingerprint };

export function getAskedKeys(uid, skill) {
  const key = storageKey(uid, skill);
  if (isGuestUid(uid)) {
    const cached = guestCacheGet('questionHistory', key);
    return Array.isArray(cached) ? cached : [];
  }
  if (typeof sessionStorage === 'undefined') return [];
  try {
    const raw = sessionStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function markQuestionsAsked(uid, skill, fingerprints = []) {
  if (!Array.isArray(fingerprints)) return;
  const key = storageKey(uid, skill);
  const existing = getAskedKeys(uid, skill);
  const merged = Array.from(new Set([...existing, ...fingerprints.filter(Boolean)])).slice(-MAX_HISTORY_PER_SKILL);
  if (isGuestUid(uid)) {
    guestCacheSet('questionHistory', key, merged);
    return;
  }
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(key, JSON.stringify(merged));
  } catch {
    // Ignore storage quota errors safely
  }
}

export function clearQuestionHistory(uid, skill) {
  const key = storageKey(uid, skill);
  if (isGuestUid(uid)) {
    guestCacheDelete('questionHistory', key);
    return;
  }
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore safely
  }
}

/**
 * Loads a student's persistent deduplication & completion ledger from Firestore (questionHistory/{uid}).
 */
export async function loadPersistentQuestionHistory(user) {
  const empty = {
    askedFingerprints: [],
    completedFingerprints: [],
    totalAnswered: 0,
    totalCorrect: 0,
  };
  if (!user?.uid) return empty;
  if (isGuestUser(user)) {
    return guestCacheGet('questionHistory', `ledger_${user.uid}`) || empty;
  }
  try {
    const snap = await getDoc(doc(db, 'questionHistory', user.uid));
    if (!snap.exists()) return empty;
    const data = snap.data();
    return {
      askedFingerprints: Array.isArray(data.askedFingerprints) ? data.askedFingerprints : [],
      completedFingerprints: Array.isArray(data.completedFingerprints) ? data.completedFingerprints : [],
      totalAnswered: Number(data.totalAnswered) || 0,
      totalCorrect: Number(data.totalCorrect) || 0,
    };
  } catch {
    return empty;
  }
}

/**
 * Saves updated seen/completed question fingerprints to Firestore (owner-private, verified accounts).
 */
export async function savePersistentQuestionHistory(user, updates = {}) {
  if (!user?.uid) return null;
  if (isGuestUser(user)) {
    const existing = await loadPersistentQuestionHistory(user);
    const nextLedger = {
      askedFingerprints: Array.from(
        new Set([...existing.askedFingerprints, ...(updates.addAsked || []).filter(Boolean)])
      ).slice(-MAX_LEDGER_FINGERPRINTS),
      completedFingerprints: Array.from(
        new Set([...existing.completedFingerprints, ...(updates.addCompleted || []).filter(Boolean)])
      ).slice(-MAX_LEDGER_FINGERPRINTS),
      totalAnswered: existing.totalAnswered + (Number(updates.deltaAnswered) || 0),
      totalCorrect: existing.totalCorrect + (Number(updates.deltaCorrect) || 0),
    };
    guestCacheSet('questionHistory', `ledger_${user.uid}`, nextLedger);
    return nextLedger;
  }
  if (!user.emailVerified) return null;
  try {
    const existing = await loadPersistentQuestionHistory(user);
    const mergedAsked = Array.from(
      new Set([...existing.askedFingerprints, ...(updates.addAsked || []).filter(Boolean)])
    ).slice(-MAX_LEDGER_FINGERPRINTS);
    const mergedCompleted = Array.from(
      new Set([...existing.completedFingerprints, ...(updates.addCompleted || []).filter(Boolean)])
    ).slice(-MAX_LEDGER_FINGERPRINTS);

    const payload = {
      ownerId: user.uid,
      askedFingerprints: mergedAsked,
      completedFingerprints: mergedCompleted,
      totalAnswered: existing.totalAnswered + (Number(updates.deltaAnswered) || 0),
      totalCorrect: existing.totalCorrect + (Number(updates.deltaCorrect) || 0),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'questionHistory', user.uid), payload);
    return {
      askedFingerprints: mergedAsked,
      completedFingerprints: mergedCompleted,
      totalAnswered: payload.totalAnswered,
      totalCorrect: payload.totalCorrect,
    };
  } catch {
    return null;
  }
}
