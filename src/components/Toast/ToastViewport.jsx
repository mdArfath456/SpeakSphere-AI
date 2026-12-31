import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, RotateCw, X } from 'lucide-react';
import { useToast } from '../../contexts/ToastContext.jsx';
import './Toast.css';

function ToastIcon({ severity }) {
  if (severity === 'success') return <CheckCircle2 size={18} aria-hidden="true" />;
  if (severity === 'warning') return <AlertTriangle size={18} aria-hidden="true" />;
  if (severity === 'error') return <AlertCircle size={18} aria-hidden="true" />;
  return <Info size={18} aria-hidden="true" />;
}

export function ToastViewport() {
  const { toasts, dismissToast } = useToast();
  if (!toasts || toasts.length === 0) return null;

  return (
    <div className="ss-toast-viewport" aria-label="Notifications">
      {toasts.map((toast) => {
        const isAlert = toast.severity === 'error';
        return (
          <div
            key={toast.id}
            className={`ss-toast is-${toast.severity}`}
            role={isAlert ? 'alert' : 'status'}
            aria-live={isAlert ? 'assertive' : 'polite'}
          >
            <span className="ss-toast-icon">
              <ToastIcon severity={toast.severity} />
            </span>
            <div className="ss-toast-body">
              <div className="ss-toast-title">{toast.title}</div>
              {toast.message && <div className="ss-toast-message">{toast.message}</div>}
              {toast.onRetry && (
                <div className="ss-toast-actions">
                  <button
                    type="button"
                    className="ss-toast-retry"
                    onClick={() => {
                      const fn = toast.onRetry;
                      dismissToast(toast.id);
                      fn?.();
                    }}
                  >
                    <RotateCw size={13} aria-hidden="true" />
                    <span>{toast.retryLabel || 'Retry'}</span>
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              className="ss-toast-close"
              aria-label={`Dismiss notification: ${toast.title}`}
              onClick={() => dismissToast(toast.id)}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
