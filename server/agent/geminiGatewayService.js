import { GoogleGenAI } from '@google/genai';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_GEMINI_TIMEOUT_MS = 60000;
const MODEL_CHECK_CACHE_TTL_MS = 10 * 60 * 1000;

export const VERIFIED_FREE_TIER_MODELS = [
  {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    tier: 'Free Tier (Recommended default)',
    notes: 'Google recommended replacement for gemini-2.5-flash with fast structured JSON output.',
  },
  {
    id: 'gemini-helium',
    name: 'Gemini Helium',
    tier: 'Free Tier',
    notes: 'Capable general text model; lower daily free-tier request quota.',
  },
];

let cachedClient = null;
let cachedClientKey = '';
let cachedModelCheck = { checkedAt: 0, model: '', result: null };

// Safe in-memory operational counters (never stores API keys, prompts, or PII)
const usageMetrics = {
  totalRequests: 0,
  successfulRequests: 0,
  failedRequests: 0,
  rateLimitedRequests: 0,
  timeoutRequests: 0,
  lastLatencyMs: 0,
  lastModel: '',
  lastErrorCode: '',
};

/**
 * Strips any API key patterns or bearer tokens from messages before logging or returning to clients.
 */
export function sanitizeErrorMessage(rawMessage) {
  return String(rawMessage || 'Unknown Gemini API error')
    .replace(/AIza[a-zA-Z0-9_-]{20,}/g, '[REDACTED]')
    .replace(/AQ\.[a-zA-Z0-9_-]{12,}/g, '[REDACTED]')
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/key=[a-zA-Z0-9_-]{12,}/gi, 'key=[REDACTED]')
    .slice(0, 300);
}

/**
 * Reads official Gemini API configuration exclusively from server environment variables.
 */
export function getGeminiConfig() {
  const lsrwKey = String(process.env.LSRW_GEMINI_API_KEY || '').trim();
  const customKey = String(process.env.CUSTOM_GEMINI_API_KEY || '').trim();
  const platformKey = String(process.env.GEMINI_API_KEY || '').trim();
  const apiKey = lsrwKey || customKey || platformKey;
  const keySource = lsrwKey ? 'lsrw' : (customKey ? 'custom' : (platformKey ? 'platform' : 'none'));
  const model = String(process.env.LSRW_GEMINI_MODEL || process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const timeoutRaw = Number(process.env.GEMINI_TIMEOUT_MS || process.env.LSRW_GEMINI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 3000 && timeoutRaw <= 180000
    ? Math.round(timeoutRaw)
    : DEFAULT_GEMINI_TIMEOUT_MS;

  return {
    apiKey,
    keySource,
    model,
    hasApiKey: Boolean(apiKey),
    hasModel: Boolean(model),
    isConfigured: Boolean(apiKey && model),
    timeoutMs,
    appUrl: String(process.env.APP_URL || 'http://localhost:3000').trim().slice(0, 200),
  };
}

/**
 * Returns non-sensitive Gemini usage statistics for health/status diagnostics.
 */
export function getGeminiUsageStats() {
  return { ...usageMetrics };
}

/**
 * Resets cached Gemini client and model verification cache (used in tests or after config changes).
 */
export function resetGeminiGatewayCaches() {
  cachedClient = null;
  cachedClientKey = '';
  cachedModelCheck = { checkedAt: 0, model: '', result: null };
}

function getSharedClient(apiKey) {
  if (!apiKey) return null;
  if (!cachedClient || cachedClientKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: 65000,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    cachedClientKey = apiKey;
  }
  return cachedClient;
}

/**
 * Maps raw Gemini SDK / network / quota errors into normalized, secret-free errors
 * with accurate HTTP statuses and explicit codes.
 */
export function classifyGeminiError(err, model = '') {
  const bodySnippet = typeof err?.body === 'string'
    ? err.body.slice(0, 1000)
    : err?.error
      ? JSON.stringify(err.error).slice(0, 1000)
      : '';
  const rawMessage = String(err?.message || err || 'Gemini API request failed.');
  const combined = `${rawMessage}\n${bodySnippet}`;
  const lower = combined.toLowerCase();
  const status = Number(err?.status || err?.statusCode || 0);

  if (
    err?.code === 'GEMINI_TIMEOUT'
    || err?.name === 'AbortError'
    || err?.name === 'TimeoutError'
    || lower.includes('timed out')
    || lower.includes('etimedout')
  ) {
    const out = new Error('Gemini API request timed out. Please try again.');
    out.status = 504;
    out.code = 'GEMINI_TIMEOUT';
    out.retryable = false;
    return out;
  }

  if (
    status === 429
    || lower.includes('resource_exhausted')
    || lower.includes('quota')
    || lower.includes('rate limit')
    || lower.includes('too many requests')
  ) {
    const out = new Error('Gemini API free-tier quota or rate limit reached. Please wait before trying again.');
    out.status = 429;
    out.code = 'GEMINI_QUOTA_EXCEEDED';
    out.retryable = false; // Never retry exhausted free-tier quotas
    return out;
  }

  if (
    status === 401
    || status === 403
    || lower.includes('api_key_invalid')
    || lower.includes('api key not valid')
    || lower.includes('permission_denied')
    || lower.includes('unauthenticated')
    || lower.includes('invalid api key')
  ) {
    const out = new Error('Gemini API key could not be verified. Check LSRW_GEMINI_API_KEY in server secrets.');
    out.status = 502;
    out.code = 'GEMINI_AUTH_FAILED';
    out.retryable = false;
    return out;
  }

  if (
    status === 404
    || lower.includes('not_found')
    || lower.includes('no longer available')
    || (lower.includes('model') && lower.includes('not found'))
  ) {
    const target = model ? `"${model}"` : 'configured model';
    const out = new Error(`Gemini model ${target} is unavailable. Try setting GEMINI_MODEL to "gemini-3.5-flash-lite".`);
    out.status = 404;
    out.code = 'GEMINI_MODEL_UNAVAILABLE';
    out.retryable = false;
    return out;
  }

  if (
    err?.code === 'GEMINI_EMPTY_RESPONSE'
    || err?.code === 'GEMINI_INVALID_JSON'
    || err?.code === 'GEMINI_SCHEMA_MISMATCH'
  ) {
    const out = new Error(sanitizeErrorMessage(rawMessage));
    out.status = 502;
    out.code = err.code;
    out.retryable = false;
    return out;
  }

  if (
    lower.includes('fetch failed')
    || lower.includes('econnrefused')
    || lower.includes('enotfound')
    || lower.includes('eai_again')
    || lower.includes('network')
  ) {
    const out = new Error('Could not connect to the Gemini API. Please check network connectivity and retry.');
    out.status = 502;
    out.code = 'GEMINI_NETWORK_ERROR';
    out.retryable = false;
    return out;
  }

  const out = new Error(sanitizeErrorMessage(rawMessage));
  out.status = status >= 400 && status <= 599 ? status : 500;
  out.code = status >= 500 ? 'GEMINI_UPSTREAM_ERROR' : 'GEMINI_REQUEST_ERROR';
  out.retryable = [502, 503, 504].includes(status);
  return out;
}

/**
 * Normalizes markdown-fenced JSON text if a model ever wraps its JSON output.
 */
export function stripMarkdownCodeFence(rawText) {
  return String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

/**
 * Converts chat-style message arrays into a clean transcript string for ai.interactions.create().
 */
export function messagesToInteractionInput(messages = []) {
  const systemParts = [];
  const turns = [];

  for (const msg of Array.isArray(messages) ? messages : []) {
    if (!msg || typeof msg !== 'object') continue;
    const content = String(msg.content || '').trim();
    if (!content) continue;
    if (msg.role === 'system') {
      systemParts.push(content);
    } else if (msg.role === 'assistant') {
      turns.push(`Coach: ${content}`);
    } else {
      turns.push(`Learner: ${content}`);
    }
  }

  return {
    systemInstruction: systemParts.join('\n\n'),
    input: turns.length === 1 && turns[0].startsWith('Learner: ')
      ? turns[0].slice('Learner: '.length)
      : turns.join('\n'),
  };
}

function runWithTimeout(promiseOrFactory, timeoutMs) {
  let timer = null;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      try {
        controller?.abort();
      } catch {
        // Ignore abort errors
      }
      const err = new Error(`Gemini API request timed out after ${timeoutMs}ms.`);
      err.status = 504;
      err.code = 'GEMINI_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });

  const targetPromise = typeof promiseOrFactory === 'function'
    ? promiseOrFactory(controller?.signal || null)
    : promiseOrFactory;

  return Promise.race([targetPromise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

export function resolveThinkingLevelForModel(model, requestedLevel = 'minimal') {
  const normalized = String(requestedLevel || 'minimal').toLowerCase();
  const allowed = ['minimal', 'low', 'medium', 'high', 'xhigh'];
  if (!allowed.includes(normalized)) return 'minimal';
  const m = String(model || '').toLowerCase();
  if (m.startsWith('gemini-4-') && normalized === 'minimal') {
    return 'low';
  }
  if (!m.startsWith('gemini-4-') && !m.startsWith('gemini-helium') && normalized === 'xhigh') {
    return 'high';
  }
  return normalized;
}

/**
 * Calls the official Google Gemini Interactions API directly via @google/genai.
 * - Never retries when quota is exhausted (HTTP 429 / RESOURCE_EXHAUSTED).
 * - Never falls back to mock AI responses.
 * - Never logs or leaks GEMINI_API_KEY.
 */
export async function createGeminiInteraction({
  systemInstruction = '',
  input = '',
  messages = null,
  jsonMode = false,
  responseFormat = null,
  responseSchema = null,
  thinkingLevel = 'minimal',
  timeoutMs,
  apiKeyOverride,
  modelOverride,
  clientOverride,
}) {
  const config = getGeminiConfig();
  const effectiveKey = apiKeyOverride !== undefined ? String(apiKeyOverride || '').trim() : config.apiKey;
  const effectiveModel = modelOverride !== undefined ? String(modelOverride || '').trim() : config.model;
  const effectiveTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) >= 100
    ? Math.round(Number(timeoutMs))
    : config.timeoutMs;

  if (!effectiveKey && !clientOverride) {
    const err = new Error('Gemini API key is not configured. Set GEMINI_API_KEY in server secrets.');
    err.status = 503;
    err.code = 'GEMINI_KEY_MISSING';
    throw err;
  }
  if (!effectiveModel) {
    const err = new Error('Gemini model is not configured. Set GEMINI_MODEL (recommended: gemini-3.5-flash-lite).');
    err.status = 503;
    err.code = 'GEMINI_MODEL_MISSING';
    throw err;
  }

  let finalSystem = String(systemInstruction || '').trim();
  let finalInput = input;

  if (Array.isArray(messages) && messages.length > 0) {
    const converted = messagesToInteractionInput(messages);
    finalSystem = [finalSystem, converted.systemInstruction].filter(Boolean).join('\n\n');
    finalInput = converted.input;
  }

  if (typeof finalInput === 'string' && !finalInput.trim()) {
    const err = new Error('Gemini request requires non-empty input.');
    err.status = 400;
    err.code = 'INVALID_INPUT';
    throw err;
  }

  const client = clientOverride || getSharedClient(effectiveKey);
  const payload = {
    model: effectiveModel,
    input: finalInput,
    store: false,
  };

  if (finalSystem) {
    payload.system_instruction = finalSystem;
  }

  // Only pass supported thinking_level values; never send deprecated temperature/top_p/top_k.
  if (thinkingLevel) {
    payload.generation_config = {
      thinking_level: resolveThinkingLevelForModel(effectiveModel, thinkingLevel),
    };
  }

  if (responseFormat) {
    payload.response_format = responseFormat;
  } else if (jsonMode) {
    payload.response_format = responseSchema
      ? { type: 'text', mime_type: 'application/json', schema: responseSchema }
      : { type: 'text', mime_type: 'application/json' };
  }

  const maxTransientRetries = 1;
  let lastClassified = null;

  for (let attempt = 0; attempt <= maxTransientRetries; attempt += 1) {
    const startedAt = Date.now();
    usageMetrics.totalRequests += 1;

    try {
      const interaction = await runWithTimeout((signal) => {
        if (clientOverride) {
          return client.interactions.create(payload);
        }
        const requestOptions = {
          timeout_ms: effectiveTimeout,
          ...(signal ? { fetch_options: { signal } } : {}),
        };
        return client.interactions.create(payload, requestOptions);
      }, effectiveTimeout);
      const elapsed = Date.now() - startedAt;
      usageMetrics.lastLatencyMs = elapsed;
      usageMetrics.lastModel = effectiveModel;

      const rawText = typeof interaction?.output_text === 'string' ? interaction.output_text : '';
      const text = (jsonMode || responseFormat?.mime_type === 'application/json')
        ? stripMarkdownCodeFence(rawText)
        : rawText.trim();

      if (!text) {
        const emptyErr = new Error('Gemini returned an empty response body.');
        emptyErr.status = 502;
        emptyErr.code = 'GEMINI_EMPTY_RESPONSE';
        throw emptyErr;
      }

      usageMetrics.successfulRequests += 1;
      usageMetrics.lastErrorCode = '';

      return {
        text,
        model: effectiveModel,
        provider: 'gemini',
        usage: interaction?.usage || null,
        latencyMs: elapsed,
      };
    } catch (rawErr) {
      const classified = classifyGeminiError(rawErr, effectiveModel);
      usageMetrics.lastLatencyMs = Date.now() - startedAt;
      usageMetrics.lastModel = effectiveModel;
      usageMetrics.lastErrorCode = classified.code;

      if (classified.code === 'GEMINI_QUOTA_EXCEEDED') {
        usageMetrics.rateLimitedRequests += 1;
      } else if (classified.code === 'GEMINI_TIMEOUT') {
        usageMetrics.timeoutRequests += 1;
      }

      // Strictly do NOT retry quota exhaustion, auth errors, model errors, timeouts, or bad input.
      if (classified.retryable && attempt < maxTransientRetries) {
        lastClassified = classified;
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }

      usageMetrics.failedRequests += 1;
      throw classified;
    }
  }

  throw lastClassified || new Error('Gemini API request failed.');
}

/**
 * Verifies live connectivity for the configured Gemini model (cached 10 minutes to preserve free-tier quota).
 */
export async function checkConfiguredGeminiModel({ forceRefresh = false } = {}) {
  const config = getGeminiConfig();
  if (!config.hasApiKey) {
    return {
      configured: false,
      available: false,
      model: config.model,
      reason: 'GEMINI_API_KEY is not configured in server secrets.',
    };
  }

  const now = Date.now();
  if (
    !forceRefresh
    && cachedModelCheck.result
    && cachedModelCheck.model === config.model
    && now - cachedModelCheck.checkedAt < MODEL_CHECK_CACHE_TTL_MS
  ) {
    return { ...cachedModelCheck.result, cached: true };
  }

  try {
    await createGeminiInteraction({
      input: 'Reply with {"ok":true}',
      jsonMode: true,
      responseSchema: {
        type: 'object',
        properties: { ok: { type: 'boolean' } },
        required: ['ok'],
      },
      thinkingLevel: 'minimal',
      timeoutMs: Math.min(config.timeoutMs, 30000),
    });
    const result = {
      configured: true,
      available: true,
      model: config.model,
      reason: `Verified live via Google Gemini API (${config.model}).`,
    };
    cachedModelCheck = { checkedAt: now, model: config.model, result };
    return result;
  } catch (err) {
    const result = {
      configured: true,
      available: false,
      model: config.model,
      reason: sanitizeErrorMessage(err?.message || 'Gemini model verification failed.'),
      errorCode: err?.code || 'GEMINI_VERIFY_FAILED',
    };
    cachedModelCheck = { checkedAt: now, model: config.model, result };
    return result;
  }
}

/**
 * Lists verified free-tier Gemini models supported by this application.
 */
export function listVerifiedGeminiModels() {
  const config = getGeminiConfig();
  return {
    ok: true,
    cached: true,
    configuredModel: config.model,
    count: VERIFIED_FREE_TIER_MODELS.length,
    sampleModels: VERIFIED_FREE_TIER_MODELS,
    error: '',
  };
}
