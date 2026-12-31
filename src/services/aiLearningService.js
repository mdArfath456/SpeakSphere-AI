import { callAiEndpoint } from '../lib/apiClient.js';
import { buildApiUrl } from '../lib/apiConfig.js';
import { SUPPORTED_LANGUAGES, detectLearningGaps, generateStudyPlan } from '../lib/lsrwEngine.js';

export const AI_CAPABILITIES = {
  voiceConversations: true,
  aiAvatarReady: true,
  dynamicQuestionGeneration: true,
  personalizedLearning: true,
  lsrwEvaluation: true,
  dailyMissions: true,
  supportedLanguages: SUPPORTED_LANGUAGES,
};

/**
 * Returns adaptive native-language scaffolding guidance based on skill level.
 */
export function getScaffoldingMode(level, preferredLanguage = 'English') {
  if (level === 'Beginner' || level === 'Elementary') {
    return {
      mode: 'guided-native',
      language: preferredLanguage,
      description: `Detailed ${preferredLanguage} explanations paired with simple English examples.`,
    };
  }
  if (level === 'Intermediate') {
    return {
      mode: 'balanced',
      language: preferredLanguage,
      description: `Concise English coaching with brief ${preferredLanguage} notes.`,
    };
  }
  return {
    mode: 'english-first',
    language: 'English',
    description: `English-first coaching with light ${preferredLanguage} hints only when needed.`,
  };
}

/**
 * Builds a personalized learning snapshot from a learner's live LSRW skill profile.
 */
export function getPersonalizedRecommendations(skillProfile) {
  const gaps = detectLearningGaps(skillProfile || {});
  const plan = generateStudyPlan(skillProfile || {});
  return {
    averageScore: gaps.averageScore,
    weakestSkill: gaps.weakestSkill,
    strongestSkill: gaps.strongestSkill,
    gaps: gaps.gaps,
    plan,
  };
}

/**
 * Sends a single coaching prompt to the protected server-side Gemini tutor endpoint.
 */
export function requestTutorCoaching(payload) {
  return callAiEndpoint('/api/ai/tutor', payload);
}

/**
 * Checks whether the protected backend AI service and auth verifier are ready.
 */
export async function checkAiBackendHealth() {
  const { fetchWithTimeout } = await import('../lib/errorHandler.js');
  const res = await fetchWithTimeout(buildApiUrl('/api/health'), { method: 'GET', cache: 'no-store' }, 8000);
  if (!res.ok) {
    const err = new Error('Could not reach the SpeakSphere AI backend.');
    err.status = res.status;
    throw err;
  }
  return res.json();
}
