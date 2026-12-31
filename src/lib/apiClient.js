import { auth } from '../firebase/config.js';
import { buildApiUrl } from './apiConfig.js';
import {
  ERROR_CATEGORIES,
  classifyAppError,
  fetchWithTimeout,
  logAppError,
  withRetry,
} from './errorHandler.js';
import {
  getGuestSession,
  isGuestSessionActive,
  refreshGuestSessionToken,
} from './guestSession.js';

const AI_REQUEST_TIMEOUT_MS = 45_000;

export async function getActiveAuthToken(forceRefresh = false) {
  const firebaseUser = auth.currentUser;
  if (firebaseUser) {
    return firebaseUser.getIdToken(forceRefresh);
  }
  const guestSession = getGuestSession();
  if (guestSession?.token) {
    if (forceRefresh || (guestSession.expMs && Date.now() > guestSession.expMs - 15_000)) {
      return refreshGuestSessionToken();
    }
    return guestSession.token;
  }
  return '';
}

function buildStructuredApiError(data, status, fallbackMessage) {
  const classified = classifyAppError(
    {
      message: data?.error || fallbackMessage,
      code: data?.code || '',
      status,
    },
    {
      category: ERROR_CATEGORIES.AI,
      status,
      fallback: fallbackMessage,
    },
  );
  const err = new Error(classified.message);
  err.status = status;
  err.code = classified.code;
  err.retryable = classified.retryable;
  return err;
}

export async function callAiEndpoint(path, payload, options = {}) {
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : AI_REQUEST_TIMEOUT_MS;
  const maxAttempts = Number(options.maxAttempts) > 0 ? Number(options.maxAttempts) : 2;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    const err = new Error('Unable to connect. Please check your internet connection.');
    err.code = 'OFFLINE';
    err.status = 0;
    err.retryable = true;
    throw err;
  }

  const hasSession = Boolean(auth.currentUser || isGuestSessionActive());
  if (!hasSession) {
    const err = new Error('Please sign in or continue as guest first to use AI coaching features.');
    err.status = 401;
    err.code = 'AUTH_REQUIRED';
    err.retryable = false;
    throw err;
  }

  const executeOnce = async (forceRefresh = false) => {
    const token = await getActiveAuthToken(forceRefresh);
    if (!token) {
      const err = new Error('Your session has expired. Please sign in again.');
      err.status = 401;
      err.code = 'AUTH_REQUIRED';
      err.retryable = false;
      throw err;
    }

    const response = await fetchWithTimeout(
      buildApiUrl(path),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      },
      timeoutMs,
    );

    const contentType = String(response.headers?.get?.('content-type') || '');
    let data = null;
    if (response.status !== 204) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    }

    if (!response.ok) {
      const err = buildStructuredApiError(
        data,
        response.status,
        response.status >= 500
          ? 'Something went wrong on our server. Please try again shortly.'
          : 'Could not reach the AI coach right now. Please try again.',
      );
      throw err;
    }

    if (data === null || (contentType && !contentType.includes('json'))) {
      const err = new Error('The AI service returned an unexpected response. Please try again.');
      err.status = 502;
      err.code = 'GEMINI_INVALID_JSON';
      err.retryable = true;
      throw err;
    }

    return data;
  };

  try {
    let refreshedOnce = false;
    return await withRetry(
      async () => {
        try {
          return await executeOnce(refreshedOnce);
        } catch (err) {
          if (err?.status === 401 && !refreshedOnce && (auth.currentUser || isGuestSessionActive())) {
            refreshedOnce = true;
            return executeOnce(true);
          }
          throw err;
        }
      },
      {
        maxAttempts,
        baseDelayMs: 500,
      },
    );
  } catch (err) {
    const classified = classifyAppError(err, {
      category: ERROR_CATEGORIES.AI,
      fallback: 'Could not reach the AI coach right now. Please try again.',
    });
    logAppError({
      error: err,
      category: classified.category,
      feature: `api:${path}`,
      status: classified.status,
    });
    const out = new Error(classified.message);
    out.status = classified.status;
    out.code = classified.code;
    out.retryable = classified.retryable;
    throw out;
  }
}
