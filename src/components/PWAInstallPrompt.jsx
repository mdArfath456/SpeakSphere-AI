import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Download, WifiOff, X } from 'lucide-react';
import { BrandMark } from './BrandMark.jsx';
import { usePWAInstall } from '../hooks/usePWAInstall.js';
import {
  getInstallActionState,
  isPublicHomePath,
  shouldShowInstallPopup,
} from '../lib/pwaInstall.js';

/**
 * Public-homepage PWA install card for both logged-out and authenticated visitors.
 * - Uses temporary React component state only (never persists dismissal in storage),
 *   so closing hides it until the user refreshes or returns to the homepage.
 * - Hides automatically when already installed in standalone mode or after appinstalled.
 * - Positioned bottom-left on desktop and stacked above Floating Live Voice Tutor on mobile.
 */
export function PWAInstallPrompt() {
  const location = useLocation();
  const { platform, isIOS, isInstalled, isPrompting, canPromptNative, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [noticeText, setNoticeText] = useState('');
  const exitTimerRef = useRef(null);

  const onHomePath = isPublicHomePath(location.pathname);

  const showPopup = shouldShowInstallPopup({
    pathname: location.pathname,
    isInstalled,
    dismissed,
  });

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  // Reset temporary dismissal when navigating away so returning to `/` shows the card again.
  useEffect(() => {
    if (!onHomePath) {
      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
      setDismissed(false);
      setShowInstructions(false);
      setNoticeText('');
      setExiting(false);
    }
  }, [onHomePath]);

  useEffect(() => {
    if (canPromptNative) {
      setShowInstructions(false);
      setNoticeText('');
    }
  }, [canPromptNative]);

  useEffect(() => {
    if (!showPopup) {
      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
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
    browser: platform?.browser || '',
    kind: platform?.kind || '',
  });

  function dismissCard() {
    if (exitTimerRef.current) return;
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      setDismissed(true);
      setExiting(false);
    }, 180);
  }

  async function handleInstallClick() {
    if (actionState.mode === 'guide') {
      setNoticeText('');
      setShowInstructions(true);
      return;
    }
    if (actionState.disabled) return;
    setNoticeText('');
    setShowInstructions(false);
    const result = await install();
    if (result.outcome === 'dismissed') {
      setNoticeText('Installation cancelled. Refresh the page or install from your browser menu anytime.');
    } else if (result.outcome === 'unsupported') {
      setShowInstructions(true);
    } else if (result.outcome === 'error') {
      setNoticeText('Unable to open the install prompt right now. You can also install from your browser menu.');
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
            Your English learning journey, always one tap away.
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
