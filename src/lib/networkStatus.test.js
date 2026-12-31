import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CONNECTIVITY_STATES,
  classifyHealthProbeResult,
  computeReconnectDelayMs,
  isAbortOrTimeoutError,
  shouldShowFloatingVoiceTutor,
  shouldShowOfflineFallback,
} from './networkStatus.js';

test('FloatingVoiceTutor strictly visible only on public homepage when logged out and auth is settled', () => {
  // Visible case
  assert.equal(
    shouldShowFloatingVoiceTutor({ pathname: '/', authReady: true, profileLoading: false, user: null }),
    true,
  );
  // Trailing slash still resolves to homepage
  assert.equal(
    shouldShowFloatingVoiceTutor({ pathname: '///', authReady: true, profileLoading: false, user: null }),
    true,
  );

  // Never flash before auth settles
  assert.equal(
    shouldShowFloatingVoiceTutor({ pathname: '/', authReady: false, profileLoading: false, user: null }),
    false,
  );
  assert.equal(
    shouldShowFloatingVoiceTutor({ pathname: '/', authReady: true, profileLoading: true, user: null }),
    false,
  );

  // Hidden on homepage when logged in
  assert.equal(
    shouldShowFloatingVoiceTutor({ pathname: '/', authReady: true, profileLoading: false, user: { uid: 'u1' } }),
    false,
  );

  // Hidden when dismissed during the current page session
  assert.equal(
    shouldShowFloatingVoiceTutor({ pathname: '/', authReady: true, profileLoading: false, user: null, dismissed: true }),
    false,
  );

  // Hidden on every other route regardless of auth state
  const hiddenRoutes = [
    '/login',
    '/signup',
    '/reset-password',
    '/student',
    '/learner',
    '/curriculum',
    '/missions',
    '/ai/planner',
    '/learn/listening',
    '/learn/speaking',
    '/learn/reading',
    '/learn/writing',
    '/ai/tutor',
    '/ai/live-voice',
    '/passport',
    '/settings',
    '/super-admin',
  ];
  for (const pathname of hiddenRoutes) {
    assert.equal(
      shouldShowFloatingVoiceTutor({ pathname, authReady: true, profileLoading: false, user: null }),
      false,
      `Expected hidden on ${pathname} when logged out`,
    );
    assert.equal(
      shouldShowFloatingVoiceTutor({ pathname, authReady: true, profileLoading: false, user: { uid: 'u1' } }),
      false,
      `Expected hidden on ${pathname} when logged in`,
    );
  }
});

test('classifyHealthProbeResult distinguishes true offline from backend 5xx errors', () => {
  // Browser explicitly reports offline
  const offlineRes = classifyHealthProbeResult({ navigatorOnLine: false, consecutiveNetworkFailures: 0 });
  assert.equal(offlineRes.status, CONNECTIVITY_STATES.OFFLINE);
  assert.equal(offlineRes.backendUnavailable, false);

  // Backend 503 while internet works -> keep online, flag backendUnavailable
  const backend503 = classifyHealthProbeResult({
    navigatorOnLine: true,
    httpResponded: true,
    status: 503,
    consecutiveNetworkFailures: 2,
  });
  assert.equal(backend503.status, CONNECTIVITY_STATES.ONLINE);
  assert.equal(backend503.backendUnavailable, true);
  assert.equal(backend503.consecutiveNetworkFailures, 0);

  // Backend 500 or 502 while internet works -> stay online
  assert.equal(
    classifyHealthProbeResult({ navigatorOnLine: true, httpResponded: true, status: 500 }).status,
    CONNECTIVITY_STATES.ONLINE,
  );
  assert.equal(
    classifyHealthProbeResult({ navigatorOnLine: true, httpResponded: true, status: 502 }).status,
    CONNECTIVITY_STATES.ONLINE,
  );

  // Healthy 200 clears errors
  const ok = classifyHealthProbeResult({
    navigatorOnLine: true,
    httpResponded: true,
    status: 200,
    consecutiveNetworkFailures: 3,
  });
  assert.equal(ok.status, CONNECTIVITY_STATES.ONLINE);
  assert.equal(ok.backendUnavailable, false);
  assert.equal(ok.consecutiveNetworkFailures, 0);

  // Single transient network failure does not falsely trigger full offline screen
  const singleFail = classifyHealthProbeResult({
    navigatorOnLine: true,
    httpResponded: false,
    networkError: true,
    consecutiveNetworkFailures: 0,
    failureThreshold: 2,
  });
  assert.equal(singleFail.status, CONNECTIVITY_STATES.ONLINE);
  assert.equal(singleFail.backendUnavailable, true);
  assert.equal(singleFail.consecutiveNetworkFailures, 1);

  // Repeated network failure while online confirms offline
  const repeatedFail = classifyHealthProbeResult({
    navigatorOnLine: true,
    httpResponded: false,
    networkError: true,
    consecutiveNetworkFailures: 1,
    failureThreshold: 2,
  });
  assert.equal(repeatedFail.status, CONNECTIVITY_STATES.OFFLINE);
  assert.equal(repeatedFail.backendUnavailable, false);
  assert.equal(repeatedFail.consecutiveNetworkFailures, 2);
});

test('computeReconnectDelayMs applies bounded exponential backoff', () => {
  assert.equal(computeReconnectDelayMs(0), 2500);
  assert.ok(computeReconnectDelayMs(1) > computeReconnectDelayMs(0));
  assert.ok(computeReconnectDelayMs(2) > computeReconnectDelayMs(1));
  assert.equal(computeReconnectDelayMs(10), 20000);
  assert.equal(computeReconnectDelayMs(-2), 2500);
});

test('isAbortOrTimeoutError detects abort and timeout errors accurately', () => {
  assert.equal(isAbortOrTimeoutError({ name: 'AbortError' }), true);
  assert.equal(isAbortOrTimeoutError({ name: 'TimeoutError' }), true);
  assert.equal(isAbortOrTimeoutError(new Error('Request timed out')), true);
  assert.equal(isAbortOrTimeoutError(new TypeError('Failed to fetch')), false);
  assert.equal(isAbortOrTimeoutError(null), false);
});

test('shouldShowOfflineFallback only triggers for offline and reconnecting states', () => {
  assert.equal(shouldShowOfflineFallback(CONNECTIVITY_STATES.ONLINE), false);
  assert.equal(shouldShowOfflineFallback(CONNECTIVITY_STATES.OFFLINE), true);
  assert.equal(shouldShowOfflineFallback(CONNECTIVITY_STATES.RECONNECTING), true);
});
