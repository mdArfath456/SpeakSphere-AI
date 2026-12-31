import {
  addDoc,
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { normalizeMistakeKey } from '../lib/learningLabs.js';
import {
  addGuestActivity,
  addGuestConversation,
  addGuestVocabulary,
  addOrIncrementGuestMistake,
  getGuestActivities,
  getGuestConversations,
  getGuestMistakes,
  getGuestVocabulary,
  isGuestSessionActive,
  isGuestUser,
} from '../lib/guestSession.js';
import { ERROR_CATEGORIES, logAppError } from '../lib/errorHandler.js';

/**
 * Loads the student's genuine mistake history from Firestore (newest/most frequent first).
 */
export async function loadStudentMistakes(user, maxItems = 60) {
  if (!user?.uid) return [];
  if (isGuestUser(user)) {
    return getGuestMistakes()
      .slice(0, maxItems)
      .sort((a, b) => (Number(b.occurrences) || 1) - (Number(a.occurrences) || 1));
  }
  try {
    const q = query(
      collection(db, 'mistakeHistory'),
      where('ownerId', '==', user.uid),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (Number(b.occurrences) || 1) - (Number(a.occurrences) || 1));
  } catch {
    return [];
  }
}

/**
 * Automatically saves genuine mistakes into Firestore with deduplication:
 * if an identical category + original mistake already exists, increments `occurrences`
 * and updates `lastSeenAt` instead of inserting duplicate rows.
 */
export async function recordMistakeEntry(user, { category, original, corrected, explanation = '' }) {
  const cleanOriginal = String(original || '').trim().slice(0, 400);
  const cleanCorrected = String(corrected || '').trim().slice(0, 400);
  const cleanCategory = String(category || 'Grammar').trim().slice(0, 80);

  if (!user?.uid || !cleanOriginal || !cleanCorrected) return null;
  if (cleanCategory.toLowerCase() === 'none' || cleanCorrected.toLowerCase() === 'none') return null;
  if (cleanOriginal.toLowerCase() === cleanCorrected.toLowerCase()) return null;

  if (isGuestUser(user)) {
    return addOrIncrementGuestMistake(
      { category: cleanCategory, original: cleanOriginal, corrected: cleanCorrected, explanation },
      normalizeMistakeKey,
    );
  }
  if (!user.emailVerified) return null;

  const targetKey = normalizeMistakeKey(cleanCategory, cleanOriginal);

  try {
    const q = query(
      collection(db, 'mistakeHistory'),
      where('ownerId', '==', user.uid),
      limit(60)
    );
    const snap = await getDocs(q);
    const existing = snap.docs.find((d) => {
      const data = d.data();
      return normalizeMistakeKey(data.category, data.original) === targetKey;
    });

    if (existing) {
      const nextCount = Math.min(1000, (Number(existing.data()?.occurrences) || 1) + 1);
      await updateDoc(doc(db, 'mistakeHistory', existing.id), {
        occurrences: nextCount,
        resolved: false,
        lastSeenAt: serverTimestamp(),
      });
      return { id: existing.id, deduplicated: true, occurrences: nextCount };
    }

    const ref = await addDoc(collection(db, 'mistakeHistory'), {
      ownerId: user.uid,
      category: cleanCategory,
      original: cleanOriginal,
      corrected: cleanCorrected,
      explanation: String(explanation || '').slice(0, 500),
      occurrences: 1,
      lastSeenAt: serverTimestamp(),
      resolved: false,
      createdAt: serverTimestamp(),
    });
    return { id: ref.id, deduplicated: false, occurrences: 1 };
  } catch (err) {
    logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'mistake-save', level: 'warn' });
    return null;
  }
}

/**
 * Saves an AI conversation history record under the student's private `aiConversations` ledger.
 */
export async function saveAiConversationLog(user, { mode, title, language = 'English', summary = '' }) {
  if (!user?.uid) return null;
  const safeMode = ['tutor', 'simulator', 'debate', 'storyworld'].includes(mode) ? mode : 'tutor';
  if (isGuestUser(user)) {
    return addGuestConversation({ mode: safeMode, title, language, summary });
  }
  if (!user.emailVerified) return null;
  try {
    const ref = await addDoc(collection(db, 'aiConversations'), {
      ownerId: user.uid,
      mode: safeMode,
      title: String(title || 'Practice Session').slice(0, 160),
      language: String(language || 'English').slice(0, 32),
      summary: String(summary || '').slice(0, 800),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'conversation-log-save', level: 'warn' });
    return null;
  }
}

/**
 * Loads recent AI conversation logs for a specific mode (tutor, simulator, debate, storyworld).
 */
export async function loadRecentAiConversations(user, mode = null, maxItems = 25) {
  if (!user?.uid) return [];
  if (isGuestUser(user)) {
    return getGuestConversations(mode).slice(0, maxItems);
  }
  try {
    const q = query(
      collection(db, 'aiConversations'),
      where('ownerId', '==', user.uid),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((item) => (!mode ? true : item.mode === mode))
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return tb - ta;
      });
  } catch {
    return [];
  }
}

/**
 * Logs a verified practice activity to `dailyActivities`.
 */
export async function logVerifiedActivity(user, { skill, title, minutes = 5, score = 0 }) {
  if (!user?.uid) return null;
  const safeSkill = ['listening', 'speaking', 'reading', 'writing', 'vocabulary', 'ai_tutor'].includes(skill)
    ? skill
    : 'ai_tutor';
  if (isGuestUser(user)) {
    return addGuestActivity({ skill: safeSkill, title, minutes, score }).id;
  }
  if (!user.emailVerified) return null;
  try {
    const ref = await addDoc(collection(db, 'dailyActivities'), {
      ownerId: user.uid,
      skill: safeSkill,
      title: String(title || 'Learning Activity').slice(0, 140),
      minutes: Math.max(1, Math.min(360, Math.round(Number(minutes) || 5))),
      score: Math.max(0, Math.min(100, Math.round(Number(score) || 0))),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'daily-activity-save', level: 'warn' });
    return null;
  }
}

/**
 * Loads recent pronunciation practice activities from `dailyActivities`.
 */
export async function loadPronunciationHistory(user, maxItems = 15) {
  if (!user?.uid) return [];
  if (isGuestUser(user)) {
    return getGuestActivities()
      .filter((item) => String(item.title || '').startsWith('Pronunciation:'))
      .slice(0, maxItems);
  }
  try {
    const q = query(
      collection(db, 'dailyActivities'),
      where('ownerId', '==', user.uid),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((item) => String(item.title || '').startsWith('Pronunciation:'))
      .sort((a, b) => {
        const ta = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
        const tb = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
        return tb - ta;
      })
      .slice(0, maxItems);
  } catch {
    return [];
  }
}

/**
 * Loads the student's saved vocabulary words from Firestore.
 */
export async function loadStudentVocabulary(user, maxItems = 80) {
  if (!user?.uid) return [];
  if (isGuestUser(user)) {
    return getGuestVocabulary().slice(0, maxItems);
  }
  try {
    const q = query(
      collection(db, 'vocabulary'),
      where('ownerId', '==', user.uid),
      limit(maxItems)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

/**
 * Saves a new word (including optional synonyms, antonyms, and pronunciation guide) to Firestore.
 */
export async function saveVocabularyWord(user, entry) {
  if (!user?.uid || !entry?.word || !entry?.meaning) return null;
  if (isGuestUser(user)) {
    return addGuestVocabulary(entry);
  }
  if (!user.emailVerified) return null;
  const payload = {
    ownerId: user.uid,
    word: String(entry.word).trim().slice(0, 80),
    meaning: String(entry.meaning).trim().slice(0, 300),
    example: String(entry.example || '').trim().slice(0, 300),
    synonyms: Array.isArray(entry.synonyms) ? entry.synonyms.slice(0, 6).map(String) : [],
    antonyms: Array.isArray(entry.antonyms) ? entry.antonyms.slice(0, 6).map(String) : [],
    pronunciation: String(entry.pronunciation || '').trim().slice(0, 80),
    intervalDays: 1,
    repetitions: 0,
    easeFactor: 2.5,
    nextReviewAt: new Date().toISOString(),
    createdAt: serverTimestamp(),
  };
  const ref = await addDoc(collection(db, 'vocabulary'), payload);
  return { id: ref.id, ...payload };
}

/**
 * Loads teacher-supervised group debate topics from Firestore `groupActivities`.
 */
export async function loadDebateGroupActivities(maxItems = 12) {
  if (isGuestSessionActive()) return [];
  try {
    const q = query(collection(db, 'groupActivities'), limit(maxItems));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch {
    return [];
  }
}

/**
 * Awards verified XP to the student's Firestore user profile via AuthContext updater.
 */
export async function awardVerifiedXp({ currentXp = 0, deltaXp = 0, updateUserProfile }) {
  const safeDelta = Math.max(0, Math.min(250, Math.round(Number(deltaXp) || 0)));
  if (safeDelta <= 0 || typeof updateUserProfile !== 'function') return currentXp;
  const nextXp = Math.min(10000000, Math.max(0, Math.round(Number(currentXp) || 0)) + safeDelta);
  await updateUserProfile({ xp: nextXp });
  return nextXp;
}
