/**
 * Centralized error-handling, sanitization, logging, and safe-retry utilities
 * for SpeakSphere AI. Pure JS (safe to import in both browser and Node tests).
 */

export const ERROR_CATEGORIES = Object.freeze({
  AUTH: 'auth',
  DATABASE: 'database',
  AI: 'ai',
  VOICE: 'voice',
  NETWORK: 'network',
  FRONTEND: 'frontend',
  VALIDATION: 'validation',
});

export const ERROR_SEVERITIES = Object.freeze({
  ERROR: 'error',
  WARNING: 'warning',
  INFO: 'info',
  SUCCESS: 'success',
});

const MAX_DEV_LOGS = 80;
const devErrorLog = [];

const SENSITIVE_FIELD_RE = /(password|passwd|secret|token|idtoken|apikey|api_key|authorization|credential|cookie)/i;

/**
 * Strips API keys, bearer tokens, JWTs, query keys, and passwords from strings
 * before logging or diagnostics.
 */
export function sanitizeLogText(value, maxLen = 320) {
  return String(value ?? '')
    .replace(/AIza[a-zA-Z0-9_-]{16,}/g, '[REDACTED_KEY]')
    .replace(/AQ\.[a-zA-Z0-9_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/sk-[a-zA-Z0-9_-]{12,}/g, '[REDACTED_KEY]')
    .replace(/Bearer\s+[a-zA-Z0-9._~+/=-]+/gi, 'Bearer [REDACTED]')
    .replace(/eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{6,}/g, '[REDACTED_JWT]')
    .replace(/(?:api[_-]?key|id[_-]?token|access[_-]?token|token|key|password)=([^&\s]+)/gi, (match, _val) => {
      const prefix = match.split('=')[0];
      return `${prefix}=[REDACTED]`;
    })
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Recursively strips sensitive keys and truncates values from developer log context objects.
 */
export function sanitizeLogContext(context, depth = 0) {
  if (!context || typeof context !== 'object' || depth > 2) {
    return typeof context === 'string' ? sanitizeLogText(context, 160) : undefined;
  }
  const clean = {};
  const entries = Object.entries(context).slice(0, 16);
  for (const [key, val] of entries) {
    if (SENSITIVE_FIELD_RE.test(key)) {
      clean[key] = '[REDACTED]';
      continue;
    }
    if (val === null || val === undefined) continue;
    if (typeof val === 'number' || typeof val === 'boolean') {
      clean[key] = val;
    } else if (typeof val === 'string') {
      clean[key] = sanitizeLogText(val, 160);
    } else if (Array.isArray(val)) {
      clean[key] = val.slice(0, 8).map((item) => (
        typeof item === 'string' ? sanitizeLogText(item, 80) : item
      ));
    } else if (typeof val === 'object') {
      const nested = sanitizeLogContext(val, depth + 1);
      if (nested && Object.keys(nested).length > 0) {
        clean[key] = nested;
      }
    }
  }
  return clean;
}

/**
 * Detects whether a message string contains raw JSON, stack traces, or low-level
 * runtime text that should never be shown verbatim to end users.
 */
export function looksTechnicalMessage(rawMessage) {
  const text = String(rawMessage || '').trim();
  if (!text) return true;
  if (text.startsWith('{') && text.includes('"operationType"')) return true;
  if (text.startsWith('{') && text.endsWith('}')) return true;
  if (/\bat\s+[A-Za-z0-9_$.<>]+\s*\(/.test(text)) return true;
  if (/(TypeError|ReferenceError|SyntaxError|RangeError|FirebaseError|AbortError|TimeoutError):/i.test(text)) return true;
  if (/^(failed to fetch|load failed|networkerror|fetch failed|the operation was aborted)/i.test(text)) return true;
  if (/(MISSING_OR_INSUFFICIENT_PERMISSIONS|PERMISSION_DENIED|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|SQLITE_|Cannot read propert)/i.test(text)) return true;
  if (/auth\/[a-z0-9-]+/i.test(text)) return true;
  if (/AIza[a-zA-Z0-9_-]{16,}|Bearer\s+[A-Za-z0-9._-]+/i.test(text)) return true;
  return false;
}

/**
 * Parses a JSON-encoded FirestoreErrorInfo payload if present.
 */
export function parseStructuredFirestoreError(err) {
  const raw = typeof err === 'string' ? err : err?.message;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{') || !trimmed.includes('"operationType"')) return null;
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object' && typeof parsed.error === 'string') {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Maps a Firebase Auth error code to a user-friendly title, message, and severity.
 */
export function classifyAuthError(err, fallback = 'Unable to complete sign-in right now. Please try again.') {
  const code = String(err?.code || '').trim();
  switch (code) {
    case 'auth/popup-closed-by-user':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.INFO,
        code,
        title: 'Sign-in cancelled',
        message: 'Google sign-in was cancelled before finishing. Click Continue with Google whenever you are ready.',
        retryable: true,
        shouldLog: false,
      };
    case 'auth/cancelled-popup-request':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.INFO,
        code,
        title: 'Sign-in paused',
        message: 'Another sign-in window was opened. Please complete sign-in in the active window.',
        retryable: true,
        shouldLog: false,
      };
    case 'auth/popup-blocked':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Pop-up blocked',
        message: 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.',
        retryable: true,
        shouldLog: true,
      };
    case 'auth/email-already-in-use':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Account already exists',
        message: 'This email is already registered. Please switch to Sign In or continue with Google instead.',
        retryable: false,
        shouldLog: false,
      };
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.ERROR,
        code,
        title: 'Sign-in failed',
        message: 'Incorrect email or password. If you signed up with Google, use Continue with Google instead.',
        retryable: false,
        shouldLog: false,
      };
    case 'auth/account-exists-with-different-credential':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Different sign-in method',
        message: 'An account already exists with this email using a different sign-in method. Please use Google or your original option.',
        retryable: false,
        shouldLog: false,
      };
    case 'auth/user-disabled':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.ERROR,
        code,
        title: 'Account disabled',
        message: 'This account has been disabled. Please contact support for assistance.',
        retryable: false,
        shouldLog: true,
      };
    case 'auth/weak-password':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Password too weak',
        message: 'Please choose a stronger password with at least 6 characters.',
        retryable: false,
        shouldLog: false,
      };
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Invalid email',
        message: 'Please enter a valid email address.',
        retryable: false,
        shouldLog: false,
      };
    case 'auth/too-many-requests':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Too many attempts',
        message: 'Too many requests. Please wait a minute and try again.',
        retryable: false,
        shouldLog: true,
      };
    case 'auth/user-token-expired':
    case 'auth/id-token-expired':
    case 'auth/requires-recent-login':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Session expired',
        message: 'Your session has expired. Please sign in again.',
        retryable: false,
        shouldLog: true,
      };
    case 'auth/network-request-failed':
      return {
        category: ERROR_CATEGORIES.NETWORK,
        severity: ERROR_SEVERITIES.ERROR,
        code,
        title: 'Connection unavailable',
        message: 'Unable to connect. Please check your internet connection.',
        retryable: true,
        shouldLog: true,
      };
    case 'auth/operation-not-allowed':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.ERROR,
        code,
        title: 'Sign-in method unavailable',
        message: 'This sign-in method is currently unavailable. Please continue with Google or contact support.',
        retryable: false,
        shouldLog: true,
      };
    case 'auth/unauthorized-domain':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.ERROR,
        code,
        title: 'Domain not authorized',
        message: 'Sign-in is not yet enabled for this website address. Please contact support.',
        retryable: false,
        shouldLog: true,
      };
    case 'auth/web-storage-unsupported':
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.WARNING,
        code,
        title: 'Browser storage blocked',
        message: 'Your browser is blocking sign-in storage. Enable cookies or switch out of strict private mode and retry.',
        retryable: false,
        shouldLog: true,
      };
    default:
      return {
        category: ERROR_CATEGORIES.AUTH,
        severity: ERROR_SEVERITIES.ERROR,
        code: code || 'AUTH_ERROR',
        title: 'Sign-in issue',
        message: looksTechnicalMessage(err?.message) ? fallback : String(err?.message || fallback),
        retryable: false,
        shouldLog: true,
      };
  }
}

/**
 * Classifies any application error (Auth, Firestore, AI, Voice, Network, HTTP, or JS runtime)
 * into a consistent user-friendly descriptor that never leaks raw stack traces or credentials.
 */
export function classifyAppError(err, options = {}) {
  const {
    category: preferredCategory,
    fallback = 'Something went wrong. Please try again.',
    defaultTitle = 'Something went wrong',
    status: explicitStatus,
  } = options;

  // 1. Firebase Auth codes
  if (typeof err?.code === 'string' && err.code.startsWith('auth/')) {
    return classifyAuthError(err, fallback);
  }

  // 2. Structured FirestoreErrorInfo JSON thrown by handleFirestoreError()
  const structuredFirestore = parseStructuredFirestoreError(err);
  const effectiveCode = String(err?.code || '').trim();
  const status = Number(explicitStatus || err?.status || err?.statusCode || 0);
  const rawMessage = structuredFirestore
    ? structuredFirestore.error
    : (typeof err === 'string' ? err : String(err?.message || ''));
  const lower = rawMessage.toLowerCase();

  if (structuredFirestore || preferredCategory === ERROR_CATEGORIES.DATABASE) {
    if (effectiveCode === 'permission-denied' || lower.includes('permission') || lower.includes('insufficient permissions')) {
      return {
        category: ERROR_CATEGORIES.DATABASE,
        severity: ERROR_SEVERITIES.ERROR,
        code: 'permission-denied',
        status: 403,
        title: 'Access denied',
        message: 'You do not have permission to access this information.',
        retryable: false,
        shouldLog: true,
      };
    }
    if (effectiveCode === 'not-found' || lower.includes('no document to update') || lower.includes('not found')) {
      return {
        category: ERROR_CATEGORIES.DATABASE,
        severity: ERROR_SEVERITIES.WARNING,
        code: 'not-found',
        status: 404,
        title: 'Item not found',
        message: 'The requested information could not be found.',
        retryable: false,
        shouldLog: true,
      };
    }
    if (effectiveCode === 'already-exists' || lower.includes('already exists')) {
      return {
        category: ERROR_CATEGORIES.DATABASE,
        severity: ERROR_SEVERITIES.WARNING,
        code: 'already-exists',
        status: 409,
        title: 'Duplicate record',
        message: 'This record already exists.',
        retryable: false,
        shouldLog: false,
      };
    }
    if (effectiveCode === 'resource-exhausted' || lower.includes('quota exceeded')) {
      return {
        category: ERROR_CATEGORIES.DATABASE,
        severity: ERROR_SEVERITIES.WARNING,
        code: 'resource-exhausted',
        status: 429,
        title: 'Service temporarily busy',
        message: 'Cloud storage quota has been reached temporarily. Please try again later.',
        retryable: false,
        shouldLog: true,
      };
    }
    if (
      effectiveCode === 'unavailable'
      || effectiveCode === 'deadline-exceeded'
      || lower.includes('client is offline')
      || lower.includes('timed out')
      || lower.includes('network')
    ) {
      return {
        category: ERROR_CATEGORIES.NETWORK,
        severity: ERROR_SEVERITIES.ERROR,
        code: effectiveCode || 'unavailable',
        status: 503,
        title: 'Connection interrupted',
        message: 'Unable to sync with the database right now. Please check your internet connection and retry.',
        retryable: true,
        shouldLog: true,
      };
    }
    if (effectiveCode === 'invalid-argument' || effectiveCode === 'failed-precondition') {
      return {
        category: ERROR_CATEGORIES.DATABASE,
        severity: ERROR_SEVERITIES.WARNING,
        code: effectiveCode,
        status: 400,
        title: 'Could not save data',
        message: 'Some information could not be validated. Please review your entry and try again.',
        retryable: false,
        shouldLog: true,
      };
    }
    if (structuredFirestore) {
      return {
        category: ERROR_CATEGORIES.DATABASE,
        severity: ERROR_SEVERITIES.ERROR,
        code: 'FIRESTORE_ERROR',
        status: 500,
        title: 'Database issue',
        message: fallback,
        retryable: true,
        shouldLog: true,
      };
    }
  }

  // 3. Microphone / Media errors
  if (
    effectiveCode === 'NotAllowedError'
    || effectiveCode === 'PermissionDeniedError'
    || err?.name === 'NotAllowedError'
    || err?.name === 'PermissionDeniedError'
    || lower.includes('microphone permission')
    || lower.includes('permission dismissed')
  ) {
    return {
      category: ERROR_CATEGORIES.VOICE,
      severity: ERROR_SEVERITIES.WARNING,
      code: 'MIC_PERMISSION_DENIED',
      status: 403,
      title: 'Microphone access needed',
      message: 'Please allow microphone access in your browser settings to use voice practice, or type your response instead.',
      retryable: true,
      shouldLog: false,
    };
  }
  if (
    effectiveCode === 'NotFoundError'
    || err?.name === 'NotFoundError'
    || lower.includes('requested device not found')
    || lower.includes('no microphone')
  ) {
    return {
      category: ERROR_CATEGORIES.VOICE,
      severity: ERROR_SEVERITIES.WARNING,
      code: 'MIC_NOT_FOUND',
      status: 404,
      title: 'Microphone unavailable',
      message: 'No microphone was detected on this device. Connect a microphone or type your response instead.',
      retryable: false,
      shouldLog: false,
    };
  }
  if (effectiveCode === 'NotReadableError' || err?.name === 'NotReadableError') {
    return {
      category: ERROR_CATEGORIES.VOICE,
      severity: ERROR_SEVERITIES.WARNING,
      code: 'MIC_BUSY',
      status: 409,
      title: 'Microphone in use',
      message: 'Your microphone is being used by another app or tab. Close it and try again.',
      retryable: true,
      shouldLog: true,
    };
  }

  // 4. Live Voice specific codes
  if (effectiveCode === 'LIVE_SESSION_EXPIRED' || effectiveCode === 'FIREBASE_AUTH_EXPIRED') {
    return {
      category: ERROR_CATEGORIES.VOICE,
      severity: ERROR_SEVERITIES.WARNING,
      code: effectiveCode,
      status: 401,
      title: 'Session expired',
      message: 'Your session has expired. Please sign in again.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (effectiveCode === 'LIVE_QUOTA_EXCEEDED' || effectiveCode === 'GEMINI_QUOTA_EXCEEDED') {
    return {
      category: ERROR_CATEGORIES.AI,
      severity: ERROR_SEVERITIES.WARNING,
      code: effectiveCode,
      status: 429,
      title: 'AI temporarily busy',
      message: 'AI service is temporarily unavailable. Please try again later.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (effectiveCode === 'GEMINI_AUTH_FAILED' || effectiveCode === 'LIVE_AUTH_FAILED') {
    return {
      category: ERROR_CATEGORIES.AI,
      severity: ERROR_SEVERITIES.ERROR,
      code: effectiveCode,
      status: 502,
      title: 'AI configuration issue',
      message: 'AI service is temporarily unavailable due to a configuration issue. Please try again later.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (effectiveCode === 'GEMINI_MODEL_UNAVAILABLE') {
    return {
      category: ERROR_CATEGORIES.AI,
      severity: ERROR_SEVERITIES.ERROR,
      code: effectiveCode,
      status: 404,
      title: 'AI model unavailable',
      message: 'The selected AI model is currently unavailable. Please try again later.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (effectiveCode === 'GEMINI_EMPTY_RESPONSE' || effectiveCode === 'GEMINI_INVALID_JSON' || effectiveCode === 'GEMINI_SCHEMA_MISMATCH') {
    return {
      category: ERROR_CATEGORIES.AI,
      severity: ERROR_SEVERITIES.WARNING,
      code: effectiveCode,
      status: 502,
      title: 'Incomplete AI response',
      message: 'The AI returned an incomplete response. Please try again.',
      retryable: true,
      shouldLog: true,
    };
  }

  // 5. Timeout / Abort
  if (
    effectiveCode === 'GEMINI_TIMEOUT'
    || effectiveCode === 'REQUEST_TIMEOUT'
    || err?.name === 'AbortError'
    || err?.name === 'TimeoutError'
    || status === 504
    || lower.includes('timed out')
    || lower.includes('etimedout')
  ) {
    return {
      category: preferredCategory || ERROR_CATEGORIES.NETWORK,
      severity: ERROR_SEVERITIES.WARNING,
      code: effectiveCode || 'REQUEST_TIMEOUT',
      status: 504,
      title: 'Request timed out',
      message: 'This request took too long to respond. Please try again.',
      retryable: true,
      shouldLog: true,
    };
  }

  // 6. Network disconnects
  if (
    (typeof navigator !== 'undefined' && navigator.onLine === false)
    || effectiveCode === 'OFFLINE'
    || effectiveCode === 'GEMINI_NETWORK_ERROR'
    || lower.includes('failed to fetch')
    || lower.includes('network request failed')
    || lower.includes('networkerror')
    || lower.includes('load failed')
    || lower.includes('econnrefused')
    || lower.includes('enotfound')
    || lower.includes('client is offline')
  ) {
    return {
      category: ERROR_CATEGORIES.NETWORK,
      severity: ERROR_SEVERITIES.ERROR,
      code: effectiveCode || 'NETWORK_ERROR',
      status: 0,
      title: 'Connection error',
      message: 'Unable to connect. Please check your internet connection.',
      retryable: true,
      shouldLog: true,
    };
  }

  // 7. HTTP Status mapping
  if (status === 401) {
    return {
      category: ERROR_CATEGORIES.AUTH,
      severity: ERROR_SEVERITIES.WARNING,
      code: effectiveCode || 'HTTP_401',
      status: 401,
      title: 'Session expired',
      message: 'Your session has expired. Please sign in again.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (status === 403 || effectiveCode === 'permission-denied' || effectiveCode === 'GUEST_FORBIDDEN') {
    return {
      category: preferredCategory || ERROR_CATEGORIES.AUTH,
      severity: ERROR_SEVERITIES.ERROR,
      code: effectiveCode || 'HTTP_403',
      status: 403,
      title: 'Access denied',
      message: 'You do not have permission to perform this action.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (status === 404) {
    return {
      category: preferredCategory || ERROR_CATEGORIES.NETWORK,
      severity: ERROR_SEVERITIES.WARNING,
      code: effectiveCode || 'HTTP_404',
      status: 404,
      title: 'Not found',
      message: 'The requested information could not be found.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (status === 429 || lower.includes('quota exceeded') || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
    return {
      category: preferredCategory || ERROR_CATEGORIES.AI,
      severity: ERROR_SEVERITIES.WARNING,
      code: effectiveCode || 'HTTP_429',
      status: 429,
      title: 'Too many requests',
      message: lower.includes('quota')
        ? 'AI service is temporarily unavailable. Please try again later.'
        : 'Too many requests. Please wait and try again.',
      retryable: false,
      shouldLog: true,
    };
  }
  if (status === 413) {
    return {
      category: preferredCategory || ERROR_CATEGORIES.VALIDATION,
      severity: ERROR_SEVERITIES.WARNING,
      code: 'HTTP_413',
      status: 413,
      title: 'Input too large',
      message: 'That upload or message is too large. Please shorten it and try again.',
      retryable: false,
      shouldLog: false,
    };
  }
  if (status >= 500) {
    return {
      category: preferredCategory || ERROR_CATEGORIES.NETWORK,
      severity: ERROR_SEVERITIES.ERROR,
      code: effectiveCode || `HTTP_${status}`,
      status,
      title: 'Server error',
      message: 'Something went wrong on our server. Please try again shortly.',
      retryable: [502, 503, 504].includes(status),
      shouldLog: true,
    };
  }

  // 8. Generic safe fallback
  const safeMessage = rawMessage && !looksTechnicalMessage(rawMessage)
    ? sanitizeLogText(rawMessage, 240)
    : fallback;

  return {
    category: preferredCategory || ERROR_CATEGORIES.FRONTEND,
    severity: ERROR_SEVERITIES.ERROR,
    code: effectiveCode || 'APP_ERROR',
    status: status || undefined,
    title: defaultTitle,
    message: safeMessage,
    retryable: Boolean(err?.retryable),
    shouldLog: true,
  };
}

/**
 * Convenience helper returning just the safe, user-friendly message string.
 */
export function toUserFriendlyError(err, fallback = 'Something went wrong. Please try again.', options = {}) {
  return classifyAppError(err, { ...options, fallback }).message;
}

/**
 * Logs structured, secret-free error diagnostics for developers.
 * Never logs passwords, Firebase ID tokens, API keys, or raw stack traces to end users.
 */
export function logAppError({
  error,
  category = ERROR_CATEGORIES.FRONTEND,
  feature = 'app',
  context = null,
  status = undefined,
  level = 'error',
} = {}) {
  const classified = classifyAppError(error, { category, status });
  if (classified.shouldLog === false && level === 'error') {
    return null;
  }

  const entry = {
    timestamp: new Date().toISOString(),
    category: classified.category || category,
    feature: sanitizeLogText(feature, 64) || 'app',
    code: classified.code || 'APP_ERROR',
    status: classified.status ?? status ?? null,
    message: sanitizeLogText(
      typeof error === 'string' ? error : (error?.message || classified.message),
      260,
    ),
    context: sanitizeLogContext(context) || undefined,
  };

  devErrorLog.push(entry);
  if (devErrorLog.length > MAX_DEV_LOGS) {
    devErrorLog.splice(0, devErrorLog.length - MAX_DEV_LOGS);
  }

  const logPayload = `[SpeakSphere:${entry.category}:${entry.feature}] ${entry.message}`;
  const details = {
    code: entry.code,
    ...(entry.status ? { status: entry.status } : {}),
    ...(entry.context ? { context: entry.context } : {}),
    timestamp: entry.timestamp,
  };

  if (level === 'warn') {
    console.warn(logPayload, details);
  } else if (level === 'info') {
    console.info(logPayload, details);
  } else {
    console.error(logPayload, details);
  }

  return entry;
}

/**
 * Returns a shallow copy of recent sanitized developer logs (for diagnostics/tests).
 */
export function getRecentAppErrorLogs() {
  return devErrorLog.slice();
}

export function clearAppErrorLogs() {
  devErrorLog.length = 0;
}

/**
 * Determines whether an HTTP response status or error is safe to auto-retry.
 * Never retries authentication errors (401/403), validation errors (400/404),
 * or exhausted rate limits/quotas (429).
 */
export function isTransientError(err) {
  if (!err) return false;
  if (err.retryable === false) return false;
  const code = String(err.code || '');
  if (code.startsWith('auth/')) {
    return code === 'auth/network-request-failed';
  }
  if (
    code === 'GEMINI_QUOTA_EXCEEDED'
    || code === 'LIVE_QUOTA_EXCEEDED'
    || code === 'GEMINI_AUTH_FAILED'
    || code === 'LIVE_AUTH_FAILED'
    || code === 'GEMINI_MODEL_UNAVAILABLE'
    || code === 'GUEST_FORBIDDEN'
    || code === 'permission-denied'
  ) {
    return false;
  }
  const status = Number(err.status || err.statusCode || 0);
  if (status === 400 || status === 401 || status === 403 || status === 404 || status === 409 || status === 413 || status === 429) {
    return false;
  }
  if (status === 502 || status === 503 || status === 504) {
    return true;
  }
  if (err.name === 'AbortError' || err.name === 'TimeoutError' || code === 'REQUEST_TIMEOUT') {
    return true;
  }
  const msg = String(err.message || '').toLowerCase();
  if (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('load failed')) {
    return true;
  }
  return Boolean(err.retryable);
}

/**
 * Executes an async operation with bounded exponential backoff for transient errors only.
 */
export async function withRetry(fn, options = {}) {
  const {
    maxAttempts = 2,
    baseDelayMs = 400,
    maxDelayMs = 3000,
    shouldRetry = isTransientError,
    signal = null,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = options;

  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    if (signal?.aborted) {
      const abortErr = new Error('Request cancelled.');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    try {
      return await fn(attempt);
    } catch (err) {
      lastError = err;
      const canRetry = attempt < maxAttempts && !signal?.aborted && shouldRetry(err, attempt);
      if (!canRetry) {
        throw err;
      }
      const delay = Math.min(maxDelayMs, baseDelayMs * (2 ** (attempt - 1)));
      await sleep(delay);
    }
  }
  throw lastError;
}

/**
 * Builds a normalized toast descriptor with deduplication key.
 */
export function buildToastRecord(input = {}) {
  const severity = Object.values(ERROR_SEVERITIES).includes(input.severity)
    ? input.severity
    : ERROR_SEVERITIES.INFO;
  const title = sanitizeLogText(input.title || (
    severity === ERROR_SEVERITIES.ERROR
      ? 'Something went wrong'
      : severity === ERROR_SEVERITIES.WARNING
        ? 'Attention'
        : severity === ERROR_SEVERITIES.SUCCESS
          ? 'Done'
          : 'Notice'
  ), 80);
  const message = sanitizeLogText(input.message || '', 260);
  const dedupeKey = String(input.dedupeKey || `${severity}:${title}:${message}`).toLowerCase().slice(0, 180);
  const durationMs = typeof input.durationMs === 'number'
    ? input.durationMs
    : (severity === ERROR_SEVERITIES.ERROR ? 6500 : severity === ERROR_SEVERITIES.WARNING ? 5500 : 4200);

  return {
    id: input.id || `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    severity,
    title,
    message,
    dedupeKey,
    durationMs,
    onRetry: typeof input.onRetry === 'function' ? input.onRetry : null,
    retryLabel: input.retryLabel || 'Retry',
    createdAt: Date.now(),
  };
}

/**
 * Fetch wrapper enforcing a request timeout via AbortController.
 */
export async function fetchWithTimeout(url, fetchOptions = {}, timeoutMs = 25_000) {
  const controller = new AbortController();
  const externalSignal = fetchOptions.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...fetchOptions, signal: controller.signal });
  } catch (err) {
    if (err?.name === 'AbortError' && !externalSignal?.aborted) {
      const timeoutErr = new Error('This request took too long to respond. Please try again.');
      timeoutErr.name = 'TimeoutError';
      timeoutErr.code = 'REQUEST_TIMEOUT';
      timeoutErr.status = 504;
      timeoutErr.retryable = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
