import { callAiEndpoint } from '../lib/apiClient.js';
import { clampScore, levelToCefrEstimate, scoreToLevel } from '../lib/lsrwEngine.js';

/**
 * Evaluates a dynamically generated question answer flexibly (accepts valid alternative phrasing)
 * and returns a tailored follow-up question.
 */
export function evaluateDynamicQuestionAnswer({
  question,
  userAnswer,
  language = 'English',
  explainInMyLanguage = false,
  skillLevel = 'Intermediate',
  stageLabel = 'Learner',
}) {
  return callAiEndpoint('/api/ai/questions/evaluate', {
    question,
    userAnswer,
    language,
    explainInMyLanguage,
    skillLevel,
    stageLabel,
  });
}

/**
 * Evaluates a writing submission via protected server-side Gemini endpoint.
 */
export function evaluateWritingSubmission(payload) {
  return callAiEndpoint('/api/ai/writing', payload);
}

/**
 * Evaluates pronunciation accuracy and fluency via protected server-side Gemini endpoint.
 */
export function evaluatePronunciationAttempt(payload) {
  return callAiEndpoint('/api/ai/pronunciation', payload);
}

/**
 * Evaluates a completed real-life simulator dialogue.
 */
export function evaluateConversationSession(payload) {
  return callAiEndpoint('/api/ai/simulator-eval', payload);
}

/**
 * Normalizes any raw LSRW score (0–100) into proficiency tier and educational CEFR estimate.
 */
export function summarizeSkillEvaluation(rawScore) {
  const score = clampScore(rawScore);
  const level = scoreToLevel(score);
  return {
    score,
    level,
    cefrEstimate: levelToCefrEstimate(level),
  };
}
