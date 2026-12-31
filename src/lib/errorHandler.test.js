import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ERROR_CATEGORIES,
  ERROR_SEVERITIES,
  buildToastRecord,
  classifyAppError,
  classifyAuthError,
  clearAppErrorLogs,
  getRecentAppErrorLogs,
  isTransientError,
  logAppError,
  looksTechnicalMessage,
  sanitizeLogContext,
  sanitizeLogText,
  toUserFriendlyError,
  withRetry,
} from './errorHandler.js';

test('classifies Google popup close as calm info notice without error logging', () => {
  const res = classifyAuthError({ code: 'auth/popup-closed-by-user' });
  assert.equal(res.severity, ERROR_SEVERITIES.INFO);
  assert.equal(res.shouldLog, false);
  assert.match(res.message, /cancelled/i);

  const cancelled = classifyAuthError({ code: 'auth/cancelled-popup-request' });
  assert.equal(cancelled.severity, ERROR_SEVERITIES.INFO);
  assert.equal(cancelled.shouldLog, false);
});

test('classifies common auth error codes into user-friendly messages', () => {
  assert.match(classifyAuthError({ code: 'auth/invalid-credential' }).message, /incorrect email or password/i);
  assert.match(classifyAuthError({ code: 'auth/user-disabled' }).message, /disabled/i);
  assert.match(classifyAuthError({ code: 'auth/user-token-expired' }).message, /expired/i);
  assert.match(classifyAuthError({ code: 'auth/too-many-requests' }).message, /wait/i);
  assert.match(classifyAuthError({ code: 'auth/network-request-failed' }).message, /internet connection/i);
});

test('parses JSON-encoded FirestoreErrorInfo and never leaks JSON to user', () => {
  const raw = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'get',
    path: 'users/abc',
    authInfo: { userId: 'abc', email: 'private@example.com' },
  });
  assert.equal(looksTechnicalMessage(raw), true);
  const res = classifyAppError(new Error(raw));
  assert.equal(res.category, ERROR_CATEGORIES.DATABASE);
  assert.equal(res.code, 'permission-denied');
  assert.doesNotMatch(res.message, /private@example\.com|operationType|\{/);
  assert.equal(res.message, 'You do not have permission to access this information.');
});

test('maps HTTP statuses, timeouts, network, AI quota, and voice errors accurately', () => {
  assert.equal(classifyAppError({ status: 401, message: 'Unauthorized' }).message, 'Your session has expired. Please sign in again.');
  assert.equal(classifyAppError({ status: 403, message: 'Forbidden' }).message, 'You do not have permission to perform this action.');
  assert.equal(classifyAppError({ status: 404, message: 'Not Found' }).message, 'The requested information could not be found.');
  assert.equal(classifyAppError({ status: 429, message: 'Too Many Requests' }).message, 'Too many requests. Please wait and try again.');
  assert.equal(classifyAppError({ status: 429, message: 'AI quota exceeded' }).message, 'AI service is temporarily unavailable. Please try again later.');
  assert.equal(classifyAppError({ status: 500, message: 'Internal crash' }).message, 'Something went wrong on our server. Please try again shortly.');
  assert.equal(classifyAppError(new TypeError('Failed to fetch')).message, 'Unable to connect. Please check your internet connection.');
  assert.equal(classifyAppError({ code: 'GEMINI_QUOTA_EXCEEDED' }).message, 'AI service is temporarily unavailable. Please try again later.');
  assert.equal(classifyAppError({ name: 'NotAllowedError' }).category, ERROR_CATEGORIES.VOICE);
  assert.equal(classifyAppError({ name: 'NotFoundError' }).category, ERROR_CATEGORIES.VOICE);
  assert.match(toUserFriendlyError({ code: 'GEMINI_EMPTY_RESPONSE' }), /incomplete/i);
});

test('sanitizes secrets, tokens, and sensitive fields from developer logs', () => {
  const dirty = 'Failed with AIzaSyDUMMY1234567890abcdef and Bearer secret.jwt.token?api_key=abc123&password=pw';
  const cleaned = sanitizeLogText(dirty);
  assert.doesNotMatch(cleaned, /AIzaSy|secret\.jwt\.token|abc123|pw/);

  const ctx = sanitizeLogContext({
    feature: 'tutor',
    password: 'super-secret-password',
    idToken: 'eyJhbGciOi.fake.sig',
    apiKey: 'AIzaSyDUMMY1234567890abcdef',
    attempt: 2,
  });
  assert.equal(ctx.password, '[REDACTED]');
  assert.equal(ctx.idToken, '[REDACTED]');
  assert.equal(ctx.apiKey, '[REDACTED]');
  assert.equal(ctx.attempt, 2);

  clearAppErrorLogs();
  const prevError = console.error;
  console.error = () => {};
  try {
    logAppError({
      error: new Error('Network error with Bearer mytoken123'),
      category: ERROR_CATEGORIES.NETWORK,
      feature: 'test-suite',
      status: 503,
      context: { idToken: 'secret-token', route: '/api/health' },
    });
  } finally {
    console.error = prevError;
  }
  const logs = getRecentAppErrorLogs();
  assert.equal(logs.length, 1);
  assert.equal(logs[0].status, 503);
  assert.equal(logs[0].context.idToken, '[REDACTED]');
  assert.doesNotMatch(logs[0].message, /mytoken123/);
  clearAppErrorLogs();
});

test('withRetry retries transient errors with backoff and skips non-retryable errors', async () => {
  assert.equal(isTransientError({ status: 401 }), false);
  assert.equal(isTransientError({ status: 403 }), false);
  assert.equal(isTransientError({ status: 429 }), false);
  assert.equal(isTransientError({ status: 503 }), true);
  assert.equal(isTransientError({ code: 'GEMINI_QUOTA_EXCEEDED' }), false);

  let calls = 0;
  const delays = [];
  const result = await withRetry(
    async () => {
      calls += 1;
      if (calls < 3) {
        const err = new Error('temporary 503');
        err.status = 503;
        throw err;
      }
      return 'ok';
    },
    { maxAttempts: 3, baseDelayMs: 100, sleep: async (ms) => { delays.push(ms); } },
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);

  let authCalls = 0;
  await assert.rejects(
    withRetry(
      async () => {
        authCalls += 1;
        const err = new Error('Unauthorized');
        err.status = 401;
        throw err;
      },
      { maxAttempts: 3, sleep: async () => {} },
    ),
  );
  assert.equal(authCalls, 1);
});

test('buildToastRecord generates stable deduplication keys', () => {
  const a = buildToastRecord({ severity: 'error', title: 'Connection error', message: 'Unable to connect.' });
  const b = buildToastRecord({ severity: 'error', title: 'Connection error', message: 'Unable to connect.' });
  assert.equal(a.dedupeKey, b.dedupeKey);
  assert.notEqual(a.id, b.id);
});
