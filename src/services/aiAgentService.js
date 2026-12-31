import { callAiEndpoint, getActiveAuthToken } from '../lib/apiClient.js';
import { buildApiUrl } from '../lib/apiConfig.js';
import {
  ERROR_CATEGORIES,
  classifyAppError,
  fetchWithTimeout,
  logAppError,
} from '../lib/errorHandler.js';
import { isGuestSessionActive } from '../lib/guestSession.js';

async function getAgentEndpoint(path) {
  if (isGuestSessionActive()) {
    const err = new Error('Gateway diagnostics require a registered account.');
    err.status = 403;
    err.code = 'GUEST_FORBIDDEN';
    throw err;
  }
  const doGet = async (forceRefresh = false) => {
    const token = await getActiveAuthToken(forceRefresh);
    if (!token) {
      const err = new Error('Please sign in first to check AI Agent status.');
      err.status = 401;
      err.code = 'AUTH_REQUIRED';
      throw err;
    }
    return fetchWithTimeout(
      buildApiUrl(path),
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      },
      15_000,
    );
  };

  try {
    let response = await doGet(false);
    if (response.status === 401) {
      response = await doGet(true);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const classified = classifyAppError(
        { message: data?.error, code: data?.code, status: response.status },
        { category: ERROR_CATEGORIES.AI, status: response.status, fallback: 'Could not reach the AI Agent gateway.' },
      );
      const err = new Error(classified.message);
      err.status = response.status;
      err.code = classified.code;
      err.retryable = classified.retryable;
      throw err;
    }
    if (!data) {
      const err = new Error('Received an incomplete status response from the server.');
      err.status = 502;
      err.code = 'GEMINI_INVALID_JSON';
      throw err;
    }
    return data;
  } catch (err) {
    const classified = classifyAppError(err, {
      category: ERROR_CATEGORIES.AI,
      fallback: 'Could not reach the AI Agent gateway right now.',
    });
    logAppError({
      error: err,
      category: classified.category,
      feature: `agent:${path}`,
      status: classified.status,
      level: 'warn',
    });
    const out = new Error(classified.message);
    out.status = classified.status;
    out.code = classified.code;
    out.retryable = classified.retryable;
    throw out;
  }
}

/**
 * Fetches read-only server status for the centralized Google Gemini AI Agent gateway
 * and separate voice/audio services (never exposes API keys).
 */
export async function fetchAgentStatus({ verifyModel = false } = {}) {
  const query = verifyModel ? '?verifyModel=1' : '';
  return getAgentEndpoint(`/api/agent/status${query}`);
}

/**
 * Fetches verified free-tier Gemini models supported by the backend.
 */
export async function fetchGeminiModels() {
  return getAgentEndpoint('/api/agent/models');
}

/**
 * Sends a multi-turn message to the centralized SpeakSphere Google Gemini AI Agent.
 */
export async function sendAgentChat({
  message,
  history = [],
  learnerContext = {},
  taskType = 'tutor',
  customGuidance = '',
  fallbackSkill = 'Speaking',
}) {
  return callAiEndpoint('/api/agent/chat', {
    message,
    history,
    learnerContext,
    taskType,
    customGuidance,
    fallbackSkill,
  });
}

/**
 * Requests a personalized 7-day English study plan from the centralized Google Gemini AI Agent.
 */
export async function requestAgentStudyPlan({
  learnerContext = {},
  weeklyHours = 4,
  focusSkill = 'Balanced',
  examGoal = '',
}) {
  return callAiEndpoint('/api/agent/study-plan', {
    learnerContext,
    weeklyHours,
    focusSkill,
    examGoal,
  });
}

/**
 * Calls a structured JSON task through the centralized Google Gemini AI Agent.
 */
export async function runAgentStructuredTask({
  taskType = 'tutor',
  prompt,
  systemInstruction = '',
  learnerContext = null,
  requiredKeys = [],
}) {
  return callAiEndpoint('/api/agent/task', {
    taskType,
    prompt,
    systemInstruction,
    learnerContext,
    requiredKeys,
  });
}
