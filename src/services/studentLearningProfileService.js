import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { buildSkillMasteryMap, clampScore, scoreToLevel } from '../lib/lsrwEngine.js';
import { isGuestUid, isGuestUser } from '../lib/guestSession.js';

const SKILL_SCORE_KEY = {
  listening: 'listeningScore',
  speaking: 'speakingScore',
  reading: 'readingScore',
  writing: 'writingScore',
};

const SKILL_LEVEL_KEY = {
  listening: 'listeningLevel',
  speaking: 'speakingLevel',
  reading: 'readingLevel',
  writing: 'writingLevel',
};

/**
 * Computes a smooth, progressive proficiency update from normal learning activities
 * without discarding prior progress or requiring a placement test.
 */
export function blendSkillScore(currentScore, activityScore, weight = 0.25) {
  const safeCurrent = clampScore(currentScore);
  const safeActivity = clampScore(activityScore);
  const w = Math.max(0.05, Math.min(0.6, Number(weight) || 0.25));
  return clampScore(Math.round(safeCurrent * (1 - w) + safeActivity * w));
}

export async function fetchStudentLearningProfile(uid) {
  if (!uid || isGuestUid(uid)) return null;
  const snap = await getDoc(doc(db, 'studentSkillProfiles', uid));
  return snap.exists() ? snap.data() : null;
}

export async function recordSkillPracticeScore({
  user,
  currentProfile,
  skill,
  activityScore,
  weight = 0.25,
  onUpdated = null,
}) {
  const scoreField = SKILL_SCORE_KEY[skill];
  const levelField = SKILL_LEVEL_KEY[skill];
  if (!scoreField || !levelField) {
    throw new Error(`Unsupported skill: ${skill}`);
  }

  const nextScore = blendSkillScore(currentProfile?.[scoreField] ?? 0, activityScore, weight);
  const nextProfile = {
    ownerId: user?.uid || currentProfile?.ownerId || '',
    listeningScore: clampScore(currentProfile?.listeningScore ?? 0),
    speakingScore: clampScore(currentProfile?.speakingScore ?? 0),
    readingScore: clampScore(currentProfile?.readingScore ?? 0),
    writingScore: clampScore(currentProfile?.writingScore ?? 0),
    listeningLevel: currentProfile?.listeningLevel || scoreToLevel(currentProfile?.listeningScore ?? 0),
    speakingLevel: currentProfile?.speakingLevel || scoreToLevel(currentProfile?.speakingScore ?? 0),
    readingLevel: currentProfile?.readingLevel || scoreToLevel(currentProfile?.readingScore ?? 0),
    writingLevel: currentProfile?.writingLevel || scoreToLevel(currentProfile?.writingScore ?? 0),
    [scoreField]: nextScore,
    [levelField]: scoreToLevel(nextScore),
  };

  if (user && user.emailVerified && !isGuestUser(user)) {
    await setDoc(doc(db, 'studentSkillProfiles', user.uid), {
      ...nextProfile,
      updatedAt: serverTimestamp(),
    });
  }

  if (typeof onUpdated === 'function') {
    onUpdated(nextProfile);
  }

  return nextProfile;
}

export function getMasterySummary(skillProfile) {
  return buildSkillMasteryMap(skillProfile);
}
