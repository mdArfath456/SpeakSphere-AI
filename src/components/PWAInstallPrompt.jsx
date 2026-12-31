import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, WifiOff, X } from 'lucide-react';
import { BrandMark } from './BrandMark.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { usePWAInstall } from '../hooks/usePWAInstall.js';
import { getInstallActionState, shouldShowInstallPopup } from '../lib/pwaInstall.js';

const DISMISS_SESSION_KEY = 'ss_pwa_home_dismissed_v1';

function readDismissedForSession() {
  if (typeof window === 'undefined') return false;
  try {
    return window.sessionStorage?.getItem(DISMISS_SESSION_KEY) === '1';
  } catch {
    return false;
  }
}

function writeDismissedForSession() {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage?.setItem(DISMISS_SESSION_KEY, '1');
  } catch {
    // Ignore storage errors in restricted browsing modes
  }
}

/**
 * Public-homepage-only PWA install card for logged-out visitors.
 * Reuses the existing beforeinstallprompt hook without requiring sign-in,
 * hides on all authenticated pages and installed standalone mode,
 * and positions bottom-left on desktop so it never overlaps the bottom-right
 * Floating Live Voice Tutor widget.
 */
export function PWAInstallPrompt() {
  const { user, authReady, profileLoading } = useAuth();
  const location = useLocation();
  const { isIOS, isInstalled, isPrompting, canPromptNative, install } = usePWAInstall();
  const [dismissedForSession, setDismissedForSession] = useState(readDismissedForSession);
  const [showInstructions, setShowInstructions] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [noticeText, setNoticeText] = useState('');

  const showPopup = shouldShowInstallPopup({
    authReady,
    profileLoading,
    user,
    pathname: location.pathname,
    isInstalled,
    dismissedForSession,
  });

  useEffect(() => {
    if (!showPopup) {
      setShowInstructions(false);
      setNoticeText('');
      setExiting(false);
    }
  }, [showPopup]);

  if (!showPopup) return null;

  const actionState = getInstallActionState({
    canPromptNative,
    isIOS,
    isPrompting,
  });

  function dismissCard() {
    setExiting(true);
    window.setTimeout(() => {
      writeDismissedForSession();
      setDismissedForSession(true);
      setExiting(false);
    }, 200);
  }

  async function handleInstallClick() {
    if (actionState.mode === 'guide') {
      setShowInstructions(true);
      return;
    }
    if (actionState.disabled) return;
    setNoticeText('');
    const result = await install();
    if (result.outcome === 'accepted') {
      dismissCard();
    } else if (result.outcome === 'dismissed') {
      setNoticeText('Installation cancelled. You can install anytime from this homepage.');
    } else if (result.outcome === 'unsupported') {
      setShowInstructions(true);
    }
  }

  return (
    <aside
      className={`pwa-install-card no-print${exiting ? ' is-exiting' : ''}`}
      role="region"
      aria-label="Install SpeakSphere AI"
      data-testid="pwa-install-card"
    >
      <button
        type="button"
        className="pwa-close-btn"
        onClick={dismissCard}
        aria-label="Close install prompt"
      >
        <X size={14} strokeWidth={2.4} aria-hidden="true" />
      </button>

      <div className="pwa-install-head">
        <div className="pwa-app-icon-wrap">
          <BrandMark size={40} />
        </div>
        <div className="pwa-install-copy">
          <h2 className="pwa-install-title">Install SpeakSphere AI</h2>
          <p className="pwa-install-desc">
            Install SpeakSphere AI on your device for a faster, app-like learning experience.
          </p>
        </div>
      </div>

      {showInstructions && actionState.unsupportedMessage && (
        <p className="pwa-install-guide" role="status">
          {actionState.unsupportedMessage}
        </p>
      )}

      {noticeText && (
        <p className="pwa-install-status" role="status">
          {noticeText}
        </p>
      )}

      <div className="pwa-install-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm pwa-install-btn"
          onClick={handleInstallClick}
          disabled={actionState.disabled}
        >
          <Download size={15} aria-hidden="true" />
          <span>{isPrompting ? 'Opening...' : 'Install App'}</span>
        </button>
      </div>
    </aside>
  );
}

/**
 * Subtle backend-unavailable notice shown ONLY while the user's internet works
 * (full offline disconnections use the animated Living Book OfflineFallback overlay).
 */
export function OfflineBanner({ backendUnavailable = false } = {}) {
  if (!backendUnavailable) return null;

  return (
    <div className="pwa-offline-banner no-print" role="status" aria-live="polite">
      <WifiOff size={15} aria-hidden="true" />
      <span>AI services are temporarily unreachable. You can continue browsing while we reconnect.</span>
    </div>
  );
}
