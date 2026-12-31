import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ERROR_SEVERITIES,
  buildToastRecord,
  classifyAppError,
  logAppError,
} from '../lib/errorHandler.js';

const ToastContext = createContext(null);
const MAX_VISIBLE_TOASTS = 3;

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const timersRef = useRef(new Map());

  const clearTimer = useCallback((id) => {
    const timer = timersRef.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const dismissToast = useCallback((id) => {
    clearTimer(id);
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, [clearTimer]);

  const scheduleDismiss = useCallback((id, durationMs) => {
    clearTimer(id);
    if (!durationMs || durationMs <= 0) return;
    const timer = window.setTimeout(() => {
      timersRef.current.delete(id);
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, durationMs);
    timersRef.current.set(id, timer);
  }, [clearTimer]);

  const showToast = useCallback((input) => {
    const record = buildToastRecord(input);
    let activeId = record.id;

    setToasts((prev) => {
      const existing = prev.find((item) => item.dedupeKey === record.dedupeKey);
      if (existing) {
        activeId = existing.id;
        return prev.map((item) => (
          item.id === existing.id
            ? { ...item, onRetry: record.onRetry || item.onRetry, count: (item.count || 1) + 1 }
            : item
        ));
      }
      const next = [...prev, { ...record, count: 1 }];
      if (next.length > MAX_VISIBLE_TOASTS) {
        const dropped = next.splice(0, next.length - MAX_VISIBLE_TOASTS);
        dropped.forEach((d) => clearTimer(d.id));
      }
      return next;
    });

    scheduleDismiss(activeId, record.durationMs);
    return activeId;
  }, [clearTimer, scheduleDismiss]);

  const notifyError = useCallback((err, options = {}) => {
    const {
      feature = 'app',
      category,
      fallback,
      title,
      onRetry,
      retryLabel,
      context,
      skipLog = false,
    } = options;
    const classified = classifyAppError(err, { category, fallback, defaultTitle: title });
    if (!skipLog && classified.shouldLog !== false) {
      logAppError({
        error: err,
        category: classified.category,
        feature,
        status: classified.status,
        context,
        level: classified.severity === ERROR_SEVERITIES.WARNING ? 'warn' : 'error',
      });
    }
    return showToast({
      severity: classified.severity,
      title: title || classified.title,
      message: classified.message,
      onRetry: classified.retryable || typeof onRetry === 'function' ? onRetry : null,
      retryLabel,
    });
  }, [showToast]);

  const notifySuccess = useCallback((message, title = 'Saved') => (
    showToast({ severity: ERROR_SEVERITIES.SUCCESS, title, message, durationMs: 3600 })
  ), [showToast]);

  const notifyWarning = useCallback((message, title = 'Heads up', onRetry = null) => (
    showToast({ severity: ERROR_SEVERITIES.WARNING, title, message, onRetry })
  ), [showToast]);

  const notifyInfo = useCallback((message, title = 'Notice') => (
    showToast({ severity: ERROR_SEVERITIES.INFO, title, message })
  ), [showToast]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.clear();
    };
  }, []);

  const value = useMemo(() => ({
    toasts,
    showToast,
    dismissToast,
    notifyError,
    notifySuccess,
    notifyWarning,
    notifyInfo,
  }), [toasts, showToast, dismissToast, notifyError, notifySuccess, notifyWarning, notifyInfo]);

  return (
    <ToastContext.Provider value={value}>
      {children}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      toasts: [],
      showToast: () => '',
      dismissToast: () => {},
      notifyError: () => '',
      notifySuccess: () => '',
      notifyWarning: () => '',
      notifyInfo: () => '',
    };
  }
  return ctx;
}
