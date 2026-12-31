import { callAiEndpoint } from '../lib/apiClient.js';
import {
  buildPersonalizedBlueprint,
  buildQuestionFingerprint,
  resolveEducationStage,
} from '../lib/questionEngine.js';
import { getAskedKeys, markQuestionsAsked } from './questionHistoryService.js';

/**
 * Centralized dynamic question generation contract for LSRW activities.
 * Deduplicates against recently asked fingerprints via questionHistoryService.
 */
export function buildQuestionRequest({ uid, skill, level, trackId, topic, count = 3 }) {
  const avoidKeys = getAskedKeys(uid, skill);
  return {
    skill: skill || 'reading',
    level: level || 'Intermediate',
    trackId: trackId || 'classes-6-8',
    topic: topic || 'Everyday English',
    count: Math.max(1, Math.min(10, Number(count) || 3)),
    avoidFingerprints: avoidKeys.slice(-25),
  };
}

/**
 * Generates a full personalized daily question set via protected /api/ai/questions/generate.
 */
export async function generatePersonalizedDailyQuestions({
  uid,
  dateKey,
  educationStage,
  educationalCategory,
  skillProfile,
  difficultyMode = 'adaptive',
  focusSkill = 'all',
  recentMistakes = [],
  learningGoals = [],
  completedFingerprints = [],
  count = 6,
  variationNonce = '',
}) {
  const stage = resolveEducationStage(educationStage, educationalCategory);
  const blueprint = buildPersonalizedBlueprint({
    uid,
    dateKey,
    stage,
    skillProfile,
    difficultyMode,
    focusSkill,
    recentMistakes,
    learningGoals,
    completedFingerprints,
    count,
    variationNonce,
  });

  const result = await callAiEndpoint('/api/ai/questions/generate', {
    ...blueprint,
    skillProfile: {
      listeningScore: Number(skillProfile?.listeningScore ?? 45),
      speakingScore: Number(skillProfile?.speakingScore ?? 45),
      readingScore: Number(skillProfile?.readingScore ?? 45),
      writingScore: Number(skillProfile?.writingScore ?? 45),
    },
  });

  const questions = Array.isArray(result?.questions) ? result.questions : [];
  if (questions.length > 0) {
    questions.forEach((q) => {
      markQuestionsAsked(uid, q.skill, [q.fingerprint]);
    });
  }

  return {
    stage,
    questions,
    provider: result?.provider || 'gemini-3.5-flash-lite',
    generatedAt: result?.generatedAt || new Date().toISOString(),
  };
}

/**
 * Legacy single-prompt helper kept intact for existing callers.
 */
export async function generateDynamicPrompt({ uid, skill, level, trackId, language = 'English', topic }) {
  const req = buildQuestionRequest({ uid, skill, level, trackId, topic, count: 1 });
  const response = await callAiEndpoint('/api/ai/tutor', {
    message: `Create one fresh ${req.skill} practice prompt for a ${req.level} learner (${req.trackId}) on "${req.topic}". Keep it concise and avoid repeating previous prompts.`,
    language,
    explainInMyLanguage: language !== 'English',
    topic: req.topic,
    level: req.level,
    history: [],
  });

  const promptText = response?.nextPrompt || response?.reply || '';
  if (promptText) {
    const fingerprint = buildQuestionFingerprint(req.skill, req.trackId, promptText);
    markQuestionsAsked(uid, req.skill, [fingerprint]);
  }
  return {
    skill: req.skill,
    level: req.level,
    trackId: req.trackId,
    prompt: promptText,
    tip: response?.vocabularyTip || '',
  };
}
