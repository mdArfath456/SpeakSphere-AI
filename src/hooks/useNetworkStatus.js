import { useCallback, useEffect, useRef, useState } from 'react';
import { buildApiUrl } from '../lib/apiConfig.js';
import {
  CONNECTIVITY_STATES,
  classifyHealthProbeResult,
  computeReconnectDelayMs,
} from '../lib/networkStatus.js';

const HEALTH_PROBE_TIMEOUT_MS = 4500;
const RECONNECTING_SETTLE_MS = 700;

function readNavigatorOnline() {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine !== false;
}

/**
 * Reliable connectivity hook combining:
 * - browser `online` / `offline` events
 * - lightweight `/api/health` reachability verification (distinguishing network failure vs. 5xx)
 * - bounded exponential backoff ONLY while offline (zero aggressive polling when online)
 * - brief "reconnecting" transition before seamlessly restoring the current page
 */
export function useNetworkStatus() {
  const [status, setStatus] = useState(() => (
    readNavigatorOnline() ? CONNECTIVITY_STATES.ONLINE : CONNECTIVITY_STATES.OFFLINE
  ));
  const [backendUnavailable, setBackendUnavailable] = useState(false);
  const [checking, setChecking] = useState(false);
  const [lastCheckedAt, setLastCheckedAt] = useState(null);

  const mountedRef = useRef(true);
  const probeInFlightRef = useRef(false);
  const abortRef = useRef(null);
  const retryTimerRef = useRef(null);
  const settleTimerRef = useRef(null);
  const failureCountRef = useRef(0);
  const attemptRef = useRef(0);
  const statusRef = useRef(status);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  const clearTimers = useCallback(() => {
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const verifyConnectionRef = useRef(null);

  const scheduleRetry = useCallback(() => {
    if (!mountedRef.current) return;
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
    }
    const delay = computeReconnectDelayMs(attemptRef.current);
    attemptRef.current += 1;
    retryTimerRef.current = window.setTimeout(() => {
      retryTimerRef.current = null;
      verifyConnectionRef.current?.({ manual: false });
    }, delay);
  }, []);

  const verifyConnection = useCallback(async ({ manual = false, fromOnlineEvent = false } = {}) => {
    if (!mountedRef.current) return;
    if (probeInFlightRef.current && !manual) return;

    if (manual || fromOnlineEvent) {
      if (retryTimerRef.current) {
        window.clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
      if (statusRef.current === CONNECTIVITY_STATES.OFFLINE) {
        setStatus(CONNECTIVITY_STATES.RECONNECTING);
      }
    }

    const browserOnline = readNavigatorOnline();
    if (!browserOnline) {
      failureCountRef.current = Math.max(1, failureCountRef.current + 1);
      setBackendUnavailable(false);
      setStatus(CONNECTIVITY_STATES.OFFLINE);
      setChecking(false);
      setLastCheckedAt(Date.now());
      scheduleRetry();
      return;
    }

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), HEALTH_PROBE_TIMEOUT_MS);

    probeInFlightRef.current = true;
    setChecking(true);

    try {
      const response = await fetch(buildApiUrl('/api/health'), {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });

      if (!mountedRef.current) return;

      const classified = classifyHealthProbeResult({
        navigatorOnLine: readNavigatorOnline(),
        httpResponded: true,
        status: response.status,
        networkError: false,
        consecutiveNetworkFailures: failureCountRef.current,
      });

      failureCountRef.current = classified.consecutiveNetworkFailures;
      setBackendUnavailable(classified.backendUnavailable);
      setLastCheckedAt(Date.now());

      if (classified.status === CONNECTIVITY_STATES.ONLINE) {
        attemptRef.current = 0;
        if (
          statusRef.current === CONNECTIVITY_STATES.OFFLINE
          || statusRef.current === CONNECTIVITY_STATES.RECONNECTING
        ) {
          setStatus(CONNECTIVITY_STATES.RECONNECTING);
          if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = window.setTimeout(() => {
            settleTimerRef.current = null;
            if (mountedRef.current && readNavigatorOnline()) {
              setStatus(CONNECTIVITY_STATES.ONLINE);
            }
          }, RECONNECTING_SETTLE_MS);
        } else {
          setStatus(CONNECTIVITY_STATES.ONLINE);
        }
      } else {
        setStatus(CONNECTIVITY_STATES.OFFLINE);
        scheduleRetry();
      }
    } catch {
      if (!mountedRef.current) return;

      const classified = classifyHealthProbeResult({
        navigatorOnLine: readNavigatorOnline(),
        httpResponded: false,
        networkError: true,
        consecutiveNetworkFailures: failureCountRef.current,
        failureThreshold: 2,
      });

      failureCountRef.current = classified.consecutiveNetworkFailures;
      setBackendUnavailable(classified.backendUnavailable);
      setLastCheckedAt(Date.now());

      if (classified.status === CONNECTIVITY_STATES.OFFLINE) {
        setStatus(CONNECTIVITY_STATES.OFFLINE);
        scheduleRetry();
      } else {
        // First transient miss while browser still reports online: schedule one gentle check
        setStatus(CONNECTIVITY_STATES.ONLINE);
        scheduleRetry();
      }
    } finally {
      window.clearTimeout(timeoutId);
      probeInFlightRef.current = false;
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      if (mountedRef.current) {
        setChecking(false);
      }
    }
  }, [scheduleRetry]);

  useEffect(() => {
    verifyConnectionRef.current = verifyConnection;
  }, [verifyConnection]);

  useEffect(() => {
    mountedRef.current = true;

    const handleOffline = () => {
      if (!mountedRef.current) return;
      clearTimers();
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      failureCountRef.current = Math.max(2, failureCountRef.current + 1);
      attemptRef.current = 0;
      setBackendUnavailable(false);
      setChecking(false);
      setStatus(CONNECTIVITY_STATES.OFFLINE);
      setLastCheckedAt(Date.now());
    };

    const handleOnline = () => {
      if (!mountedRef.current) return;
      attemptRef.current = 0;
      verifyConnectionRef.current?.({ manual: false, fromOnlineEvent: true });
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);

    // If initial load starts offline, verify gently instead of polling while healthy
    if (!readNavigatorOnline()) {
      scheduleRetry();
    }

    return () => {
      mountedRef.current = false;
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      clearTimers();
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [clearTimers, scheduleRetry]);

  const retryConnection = useCallback(() => {
    attemptRef.current = 0;
    return verifyConnection({ manual: true });
  }, [verifyConnection]);

  return {
    status,
    isOnline: status === CONNECTIVITY_STATES.ONLINE,
    isOffline: status === CONNECTIVITY_STATES.OFFLINE,
    isReconnecting: status === CONNECTIVITY_STATES.RECONNECTING,
    backendUnavailable,
    checking,
    lastCheckedAt,
    retryConnection,
  };
}
