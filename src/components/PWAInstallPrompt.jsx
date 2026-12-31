import React, { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { WifiOff } from 'lucide-react';
import { BrandMark } from './BrandMark.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { usePWAInstall } from '../hooks/usePWAInstall.js';
import { getInstallActionState, shouldShowInstallPopup } from '../lib/pwaInstall.js';

/**
 * Compact one-click PWA install popup for eligible learners.
 * Triggers native browser installation directly via captured beforeinstallprompt,
 * closes on appinstalled/acceptance or Maybe Later (for the current page view only),
 * and never shows instructional tutorials, browser guides, or extra modals.
 */
export function PWAInstallPrompt() {
  const { user, profile, authReady, profileLoading } = useAuth();
  const location = useLocation();
  const { isIOS, isInstalled, isPrompting, canPromptNative, install } = usePWAInstall();
  const [closedForPageView, setClosedForPageView] = useState(false);

  const showPopup = shouldShowInstallPopup({
    authReady,
    profileLoading,
    user,
    profile,
    pathname: location.pathname,
    isInstalled,
    closedForPageView,
  });

  if (!showPopup) return null;

  const actionState = getInstallActionState({
    canPromptNative,
    isIOS,
    isPrompting,
  });

  async function handleInstallClick() {
    if (actionState.disabled) return;
    const result = await install();
    if (result.outcome === 'accepted' || result.outcome === 'dismissed') {
      setClosedForPageView(true);
    }
  }

  function handleMaybeLater() {
    setClosedForPageView(true);
  }

  return (
    <aside
      className="pwa-install-card no-print"
      role="dialog"
      aria-live="polite"
      aria-labelledby="pwa-install-title"
      aria-describedby="pwa-install-desc"
    >
      <div className="pwa-install-head">
        <div className="pwa-app-icon-wrap">
          <BrandMark size={38} />
        </div>
        <div className="pwa-install-copy">
          <h2 id="pwa-install-title" className="pwa-install-title">Install SpeakSphere AI</h2>
          <p id="pwa-install-desc" className="pwa-install-desc">
            Install SpeakSphere AI on your phone, tablet, or desktop for quick access directly from
            your home screen.
          </p>
        </div>
      </div>

      {actionState.unsupportedMessage && (
        <p className="pwa-install-status" role="status">
          {actionState.unsupportedMessage}
        </p>
      )}

      <div className="pwa-install-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleInstallClick}
          disabled={actionState.disabled}
        >
          {isPrompting ? 'Opening...' : 'Install App'}
        </button>
        <button type="button" className="btn btn-secondary btn-sm" onClick={handleMaybeLater}>
          Maybe Later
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
