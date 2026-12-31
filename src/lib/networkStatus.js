/**
 * Pure helpers for:
 * 1) Strict Floating Live Voice Tutor visibility (logged-out public homepage only).
 * 2) Distinguishing genuine internet disconnection from backend 5xx/API errors.
 * 3) Bounded reconnect backoff delays for connectivity probes.
 */

export const CONNECTIVITY_STATES = Object.freeze({
  ONLINE: 'online',
  OFFLINE: 'offline',
  RECONNECTING: 'reconnecting',
});

/**
 * Returns true strictly when the visitor is unauthenticated on the public homepage
 * and Firebase auth resolution has settled (preventing flash-on-load).
 */
export function shouldShowFloatingVoiceTutor({
  pathname = '',
  authReady = false,
  profileLoading = false,
  user = null,
  dismissed = false,
} = {}) {
  if (dismissed) return false;
  if (!authReady) return false;
  if (user) return false;
  if (profileLoading) return false;
  const cleanPath = String(pathname || '').replace(/\/+$/, '') || '/';
  return cleanPath === '/';
}

/**
 * Detects fetch abort/timeout errors so we treat them consistently as probe timeouts.
 */
export function isAbortOrTimeoutError(error) {
  if (!error) return false;
  const name = String(error.name || '');
  const message = String(error.message || '').toLowerCase();
  return (
    name === 'AbortError'
    || name === 'TimeoutError'
    || message.includes('aborted')
    || message.includes('timed out')
  );
}

/**
 * Classifies a lightweight /api/health probe result.
 *
 * Key distinction:
 * - HTTP responses (even 401/403/500/502/503) prove the network/internet works.
 *   In 5xx cases we mark `backendUnavailable: true` while keeping `status: 'online'`,
 *   so backend or Gemini outages never trigger the full-screen Offline Mode overlay.
 * - `navigatorOnLine === false` means the browser has lost network connectivity.
 * - Network-level TypeError / timeout while `navigatorOnLine === true` only transitions
 *   to offline after `consecutiveNetworkFailures >= failureThreshold` (default 2) so a
 *   single transient drop or blocked CORS probe doesn't falsely lock out an online user.
 */
export function classifyHealthProbeResult({
  navigatorOnLine = true,
  httpResponded = false,
  status = 0,
  networkError = false,
  consecutiveNetworkFailures = 0,
  failureThreshold = 2,
} = {}) {
  if (navigatorOnLine === false) {
    return {
      status: CONNECTIVITY_STATES.OFFLINE,
      backendUnavailable: false,
      consecutiveNetworkFailures: Math.max(1, consecutiveNetworkFailures + 1),
    };
  }

  if (httpResponded) {
    const isServerError = status >= 500 && status <= 599;
    return {
      status: CONNECTIVITY_STATES.ONLINE,
      backendUnavailable: isServerError,
      consecutiveNetworkFailures: 0,
    };
  }

  if (networkError) {
    const nextFailures = consecutiveNetworkFailures + 1;
    const confirmedOffline = nextFailures >= Math.max(1, failureThreshold);
    return {
      status: confirmedOffline ? CONNECTIVITY_STATES.OFFLINE : CONNECTIVITY_STATES.ONLINE,
      backendUnavailable: !confirmedOffline,
      consecutiveNetworkFailures: nextFailures,
    };
  }

  return {
    status: CONNECTIVITY_STATES.ONLINE,
    backendUnavailable: false,
    consecutiveNetworkFailures: 0,
  };
}

/**
 * Exponential backoff delay for retrying connectivity probes while offline.
 * Starts gently (2.5s) and caps at 20s to avoid aggressive polling.
 */
export function computeReconnectDelayMs(attempt = 0) {
  const safeAttempt = Math.max(0, Math.floor(Number(attempt) || 0));
  const baseMs = 2500;
  const maxMs = 20000;
  return Math.min(maxMs, Math.round(baseMs * (1.6 ** safeAttempt)));
}

/**
 * Determines whether the full-screen animated offline fallback should be visible.
 */
export function shouldShowOfflineFallback(connectivityStatus) {
  return (
    connectivityStatus === CONNECTIVITY_STATES.OFFLINE
    || connectivityStatus === CONNECTIVITY_STATES.RECONNECTING
  );
}
