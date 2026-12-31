import {
  getGeminiConfig,
  getGeminiUsageStats,
  checkConfiguredGeminiModel,
  listVerifiedGeminiModels,
  createGeminiInteraction,
} from './geminiGatewayService.js';
import { buildAuthorizedLearnerContext } from './aiAgentContextService.js';
import { buildBoundedConversationMemory, summarizePriorCorrections } from './aiAgentMemoryService.js';
import {
  buildAgentChatSystemPrompt,
  buildAgentTaskMessages,
  buildStudyPlanMessages,
} from './aiAgentPromptService.js';
import {
  extractAndValidateJson,
  normalizeAgentChatResponse,
  normalizeStudyPlanResponse,
} from './aiAgentEvaluationService.js';

/**
 * Returns non-sensitive status of the centralized Google Gemini AI Agent gateway and audio services.
 */
export async function getAgentStatus({ verifyModel = false } = {}) {
  const config = getGeminiConfig();
  const usage = getGeminiUsageStats();
  let modelCheck = {
    configured: config.isConfigured,
    available: false,
    model: config.model,
    reason: config.isConfigured
      ? 'Ready (run live verification to confirm quota and connectivity).'
      : 'GEMINI_API_KEY is not configured in server secrets.',
  };

  if (verifyModel && config.hasApiKey) {
    modelCheck = await checkConfiguredGeminiModel();
  }

  return {
    gemini: {
      configured: config.isConfigured,
      hasApiKey: config.hasApiKey,
      model: config.model,
      timeoutMs: config.timeoutMs,
      modelVerification: modelCheck,
    },
    activePrimaryProvider: config.isConfigured ? 'gemini' : 'unconfigured',
    separateAudioServices: {
      speechToText: 'gemini-3.5-transcribe',
      textToSpeech: 'gemini-3.8-flash-lite-tts',
      voiceCapture: 'browser-media-recorder',
      avatarRendering: 'animated-svg-react',
    },
    usage,
  };
}

/**
 * Lists verified free-tier Gemini models supported by SpeakSphere AI.
 */
export function listSupportedModels() {
  return listVerifiedGeminiModels();
}

/**
 * Executes a centralized multi-turn English Agent chat directly via Google Gemini API.
 */
export async function runAgentChat({
  authUser,
  userMessage,
  history = [],
  learnerContext = {},
  taskType = 'tutor',
  customGuidance = '',
  fallbackSkill = 'Speaking',
}) {
  const safeUserMessage = String(userMessage || '').trim().slice(0, 1800);
  if (!safeUserMessage) {
    const err = new Error('Please enter a message for the AI Agent.');
    err.status = 400;
    err.code = 'EMPTY_MESSAGE';
    throw err;
  }

  const authorizedContext = buildAuthorizedLearnerContext(learnerContext, authUser);
  const priorCorrections = summarizePriorCorrections(history);
  const systemPrompt = buildAgentChatSystemPrompt({
    learnerContext: authorizedContext,
    priorCorrections,
    taskType,
    customGuidance,
  });
  const memoryMessages = buildBoundedConversationMemory(history, safeUserMessage);

  const completion = await createGeminiInteraction({
    systemInstruction: systemPrompt,
    messages: memoryMessages,
    jsonMode: true,
    thinkingLevel: 'minimal',
  });

  const parsed = extractAndValidateJson(completion.text, ['message']);
  const normalized = normalizeAgentChatResponse(parsed, fallbackSkill);

  return {
    ...normalized,
    provider: 'gemini',
    model: completion.model,
    usage: completion.usage,
    latencyMs: completion.latencyMs,
    memoryTurnsUsed: memoryMessages.length,
  };
}

/**
 * Generates a personalized 7-day Study Plan directly via Google Gemini API.
 */
export async function generateAgentStudyPlan({
  authUser,
  learnerContext = {},
  weeklyHours = 4,
  focusSkill = 'Balanced',
  examGoal = '',
}) {
  const authorizedContext = buildAuthorizedLearnerContext(learnerContext, authUser);
  const messages = buildStudyPlanMessages({
    learnerContext: authorizedContext,
    weeklyHours,
    focusSkill,
    examGoal,
  });

  const completion = await createGeminiInteraction({
    messages,
    jsonMode: true,
    thinkingLevel: 'minimal',
  });

  const parsed = extractAndValidateJson(completion.text, ['days']);
  const normalized = normalizeStudyPlanResponse(parsed, focusSkill, Number(weeklyHours) || 4);

  return {
    plan: normalized,
    provider: 'gemini',
    model: completion.model,
    usage: completion.usage,
    latencyMs: completion.latencyMs,
  };
}

/**
 * Runs a single structured JSON task directly through the Google Gemini API.
 */
export async function runAgentTask({
  authUser = null,
  taskType = 'tutor',
  systemInstruction = '',
  userPrompt = '',
  learnerContext = null,
  requiredKeys = [],
}) {
  const safeContext = learnerContext ? buildAuthorizedLearnerContext(learnerContext, authUser || {}) : null;
  const messages = buildAgentTaskMessages({
    taskType,
    systemInstruction,
    userPrompt,
    learnerContext: safeContext,
  });

  const completion = await createGeminiInteraction({
    messages,
    jsonMode: true,
    thinkingLevel: 'minimal',
  });

  const data = extractAndValidateJson(completion.text, requiredKeys);
  return {
    data,
    provider: 'gemini',
    model: completion.model,
    usage: completion.usage,
    latencyMs: completion.latencyMs,
  };
}
