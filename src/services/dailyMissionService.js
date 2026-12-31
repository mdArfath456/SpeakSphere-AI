import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { DAILY_MISSIONS } from '../data/curriculumEngine.js';
import { detectLearningGaps } from '../lib/lsrwEngine.js';
import {
  computeSessionStats,
  getLocalDateKey,
  getSessionDocId,
  resolveEducationStage,
  shouldGenerateNewSession,
} from '../lib/questionEngine.js';
import { generatePersonalizedDailyQuestions } from './aiQuestionGenerator.js';
import {
  loadPersistentQuestionHistory,
  savePersistentQuestionHistory,
} from './questionHistoryService.js';
import { callAiEndpoint } from '../lib/apiClient.js';
import {
  computeMissionSessionStats,
  computeMissionXp,
  formatUserFriendlyMissionError,
  getMissionSessionDocId,
  mergeRefreshedMissions,
  validateMissionCompletion,
} from '../lib/learningLabs.js';
import { recordMistakeEntry } from './learningLabService.js';
import {
  addGuestActivity,
  getGuestActivities,
  getGuestMistakes,
  guestCacheGet,
  guestCacheSet,
  isGuestUid,
  isGuestUser,
} from '../lib/guestSession.js';
import { ERROR_CATEGORIES, logAppError } from '../lib/errorHandler.js';

const LOCAL_CACHE_PREFIX = 'ss_daily_session_';
const inFlightSessionLoads = new Map();
const inFlightMissionLoads = new Map();

function readLocalSessionCache(sessionId) {
  if (isGuestUid(sessionId)) {
    return guestCacheGet('dailySessions', sessionId);
  }
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${LOCAL_CACHE_PREFIX}${sessionId}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeLocalSessionCache(sessionId, session) {
  if (!session) return;
  if (isGuestUid(sessionId)) {
    guestCacheSet('dailySessions', sessionId, session);
    return;
  }
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${LOCAL_CACHE_PREFIX}${sessionId}`, JSON.stringify(session));
  } catch {
    // Ignore storage quota safely
  }
}

async function persistDailySessionDoc(sessionId, sessionDoc) {
  const ref = doc(db, 'dailySessions', sessionId);
  const existingSnap = await getDoc(ref).catch(() => null);
  if (existingSnap?.exists()) {
    const updatePayload = {
      questions: sessionDoc.questions,
      completedCount: sessionDoc.completedCount,
      totalCount: sessionDoc.totalCount,
      averageScore: sessionDoc.averageScore,
      status: sessionDoc.status,
      difficultyMode: sessionDoc.difficultyMode,
      provider: sessionDoc.provider,
      updatedAt: serverTimestamp(),
      ...(sessionDoc.previousCompletedMissions
        ? { previousCompletedMissions: sessionDoc.previousCompletedMissions }
        : {}),
    };
    await updateDoc(ref, updatePayload);
    return;
  }
  await setDoc(ref, {
    ...sessionDoc,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Legacy mission ordering helper kept for existing views.
 */
export function getRecommendedMissions(skillProfile) {
  const { weakestSkill } = detectLearningGaps(skillProfile || {});
  return [...DAILY_MISSIONS].sort((a, b) => {
    const aMatch = a.skill === weakestSkill ? 0 : 1;
    const bMatch = b.skill === weakestSkill ? 0 : 1;
    return aMatch - bMatch;
  });
}

export async function loadCompletedMissionIds(user) {
  if (!user) return [];
  if (isGuestUser(user)) {
    const doneTitles = new Set(getGuestActivities().map((a) => a?.title));
    return DAILY_MISSIONS.filter((m) => doneTitles.has(m.title)).map((m) => m.id);
  }
  const q = query(collection(db, 'dailyActivities'), where('ownerId', '==', user.uid), limit(50));
  const snap = await getDocs(q);
  const doneTitles = new Set(snap.docs.map((d) => d.data()?.title));
  return DAILY_MISSIONS.filter((m) => doneTitles.has(m.title)).map((m) => m.id);
}

export async function completeMissionRecord(user, mission, score = 100) {
  if (!user || !mission) return false;
  if (isGuestUser(user)) {
    addGuestActivity({
      skill: mission.skill,
      title: mission.title,
      minutes: mission.minutes,
      score: Math.max(0, Math.min(100, Math.round(Number(score) || 100))),
    });
    return true;
  }
  if (!user.emailVerified) return false;
  await addDoc(collection(db, 'dailyActivities'), {
    ownerId: user.uid,
    skill: mission.skill,
    title: mission.title,
    minutes: mission.minutes,
    score: Math.max(0, Math.min(100, Math.round(Number(score) || 100))),
    createdAt: serverTimestamp(),
  });
  return true;
}

/**
 * Pulls a student's recent unresolved mistake summaries so generated questions reinforce weak areas.
 */
async function fetchRecentMistakes(user) {
  if (!user?.uid) return [];
  if (isGuestUser(user)) {
    return getGuestMistakes()
      .filter((m) => m && !m.resolved)
      .slice(0, 6)
      .map((m) => `${m.category}: "${m.original}" -> "${m.corrected}"`);
  }
  try {
    const q = query(
      collection(db, 'mistakeHistory'),
      where('ownerId', '==', user.uid),
      limit(12)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data())
      .filter((m) => m && !m.resolved)
      .slice(0, 6)
      .map((m) => `${m.category}: "${m.original}" -> "${m.corrected}"`);
  } catch {
    return [];
  }
}

/**
 * Loads the student's active same-day session from Firestore (or cache),
 * generating a brand-new Gemini personalized session ONLY if none exists for today.
 * Refreshing or logging out/in restores the exact same-day session with zero duplicate API calls.
 */
export async function loadOrCreateDailySession({
  user,
  profile,
  skillProfile,
  difficultyMode = 'adaptive',
  focusSkill = 'all',
  forceRegenerate = false,
  overrideStage = '',
  count = 6,
}) {
  if (!user?.uid) {
    throw new Error('Please sign in to load your personalized daily session.');
  }

  const safeProfile = profile && typeof profile === 'object' ? profile : {};
  const safeSkillProfile = skillProfile && typeof skillProfile === 'object' ? skillProfile : {};
  const dateKey = getLocalDateKey();
  const sessionId = getSessionDocId(user.uid, dateKey);
  const requestKey = `${sessionId}:${forceRegenerate ? 'refresh' : 'load'}:${difficultyMode}:${focusSkill}:${overrideStage || ''}`;

  if (inFlightSessionLoads.has(requestKey)) {
    return inFlightSessionLoads.get(requestKey);
  }

  const run = async () => {
    const stage = resolveEducationStage(
      overrideStage || safeProfile.educationStage,
      safeProfile.educationalCategory
    );

    // Step 1: Try restoring active same-day session (Firestore first, then memory/session cache)
    if (!forceRegenerate) {
      if (!isGuestUser(user)) {
        try {
          const snap = await getDoc(doc(db, 'dailySessions', sessionId));
          if (snap.exists()) {
            const data = { id: snap.id, ...snap.data() };
            if (!shouldGenerateNewSession({ existingSession: data, expectedDateKey: dateKey, uid: user.uid })) {
              writeLocalSessionCache(sessionId, data);
              return { session: data, source: 'firestore' };
            }
          }
        } catch {
          // Fall through to cache check if Firestore unavailable
        }
      }

      const cached = readLocalSessionCache(sessionId);
      if (!shouldGenerateNewSession({ existingSession: cached, expectedDateKey: dateKey, uid: user.uid })) {
        return { session: cached, source: 'cache' };
      }
    }

    // Step 2: Gather learner history & recent mistakes for genuine personalization
    const [history, recentMistakes] = await Promise.all([
      loadPersistentQuestionHistory(user),
      fetchRecentMistakes(user),
    ]);
    const avoidFingerprints = Array.from(
      new Set([...history.completedFingerprints, ...history.askedFingerprints])
    ).slice(-40);

    // Step 3: Generate fresh personalized question set via protected Gemini endpoint
    let generated;
    try {
      generated = await generatePersonalizedDailyQuestions({
        uid: user.uid,
        dateKey,
        educationStage: stage.label,
        educationalCategory: safeProfile.educationalCategory || '',
        skillProfile: safeSkillProfile,
        difficultyMode,
        focusSkill,
        recentMistakes,
        learningGoals: Array.isArray(safeProfile.learningGoals) ? safeProfile.learningGoals : [],
        completedFingerprints: avoidFingerprints,
        count,
        variationNonce: forceRegenerate ? String(Date.now()) : '',
      });
    } catch (err) {
      throw new Error(formatUserFriendlyMissionError(err, 'your daily question set'));
    }

    if (!Array.isArray(generated?.questions) || generated.questions.length === 0) {
      throw new Error(formatUserFriendlyMissionError('empty response', 'your daily question set'));
    }

    const stats = computeSessionStats(generated.questions);
    const sessionDoc = {
      ownerId: user.uid,
      sessionDate: dateKey,
      stageId: generated.stage.id,
      stageLabel: generated.stage.label,
      ageGroup: generated.stage.ageGroup,
      programme: generated.stage.programme,
      difficultyMode,
      focusSkill,
      provider: generated.provider,
      questions: generated.questions,
      completedCount: stats.completedCount,
      totalCount: stats.totalCount,
      averageScore: stats.averageScore,
      status: stats.isCompleted ? 'completed' : 'active',
    };

    // Step 4: Save session & asked fingerprints privately under student's account
    const fullSession = { id: sessionId, ...sessionDoc };
    writeLocalSessionCache(sessionId, fullSession);

    if (user.emailVerified && !isGuestUser(user)) {
      try {
        await persistDailySessionDoc(sessionId, sessionDoc);
        await savePersistentQuestionHistory(user, {
          addAsked: generated.questions.map((q) => q.fingerprint),
        });
      } catch (err) {
        logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'daily-session-persist', level: 'warn' });
      }
    } else if (isGuestUser(user)) {
      await savePersistentQuestionHistory(user, {
        addAsked: generated.questions.map((q) => q.fingerprint),
      });
    }

    return { session: fullSession, source: 'generated' };
  };

  const promise = run().finally(() => {
    inFlightSessionLoads.delete(requestKey);
  });
  inFlightSessionLoads.set(requestKey, promise);
  return promise;
}

/**
 * Generates an extra custom practice session (different stage, skill, or difficulty)
 * without overwriting today's primary daily session.
 */
export async function generateCustomPracticeSession({
  user,
  profile,
  skillProfile,
  stageIdOrLabel,
  difficultyMode = 'adaptive',
  focusSkill = 'all',
  count = 5,
}) {
  const [history, recentMistakes] = await Promise.all([
    loadPersistentQuestionHistory(user),
    fetchRecentMistakes(user),
  ]);
  const avoidFingerprints = Array.from(
    new Set([...history.completedFingerprints, ...history.askedFingerprints])
  ).slice(-40);

  const generated = await generatePersonalizedDailyQuestions({
    uid: user.uid,
    dateKey: getLocalDateKey(),
    educationStage: stageIdOrLabel || profile?.educationStage,
    educationalCategory: profile?.educationalCategory || '',
    skillProfile: skillProfile || {},
    difficultyMode,
    focusSkill,
    recentMistakes,
    learningGoals: profile?.learningGoals || [],
    completedFingerprints: avoidFingerprints,
    count,
    variationNonce: `custom_${Date.now()}`,
  });

  const stats = computeSessionStats(generated.questions);
  return {
    id: `custom_${Date.now()}`,
    isCustomPractice: true,
    ownerId: user.uid,
    sessionDate: getLocalDateKey(),
    stageId: generated.stage.id,
    stageLabel: generated.stage.label,
    ageGroup: generated.stage.ageGroup,
    programme: generated.stage.programme,
    difficultyMode,
    focusSkill,
    provider: generated.provider,
    questions: generated.questions,
    completedCount: stats.completedCount,
    totalCount: stats.totalCount,
    averageScore: stats.averageScore,
    status: 'active',
  };
}

/**
 * Persists a single completed question answer & updates stats, history, dailyActivities, and mistakeHistory.
 */
export async function saveQuestionCompletion({ user, session, questionId, userAnswer, evaluation }) {
  if (!session || !Array.isArray(session.questions)) return session;

  const updatedQuestions = session.questions.map((q) => {
    if (q.id !== questionId) return q;
    return {
      ...q,
      status: 'completed',
      userAnswer: String(userAnswer || '').slice(0, 1500),
      score: Math.max(0, Math.min(100, Math.round(Number(evaluation?.score) || 0))),
      aiFeedback: evaluation || null,
      completedAt: new Date().toISOString(),
    };
  });

  const targetQ = updatedQuestions.find((q) => q.id === questionId);
  const stats = computeSessionStats(updatedQuestions);
  const updatedSession = {
    ...session,
    questions: updatedQuestions,
    completedCount: stats.completedCount,
    totalCount: stats.totalCount,
    averageScore: stats.averageScore,
    status: stats.isCompleted ? 'completed' : 'active',
  };

  if (!session.isCustomPractice && session.id) {
    writeLocalSessionCache(session.id, updatedSession);
  }

  if (isGuestUser(user)) {
    if (targetQ) {
      await savePersistentQuestionHistory(user, {
        addCompleted: [targetQ.fingerprint],
        deltaAnswered: 1,
        deltaCorrect: evaluation?.isCorrect ? 1 : 0,
      });
      addGuestActivity({
        skill: targetQ.skill,
        title: `${targetQ.topic} (${targetQ.classLabel})`.slice(0, 140),
        minutes: Math.max(1, Math.min(30, Number(targetQ.estimatedMinutes) || 4)),
        score: targetQ.score ?? 0,
      });
      if (
        evaluation?.correctedAnswer
        && evaluation?.mistakeCategory
        && evaluation.mistakeCategory.toLowerCase() !== 'none'
      ) {
        await recordMistakeEntry(user, {
          category: evaluation.mistakeCategory,
          original: userAnswer,
          corrected: evaluation.correctedAnswer,
          explanation: evaluation.nativeExplanation || evaluation.feedback || '',
        });
      }
    }
    return updatedSession;
  }

  if (user?.emailVerified) {
    try {
      if (!session.isCustomPractice && session.id) {
        await updateDoc(doc(db, 'dailySessions', session.id), {
          questions: updatedQuestions,
          completedCount: stats.completedCount,
          totalCount: stats.totalCount,
          averageScore: stats.averageScore,
          status: updatedSession.status,
          updatedAt: serverTimestamp(),
        });
      }

      if (targetQ) {
        await savePersistentQuestionHistory(user, {
          addCompleted: [targetQ.fingerprint],
          deltaAnswered: 1,
          deltaCorrect: evaluation?.isCorrect ? 1 : 0,
        });

        await addDoc(collection(db, 'dailyActivities'), {
          ownerId: user.uid,
          skill: targetQ.skill,
          title: `${targetQ.topic} (${targetQ.classLabel})`.slice(0, 140),
          minutes: Math.max(1, Math.min(30, Number(targetQ.estimatedMinutes) || 4)),
          score: targetQ.score ?? 0,
          createdAt: serverTimestamp(),
        });

        if (
          evaluation?.correctedAnswer &&
          evaluation?.mistakeCategory &&
          evaluation.mistakeCategory.toLowerCase() !== 'none'
        ) {
          await recordMistakeEntry(user, {
            category: evaluation.mistakeCategory,
            original: userAnswer,
            corrected: evaluation.correctedAnswer,
            explanation: evaluation.nativeExplanation || evaluation.feedback || '',
          });
        }

        // Save immutable assessment record when the entire daily session is completed
        if (stats.isCompleted && !session.isCustomPractice) {
          await addDoc(collection(db, 'assessments'), {
            ownerId: user.uid,
            type: 'module',
            listeningScore: stats.skillBreakdown.listening?.averageScore ?? stats.averageScore,
            speakingScore: stats.skillBreakdown.speaking?.averageScore ?? stats.averageScore,
            readingScore: stats.skillBreakdown.reading?.averageScore ?? stats.averageScore,
            writingScore: stats.skillBreakdown.writing?.averageScore ?? stats.averageScore,
            createdAt: serverTimestamp(),
          });
        }
      }
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'daily-question-sync', level: 'warn' });
    }
  }

  return updatedSession;
}

/**
 * Retrieves incomplete sessions from earlier calendar days so unfinished activities stay accessible.
 */
export async function loadIncompletePastSessions(user) {
  if (!user?.uid || isGuestUser(user)) return [];
  const today = getLocalDateKey();
  try {
    const q = query(
      collection(db, 'dailySessions'),
      where('ownerId', '==', user.uid),
      limit(15)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((s) => s.sessionDate !== today && s.status !== 'completed')
      .sort((a, b) => String(b.sessionDate || '').localeCompare(String(a.sessionDate || '')));
  } catch {
    return [];
  }
}

/**
 * Phase 5: Loads or creates a student's balanced 4-skill (L/S/R/W) AI Daily Missions session.
 * Persists in Firestore `dailySessions/{uid}_{YYYYMMDD}_missions` so refreshing/re-login restores it
 * without re-calling Gemini.
 */
export async function loadOrCreateDailyMissions({
  user,
  profile,
  skillProfile,
  forceRegenerate = false,
}) {
  if (!user?.uid) {
    throw new Error('Please sign in to view your personalized daily missions.');
  }

  const safeProfile = profile && typeof profile === 'object' ? profile : {};
  const safeSkillProfile = skillProfile && typeof skillProfile === 'object' ? skillProfile : {};
  const dateKey = getLocalDateKey();
  const sessionId = getMissionSessionDocId(user.uid, dateKey);
  const requestKey = `${sessionId}:${forceRegenerate ? 'refresh' : 'load'}`;

  if (inFlightMissionLoads.has(requestKey)) {
    return inFlightMissionLoads.get(requestKey);
  }

  const run = async () => {
    const stage = resolveEducationStage(safeProfile.educationStage, safeProfile.educationalCategory);
    let existingSession = null;

    // Load today's existing mission session from Firestore or cache
    if (!isGuestUser(user)) {
      try {
        const snap = await getDoc(doc(db, 'dailySessions', sessionId));
        if (snap.exists()) {
          const data = { id: snap.id, ...snap.data() };
          if (data.sessionDate === dateKey && Array.isArray(data.questions) && data.questions.length > 0) {
            existingSession = data;
            if (!forceRegenerate) {
              writeLocalSessionCache(sessionId, data);
              return { session: data, source: 'firestore' };
            }
          }
        }
      } catch {
        // fall through to local session cache
      }
    }

    if (!existingSession) {
      const cached = readLocalSessionCache(sessionId);
      if (
        cached
        && cached.sessionDate === dateKey
        && cached.ownerId === user.uid
        && Array.isArray(cached.questions)
        && cached.questions.length > 0
      ) {
        existingSession = cached;
        if (!forceRegenerate) {
          return { session: cached, source: 'cache' };
        }
      }
    }

    const [recentMistakes, completedTitlesSnap] = await Promise.all([
      fetchRecentMistakes(user),
      isGuestUser(user)
        ? Promise.resolve(null)
        : getDocs(query(collection(db, 'dailyActivities'), where('ownerId', '==', user.uid), limit(25))).catch(() => null),
    ]);
    const existingTitles = Array.isArray(existingSession?.questions)
      ? existingSession.questions.map((m) => String(m?.title || '')).filter(Boolean)
      : [];
    const activityTitles = isGuestUser(user)
      ? getGuestActivities().map((a) => String(a?.title || '')).filter(Boolean)
      : (completedTitlesSnap
          ? completedTitlesSnap.docs.map((d) => String(d.data()?.title || '')).filter(Boolean)
          : []);
    const completedTitles = Array.from(new Set([...existingTitles, ...activityTitles])).slice(0, 15);

    let generated;
    try {
      generated = await callAiEndpoint('/api/ai/missions/generate', {
        dateKey,
        stageLabel: stage.label,
        ageGroup: stage.ageGroup,
        programme: stage.programme,
        skillProfile: safeSkillProfile,
        learningGoals: Array.isArray(safeProfile.learningGoals) ? safeProfile.learningGoals : [],
        recentMistakes,
        completedTitles,
        variationNonce: forceRegenerate ? String(Date.now()) : '',
      });
    } catch (err) {
      throw new Error(formatUserFriendlyMissionError(err, 'your daily missions'));
    }

    const freshMissions = Array.isArray(generated?.missions) ? generated.missions : [];
    if (freshMissions.length === 0) {
      throw new Error(formatUserFriendlyMissionError('empty response', 'your daily missions'));
    }

    // Preserve already verified/completed mission records from today on refresh
    const { merged, preservedCompleted } = forceRegenerate && existingSession
      ? mergeRefreshedMissions(existingSession.questions, freshMissions)
      : { merged: freshMissions, preservedCompleted: [] };

    const priorHistory = Array.isArray(existingSession?.previousCompletedMissions)
      ? existingSession.previousCompletedMissions
      : [];
    const previousCompletedMissions = preservedCompleted.length >= 4
      ? [...priorHistory, ...preservedCompleted].slice(-12)
      : priorHistory;

    const stats = computeMissionSessionStats(merged);
    const sessionDoc = {
      ownerId: user.uid,
      sessionDate: dateKey,
      stageId: stage.id,
      stageLabel: stage.label,
      ageGroup: stage.ageGroup,
      programme: stage.programme,
      difficultyMode: 'adaptive',
      focusSkill: 'missions',
      provider: generated.provider || 'gemini-3.5-flash-lite',
      questions: merged,
      completedCount: stats.completedCount,
      totalCount: stats.totalCount,
      averageScore: stats.averageScore,
      status: stats.isCompleted ? 'completed' : 'active',
      ...(previousCompletedMissions.length > 0 ? { previousCompletedMissions } : {}),
    };

    const fullSession = { id: sessionId, ...sessionDoc };
    writeLocalSessionCache(sessionId, fullSession);

    if (user.emailVerified && !isGuestUser(user)) {
      try {
        await persistDailySessionDoc(sessionId, sessionDoc);
      } catch (err) {
        logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'daily-missions-persist', level: 'warn' });
      }
    }

    return { session: fullSession, source: 'generated' };
  };

  const promise = run().finally(() => {
    inFlightMissionLoads.delete(requestKey);
  });
  inFlightMissionLoads.set(requestKey, promise);
  return promise;
}

/**
 * Evaluates a mission submission with Gemini, awards verified XP ONLY upon real AI evaluation,
 * updates Firestore mission progress, logs daily activity, and deduplicates mistakes.
 */
export async function submitDailyMission({
  user,
  missionSession,
  mission,
  userAnswer,
  language = 'English',
  explainNative = false,
  skillProfile = {},
}) {
  if (!missionSession || !mission) throw new Error('Mission session is unavailable.');
  const trimmed = String(userAnswer || '').trim();
  if (trimmed.length < 5) {
    throw new Error('Please write or record your response before submitting.');
  }

  const skillLevel =
    mission.skill === 'listening'
      ? skillProfile?.listeningLevel
      : mission.skill === 'speaking'
        ? skillProfile?.speakingLevel
        : mission.skill === 'reading'
          ? skillProfile?.readingLevel
          : skillProfile?.writingLevel;

  const evaluation = await callAiEndpoint('/api/ai/questions/evaluate', {
    question: {
      skill: mission.skill,
      type: mission.skill,
      questionType: mission.skill,
      difficulty: mission.difficulty || 'medium',
      topic: mission.title,
      context: mission.passage || '',
      passage: mission.passage || '',
      question: mission.prompt,
      prompt: mission.prompt,
      learningObjective: mission.instructions || `Complete the daily ${mission.skill} mission accurately.`,
      evaluationCriteria: 'Accuracy, grammar, clarity, completeness, and relevance to the mission prompt.',
      expectedAnswerGuidance: mission.sampleHint || 'Any clear, accurate response matching the mission prompt.',
      sampleAnswer: mission.sampleHint || '',
    },
    userAnswer: trimmed,
    language,
    explainInMyLanguage: explainNative,
    skillLevel: skillLevel || 'Intermediate',
    stageLabel: missionSession.stageLabel || 'Learner',
  });

  const check = validateMissionCompletion({ userSubmission: trimmed, evaluation });
  if (!check.valid) {
    throw new Error(check.error);
  }

  const score = Math.max(0, Math.min(100, Math.round(Number(evaluation.score) || 0)));
  const xpAwarded = computeMissionXp({
    difficulty: mission.difficulty,
    score,
    baseXp: mission.xpReward,
    verified: true,
  });

  const updatedMissions = missionSession.questions.map((m) => {
    if (m.id !== mission.id) return m;
    return {
      ...m,
      status: 'completed',
      verified: true,
      userAnswer: trimmed.slice(0, 1500),
      score,
      xpAwarded,
      aiFeedback: evaluation,
      completedAt: new Date().toISOString(),
    };
  });

  const stats = computeMissionSessionStats(updatedMissions);
  const updatedSession = {
    ...missionSession,
    questions: updatedMissions,
    completedCount: stats.completedCount,
    totalCount: stats.totalCount,
    averageScore: stats.averageScore,
    status: stats.isCompleted ? 'completed' : 'active',
  };

  if (missionSession.id) {
    writeLocalSessionCache(missionSession.id, updatedSession);
  }

  if (isGuestUser(user)) {
    addGuestActivity({
      skill: mission.skill,
      title: `Mission: ${mission.title}`.slice(0, 140),
      minutes: Math.max(3, Math.min(25, Number(mission.estimatedMinutes) || 6)),
      score,
    });
    if (
      evaluation?.correctedAnswer
      && evaluation?.mistakeCategory
      && evaluation.mistakeCategory.toLowerCase() !== 'none'
    ) {
      await recordMistakeEntry(user, {
        category: evaluation.mistakeCategory,
        original: trimmed,
        corrected: evaluation.correctedAnswer,
        explanation: evaluation.nativeExplanation || evaluation.feedback || '',
      });
    }
  } else if (user?.emailVerified) {
    try {
      if (missionSession.id) {
        await updateDoc(doc(db, 'dailySessions', missionSession.id), {
          questions: updatedMissions,
          completedCount: stats.completedCount,
          totalCount: stats.totalCount,
          averageScore: stats.averageScore,
          status: updatedSession.status,
          updatedAt: serverTimestamp(),
        });
      }

      await addDoc(collection(db, 'dailyActivities'), {
        ownerId: user.uid,
        skill: mission.skill,
        title: `Mission: ${mission.title}`.slice(0, 140),
        minutes: Math.max(3, Math.min(25, Number(mission.estimatedMinutes) || 6)),
        score,
        createdAt: serverTimestamp(),
      });

      if (
        evaluation?.correctedAnswer &&
        evaluation?.mistakeCategory &&
        evaluation.mistakeCategory.toLowerCase() !== 'none'
      ) {
        await recordMistakeEntry(user, {
          category: evaluation.mistakeCategory,
          original: trimmed,
          corrected: evaluation.correctedAnswer,
          explanation: evaluation.nativeExplanation || evaluation.feedback || '',
        });
      }
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'daily-mission-sync', level: 'warn' });
    }
  }

  return { updatedSession, evaluation, xpAwarded, score };
}

/**
 * Loads incomplete mission sessions from earlier calendar days.
 */
export async function loadIncompletePastMissionSessions(user) {
  if (!user?.uid || isGuestUser(user)) return [];
  const today = getLocalDateKey();
  try {
    const q = query(collection(db, 'dailySessions'), where('ownerId', '==', user.uid), limit(20));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .filter((s) => s.focusSkill === 'missions' && s.sessionDate !== today && s.status !== 'completed')
      .sort((a, b) => String(b.sessionDate || '').localeCompare(String(a.sessionDate || '')));
  } catch {
    return [];
  }
}

export { DAILY_MISSIONS };
