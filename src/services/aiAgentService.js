import { callAiEndpoint, getActiveAuthToken } from '../lib/apiClient.js';
import { buildApiUrl } from '../lib/apiConfig.js';
import { isGuestSessionActive } from '../lib/guestSession.js';

async function getAgentEndpoint(path) {
  if (isGuestSessionActive()) {
    const err = new Error('Gateway diagnostics require a registered account.');
    err.status = 403;
    err.code = 'GUEST_FORBIDDEN';
    throw err;
  }
  const token = await getActiveAuthToken();
  if (!token) {
    throw new Error('Please sign in first to check AI Agent status.');
  }
  const response = await fetch(buildApiUrl(path), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data?.error || 'Could not reach the AI Agent gateway.');
    err.status = response.status;
    err.code = data?.code || '';
    throw err;
  }
  return data;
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
