import { GoogleGenAI } from '@google/genai';

export const DEFAULT_LSRW_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_LSRW_TIMEOUT_MS = 30000;

let cachedLsrwClient = null;
let cachedLsrwKey = '';

const lsrwMetrics = {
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
 * Redacts any Gemini/OAuth secrets or API keys before logging or returning messages.
 */
export function sanitizeLsrwError(rawMessage) {
  return String(rawMessage || 'Unknown LSRW Gemini error')
    .replace(/AIza[a-zA-Z0-9_-]{20,}/g, '[REDACTED]')
    .replace(/AQ\.[a-zA-Z0-9_-]{12,}/g, '[REDACTED]')
    .replace(/Bearer\s+[a-zA-Z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/key=[a-zA-Z0-9_-]{12,}/gi, 'key=[REDACTED]')
    .slice(0, 320);
}

/**
 * Strictly isolated configuration for SERVICE 1: LSRW AI ENGINE.
 * - Primary key: LSRW_GEMINI_API_KEY
 * - Never reads VOICE_GEMINI_API_KEY.
 * - Optional backwards-compatible fallback to legacy CUSTOM_GEMINI_API_KEY / GEMINI_API_KEY
 *   ONLY when LSRW_GEMINI_API_KEY is unset.
 */
export function getLsrwGeminiConfig() {
  const dedicatedKey = String(process.env.LSRW_GEMINI_API_KEY || '').trim();
  const legacyCustomKey = String(process.env.CUSTOM_GEMINI_API_KEY || '').trim();
  const legacyPlatformKey = String(process.env.GEMINI_API_KEY || '').trim();

  const apiKey = dedicatedKey || legacyCustomKey || legacyPlatformKey;
  const keySource = dedicatedKey
    ? 'lsrw'
    : legacyCustomKey
      ? 'legacy-custom'
      : legacyPlatformKey
        ? 'legacy-platform'
        : 'none';

  const model = String(
    process.env.LSRW_GEMINI_MODEL || process.env.GEMINI_MODEL || DEFAULT_LSRW_MODEL,
  ).trim() || DEFAULT_LSRW_MODEL;

  const rawTimeout = Number(process.env.LSRW_GEMINI_TIMEOUT_MS || process.env.GEMINI_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 3000 && rawTimeout <= 120000
    ? Math.round(rawTimeout)
    : DEFAULT_LSRW_TIMEOUT_MS;

  return {
    apiKey,
    keySource,
    hasDedicatedKey: Boolean(dedicatedKey),
    hasApiKey: Boolean(apiKey),
    model,
    timeoutMs,
    isConfigured: Boolean(apiKey && model),
  };
}

export function getLsrwMetrics() {
  return { ...lsrwMetrics };
}

export function resetLsrwCaches() {
  cachedLsrwClient = null;
  cachedLsrwKey = '';
}

function getSharedLsrwClient(apiKey) {
  if (!apiKey) return null;
  if (!cachedLsrwClient || cachedLsrwKey !== apiKey) {
    cachedLsrwClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    cachedLsrwKey = apiKey;
  }
  return cachedLsrwClient;
}

/**
 * Returns the isolated GoogleGenAI client for LSRW audio tasks (TTS / STT).
 * Strictly never uses VOICE_GEMINI_API_KEY.
 */
export function getLsrwAudioClient() {
  const cfg = getLsrwGeminiConfig();
  return cfg.apiKey ? getSharedLsrwClient(cfg.apiKey) : null;
}

export function stripJsonFence(rawText) {
  return String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

function extractRawErrorInfo(err) {
  const parts = [];
  if (err?.message) parts.push(String(err.message));
  if (err?.error?.message) parts.push(String(err.error.message));
  if (err?.body) {
    try {
      parts.push(typeof err.body === 'string' ? err.body : JSON.stringify(err.body));
    } catch {
      // ignore
    }
  }
  const status = Number(err?.status ?? err?.statusCode ?? err?.code ?? 0) || 0;
  return {
    status,
    rawMessage: sanitizeLsrwError(parts.filter(Boolean).join(' | ') || String(err || 'LSRW Gemini error')),
  };
}

/**
 * Classifies LSRW Gemini errors into clean, actionable categories without leaking secrets.
 */
export function classifyLsrwError(err, model = '') {
  const { status, rawMessage } = extractRawErrorInfo(err);
  const lower = rawMessage.toLowerCase();

  if (err?.code === 'LSRW_TIMEOUT' || err?.code === 'GEMINI_TIMEOUT' || status === 504 || lower.includes('timed out')) {
    const out = new Error(`LSRW AI generation timed out after waiting for Gemini (${model || 'model'}). Please tap Retry.`);
    out.status = 504;
    out.code = 'LSRW_TIMEOUT';
    out.retryable = false;
    return out;
  }

  if (
    status === 401
    || status === 403
    || lower.includes('api_key_invalid')
    || lower.includes('api key not valid')
    || lower.includes('invalid api key')
    || lower.includes('permission_denied')
    || lower.includes('unauthenticated')
  ) {
    const out = new Error('LSRW Gemini API key is invalid or unauthorized. Verify LSRW_GEMINI_API_KEY in server secrets.');
    out.status = 401;
    out.code = 'LSRW_AUTH_FAILED';
    out.retryable = false;
    return out;
  }

  if (
    status === 429
    || lower.includes('resource_exhausted')
    || lower.includes('quota')
    || lower.includes('rate limit')
  ) {
    const out = new Error('LSRW Gemini quota or rate limit was reached. Wait a minute before generating more activities.');
    out.status = 429;
    out.code = 'LSRW_QUOTA_EXCEEDED';
    out.retryable = false;
    return out;
  }

  if (
    status === 404
    || lower.includes('not_found')
    || lower.includes('no longer available')
    || (lower.includes('model') && lower.includes('not found'))
  ) {
    const out = new Error(`LSRW Gemini model "${model || DEFAULT_LSRW_MODEL}" is unavailable. Set LSRW_GEMINI_MODEL="gemini-3.5-flash-lite".`);
    out.status = 404;
    out.code = 'LSRW_MODEL_UNAVAILABLE';
    out.retryable = false;
    return out;
  }

  if (err?.code === 'LSRW_INVALID_JSON' || err?.code === 'LSRW_EMPTY_RESPONSE' || err?.code === 'GEMINI_INVALID_JSON' || err?.code === 'GEMINI_EMPTY_RESPONSE') {
    const out = new Error(sanitizeLsrwError(rawMessage));
    out.status = 502;
    out.code = err.code.startsWith('GEMINI_') ? err.code.replace('GEMINI_', 'LSRW_') : err.code;
    out.retryable = false;
    return out;
  }

  if (
    lower.includes('fetch failed')
    || lower.includes('econnrefused')
    || lower.includes('enotfound')
    || lower.includes('eai_again')
  ) {
    const out = new Error('Could not connect to the LSRW Gemini service. Please check your network and retry.');
    out.status = 502;
    out.code = 'LSRW_NETWORK_ERROR';
    out.retryable = false;
    return out;
  }

  const out = new Error(rawMessage);
  out.status = status >= 400 && status <= 599 ? status : 500;
  out.code = status >= 500 ? 'LSRW_UPSTREAM_ERROR' : 'LSRW_REQUEST_ERROR';
  out.retryable = [502, 503].includes(status);
  return out;
}

function runWithTimeout(promise, timeoutMs) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`LSRW Gemini request timed out after ${timeoutMs}ms.`);
      err.status = 504;
      err.code = 'LSRW_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function logLsrwEvent({ model, keySource, durationMs, status, errorCode = '', label = 'request' }) {
  console.info(
    `[LSRW_GEMINI] label=${label} model=${model} keySource=${keySource} durationMs=${durationMs} status=${status}${errorCode ? ` error=${errorCode}` : ''}`,
  );
}

/**
 * Executes a fast structured-JSON or text Gemini Interactions API call using the isolated LSRW service.
 * Defaults to thinkingLevel='minimal' for sub-2s generation on gemini-3.5-flash-lite.
 */
export async function callLsrwGemini({
  systemInstruction = '',
  input = '',
  responseSchema = null,
  jsonMode = true,
  thinkingLevel = 'minimal',
  timeoutMs,
  label = 'lsrw',
  clientOverride = null,
}) {
  const cfg = getLsrwGeminiConfig();
  const effectiveTimeout = Number.isFinite(Number(timeoutMs)) && Number(timeoutMs) >= 100
    ? Math.round(Number(timeoutMs))
    : cfg.timeoutMs;

  if (!cfg.apiKey && !clientOverride) {
    const err = new Error('LSRW Gemini API key is not configured. Set LSRW_GEMINI_API_KEY in server secrets.');
    err.status = 503;
    err.code = 'LSRW_KEY_MISSING';
    throw err;
  }

  const client = clientOverride || getSharedLsrwClient(cfg.apiKey);
  const payload = {
    model: cfg.model,
    input: String(input || '').trim(),
    store: false,
  };
  if (systemInstruction) {
    payload.system_instruction = String(systemInstruction).trim();
  }
  if (thinkingLevel && ['minimal', 'low', 'medium', 'high'].includes(thinkingLevel)) {
    payload.generation_config = { thinking_level: thinkingLevel };
  }
  if (jsonMode || responseSchema) {
    payload.response_format = responseSchema
      ? { type: 'text', mime_type: 'application/json', schema: responseSchema }
      : { type: 'text', mime_type: 'application/json' };
  }

  const startedAt = Date.now();
  lsrwMetrics.totalRequests += 1;

  try {
    const interaction = await runWithTimeout(client.interactions.create(payload), effectiveTimeout);
    const durationMs = Date.now() - startedAt;
    lsrwMetrics.lastLatencyMs = durationMs;
    lsrwMetrics.lastModel = cfg.model;

    const rawText = typeof interaction?.output_text === 'string' ? interaction.output_text : '';
    const cleaned = jsonMode || responseSchema ? stripJsonFence(rawText) : rawText.trim();

    if (!cleaned) {
      const emptyErr = new Error('LSRW Gemini returned an empty activity response.');
      emptyErr.status = 502;
      emptyErr.code = 'LSRW_EMPTY_RESPONSE';
      throw emptyErr;
    }

    let parsed = null;
    if (jsonMode || responseSchema) {
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        const jsonErr = new Error('LSRW Gemini returned malformed JSON.');
        jsonErr.status = 502;
        jsonErr.code = 'LSRW_INVALID_JSON';
        throw jsonErr;
      }
    }

    lsrwMetrics.successfulRequests += 1;
    lsrwMetrics.lastErrorCode = '';
    logLsrwEvent({ model: cfg.model, keySource: cfg.keySource, durationMs, status: 'ok', label });

    return {
      text: cleaned,
      data: parsed,
      model: cfg.model,
      keySource: cfg.keySource,
      latencyMs: durationMs,
      usage: interaction?.usage || null,
    };
  } catch (rawErr) {
    const durationMs = Date.now() - startedAt;
    const classified = classifyLsrwError(rawErr, cfg.model);
    lsrwMetrics.lastLatencyMs = durationMs;
    lsrwMetrics.lastModel = cfg.model;
    lsrwMetrics.lastErrorCode = classified.code;
    lsrwMetrics.failedRequests += 1;
    if (classified.code === 'LSRW_QUOTA_EXCEEDED') lsrwMetrics.rateLimitedRequests += 1;
    if (classified.code === 'LSRW_TIMEOUT') lsrwMetrics.timeoutRequests += 1;

    logLsrwEvent({
      model: cfg.model,
      keySource: cfg.keySource,
      durationMs,
      status: 'error',
      errorCode: classified.code,
      label,
    });

    throw classified;
  }
}
