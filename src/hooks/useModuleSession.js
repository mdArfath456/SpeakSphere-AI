import { useCallback, useEffect, useRef, useState } from 'react';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { useAuth } from '../contexts/AuthContext.jsx';
import {
  computeSessionStats,
  getLocalDateKey,
  resolveEducationStage,
} from '../lib/questionEngine.js';
import { generatePersonalizedDailyQuestions } from '../services/aiQuestionGenerator.js';
import {
  loadPersistentQuestionHistory,
  savePersistentQuestionHistory,
} from '../services/questionHistoryService.js';
import { saveQuestionCompletion } from '../services/dailyMissionService.js';
import { recordSkillPracticeScore } from '../services/studentLearningProfileService.js';
import {
  guestCacheGet,
  guestCacheSet,
  isGuestUid,
  isGuestUser,
} from '../lib/guestSession.js';

const CACHE_PREFIX = 'ss_mod_session_';

function makeModuleSessionId(uid, dateKey, scope, stageId) {
  const safeUid = String(uid || 'guest_anon').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 60);
  const safeDate = String(dateKey || '').replace(/[^0-9]/g, '').slice(0, 8);
  const safeScope = String(scope || 'all').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20);
  const safeStage = String(stageId || 'default').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24);
  return `${safeUid}_${safeDate}_${safeScope}_${safeStage}`;
}

function readCache(key) {
  if (isGuestUid(key)) {
    return guestCacheGet('moduleSessions', key);
  }
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${CACHE_PREFIX}${key}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache(key, data) {
  if (!data) return;
  if (isGuestUid(key)) {
    guestCacheSet('moduleSessions', key, data);
    return;
  }
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${CACHE_PREFIX}${key}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota safely
  }
}

/**
 * Shared persistent AI activity hook powered by the centralized Phase 3 question engine.
 * Used across Curriculum, Listening, Speaking, Reading, and Writing so there is ONE single
 * generator and submitted work persists cleanly in Firestore across refreshes.
 */
export function useModuleSession({
  scope = 'all',
  initialStageId = '',
  count = 4,
  autoLoad = true,
}) {
  const { user, profile, skillProfile, authReady, applySkillProfile } = useAuth();
  const resolvedDefault = resolveEducationStage(
    initialStageId || profile?.educationStage,
    profile?.educationalCategory
  );

  const [stageId, setStageId] = useState(resolvedDefault.id);
  const [difficultyMode, setDifficultyMode] = useState('adaptive');
  const [session, setSession] = useState(null);
  const [source, setSource] = useState(''); // firestore | cache | generated
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadedKeyRef = useRef('');

  useEffect(() => {
    if (initialStageId) {
      setStageId(resolveEducationStage(initialStageId).id);
    }
  }, [initialStageId]);

  const loadSession = useCallback(
    async ({
      overrideStageId = stageId,
      overrideDifficulty = difficultyMode,
      forceRegenerate = false,
      customFocusSkill = scope,
    } = {}) => {
      if (!user?.uid) return null;
      const dateKey = getLocalDateKey();
      const stage = resolveEducationStage(overrideStageId, profile?.educationalCategory);
      const sessionId = makeModuleSessionId(user.uid, dateKey, customFocusSkill, stage.id);

      setError('');
      setLoading(true);
      try {
        if (!forceRegenerate) {
          if (!isGuestUser(user)) {
            try {
              const snap = await getDoc(doc(db, 'dailySessions', sessionId));
              if (snap.exists()) {
                const saved = { id: snap.id, ...snap.data() };
                if (saved.ownerId === user.uid && Array.isArray(saved.questions) && saved.questions.length > 0) {
                  writeCache(sessionId, saved);
                  setSession(saved);
                  setSource('firestore');
                  setLoading(false);
                  return saved;
                }
              }
            } catch {
              // Fall back to cache safely
            }
          }

          const cached = readCache(sessionId);
          if (cached && cached.ownerId === user.uid && Array.isArray(cached.questions) && cached.questions.length > 0) {
            setSession(cached);
            setSource('cache');
            setLoading(false);
            return cached;
          }
        }

        const history = await loadPersistentQuestionHistory(user);
        const avoidFingerprints = Array.from(
          new Set([...history.completedFingerprints, ...history.askedFingerprints])
        ).slice(-40);

        const generated = await generatePersonalizedDailyQuestions({
          uid: user.uid,
          dateKey,
          educationStage: stage.label,
          educationalCategory: profile?.educationalCategory || '',
          skillProfile: skillProfile || {},
          difficultyMode: overrideDifficulty,
          focusSkill: customFocusSkill,
          learningGoals: profile?.learningGoals || [],
          completedFingerprints: avoidFingerprints,
          count,
          variationNonce: forceRegenerate ? `${scope}_${Date.now()}` : `${scope}_${stage.id}`,
        });

        const stats = computeSessionStats(generated.questions);
        const nextSession = {
          id: sessionId,
          ownerId: user.uid,
          sessionDate: dateKey,
          stageId: generated.stage.id,
          stageLabel: generated.stage.label,
          ageGroup: generated.stage.ageGroup,
          programme: generated.stage.programme,
          difficultyMode: overrideDifficulty,
          focusSkill: customFocusSkill,
          provider: generated.provider,
          questions: generated.questions,
          completedCount: stats.completedCount,
          totalCount: stats.totalCount,
          averageScore: stats.averageScore,
          status: stats.isCompleted ? 'completed' : 'active',
        };

        writeCache(sessionId, nextSession);
        if (isGuestUser(user)) {
          savePersistentQuestionHistory(user, {
            addAsked: generated.questions.map((q) => q.fingerprint),
          }).catch(() => {});
        } else if (user.emailVerified) {
          const { id: _ignoreId, ...firestorePayload } = nextSession;
          const sessionRef = doc(db, 'dailySessions', sessionId);
          getDoc(sessionRef)
            .then((existingSnap) => {
              if (existingSnap?.exists()) {
                return updateDoc(sessionRef, {
                  questions: firestorePayload.questions,
                  completedCount: firestorePayload.completedCount,
                  totalCount: firestorePayload.totalCount,
                  averageScore: firestorePayload.averageScore,
                  status: firestorePayload.status,
                  difficultyMode: firestorePayload.difficultyMode,
                  provider: firestorePayload.provider,
                  updatedAt: serverTimestamp(),
                });
              }
              return setDoc(sessionRef, {
                ...firestorePayload,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            })
            .catch(() => {});
          savePersistentQuestionHistory(user, {
            addAsked: generated.questions.map((q) => q.fingerprint),
          }).catch(() => {});
        }

        setSession(nextSession);
        setSource('generated');
        return nextSession;
      } catch (err) {
        setError(err?.message || 'Could not generate AI activities right now. Please tap Retry.');
        return null;
      } finally {
        setLoading(false);
      }
    },
    [user, profile, skillProfile, stageId, difficultyMode, scope, count]
  );

  useEffect(() => {
    if (!authReady || !user?.uid) {
      setSession(null);
      setSource('');
      setError('');
      loadedKeyRef.current = '';
      return;
    }
    if (!autoLoad) return;
    const key = `${user.uid}:${scope}:${stageId}`;
    if (loadedKeyRef.current === key) return;
    if (loadedKeyRef.current && !loadedKeyRef.current.startsWith(`${user.uid}:`)) {
      setSession(null);
      setSource('');
      setError('');
    }
    loadedKeyRef.current = key;
    loadSession({ overrideStageId: stageId });
  }, [autoLoad, authReady, user?.uid, scope, stageId, loadSession]);

  const completeItem = useCallback(
    async ({ questionId, userAnswer, evaluation }) => {
      if (!session) return null;
      const targetQ = session.questions.find((q) => q.id === questionId);
      const updated = await saveQuestionCompletion({
        user,
        session,
        questionId,
        userAnswer,
        evaluation,
      });
      setSession(updated);
      if (updated?.id) {
        writeCache(updated.id, updated);
      }

      if (targetQ?.skill && typeof evaluation?.score === 'number') {
        recordSkillPracticeScore({
          user,
          currentProfile: skillProfile,
          skill: targetQ.skill,
          activityScore: evaluation.score,
          weight: 0.2,
          onUpdated: applySkillProfile,
        }).catch(() => {});
      }
      return updated;
    },
    [session, user, skillProfile, applySkillProfile]
  );

  const saveCustomSubmission = useCallback(
    async ({ questionId, userAnswer, score, feedbackObj }) => {
      if (!session || !Array.isArray(session.questions)) return null;
      const updatedQuestions = session.questions.map((q) =>
        q.id === questionId
          ? {
              ...q,
              status: 'completed',
              userAnswer: String(userAnswer || '').slice(0, 2000),
              score: Math.max(0, Math.min(100, Math.round(Number(score) || 0))),
              aiFeedback: feedbackObj || null,
              completedAt: new Date().toISOString(),
            }
          : q
      );
      const stats = computeSessionStats(updatedQuestions);
      const updated = {
        ...session,
        questions: updatedQuestions,
        completedCount: stats.completedCount,
        totalCount: stats.totalCount,
        averageScore: stats.averageScore,
        status: stats.isCompleted ? 'completed' : 'active',
      };
      setSession(updated);
      if (updated.id) writeCache(updated.id, updated);

      if (user?.emailVerified && !isGuestUser(user) && updated.id) {
        updateDoc(doc(db, 'dailySessions', updated.id), {
          questions: updatedQuestions,
          completedCount: stats.completedCount,
          totalCount: stats.totalCount,
          averageScore: stats.averageScore,
          status: updated.status,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
      return updated;
    },
    [session, user]
  );

  return {
    stageId,
    setStageId,
    difficultyMode,
    setDifficultyMode,
    session,
    source,
    loading,
    error,
    setError,
    loadSession,
    completeItem,
    saveCustomSubmission,
    questions: Array.isArray(session?.questions) ? session.questions : [],
  };
}
