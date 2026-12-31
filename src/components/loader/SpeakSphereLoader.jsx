import React, { useEffect, useState } from 'react';
import { RefreshCw, WifiOff } from 'lucide-react';
import { BrandMark } from '../BrandMark.jsx';
import { BookAnimation } from './BookAnimation.jsx';
import { LearningOrbit } from './LearningOrbit.jsx';
import { FloatingLearningElements } from './FloatingLearningElements.jsx';
import './SpeakSphereLoader.css';

export const LOADING_MESSAGES = [
  'Preparing your learning journey...',
  'Loading your learning dashboard...',
  'Organizing your lessons...',
  'Preparing your AI learning tools...',
  'Connecting your learning experience...',
  'Almost ready to learn!',
];

export const MOTIVATION_MESSAGES = [
  'Every word brings you closer to fluency.',
  'Practice today. Speak confidently tomorrow.',
  'Small steps create great progress.',
  'Learn something new every day.',
  'Your voice, your journey, your growth.',
];

export const OFFLINE_MESSAGES = [
  'Checking your connection...',
  'Waiting for internet access...',
  'Preparing to reconnect...',
  'Your learning journey will resume shortly...',
];

function MiniBookMark({ staticMode = false }) {
  return (
    <span
      className={`ss-mini-book${staticMode ? ' is-static' : ''}`}
      aria-hidden="true"
    >
      <svg
        className="ss-mini-book-svg"
        viewBox="0 0 24 18"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M2 3.5C5.2 2.2 8.8 2.6 12 4.8C15.2 2.6 18.8 2.2 22 3.5V14.5C18.8 13.2 15.2 13.6 12 15.8C8.8 13.6 5.2 13.2 2 14.5V3.5Z"
          fill="#F0EFFF"
          stroke="#635BFF"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          className="ss-mini-page"
          d="M12 4.8V15.5"
          stroke="#635BFF"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </span>
  );
}

/**
 * Signature SpeakSphere AI Loader
 * Variants:
 * - "fullscreen": Complete Living Book + AI Learning Orbit + floating vocab & rotating messages
 * - "offline":    Reuses the exact fullscreen Living Book scene for offline & reconnecting fallback
 * - "dashboard":  Compact centered Living Book with gentle sound waves for dashboard data loading
 * - "module":     Compact themed book animation for AI Labs & LSRW modules
 * - "inline":     Lightweight mini animated book for small lists/actions
 */
export function SpeakSphereLoader({
  variant = 'fullscreen',
  message,
  subtitle,
  exiting = false,
  staticMode = false,
  minHeight,
  reconnecting = false,
  checking = false,
  onRetry,
  className = '',
}) {
  const isOffline = variant === 'offline';
  const isFull = variant === 'fullscreen';
  const hasRotatingStage = isFull || isOffline;
  const activeMessages = isOffline ? OFFLINE_MESSAGES : LOADING_MESSAGES;
  const [msgIndex, setMsgIndex] = useState(0);
  const [msgFading, setMsgFading] = useState(false);
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [quoteFading, setQuoteFading] = useState(false);

  useEffect(() => {
    setMsgIndex(0);
    setMsgFading(false);
  }, [isOffline]);

  useEffect(() => {
    if (!hasRotatingStage || staticMode || exiting || message || (isOffline && reconnecting)) {
      return undefined;
    }

    let msgTimeoutId = null;
    const msgInterval = window.setInterval(() => {
      setMsgFading(true);
      msgTimeoutId = window.setTimeout(() => {
        setMsgIndex((prev) => (prev + 1) % activeMessages.length);
        setMsgFading(false);
      }, 260);
    }, isOffline ? 2900 : 2600);

    return () => {
      window.clearInterval(msgInterval);
      if (msgTimeoutId) window.clearTimeout(msgTimeoutId);
    };
  }, [hasRotatingStage, staticMode, exiting, message, isOffline, reconnecting, activeMessages.length]);

  useEffect(() => {
    if (!isFull || staticMode || exiting) return undefined;

    let quoteTimeoutId = null;
    const quoteInterval = window.setInterval(() => {
      setQuoteFading(true);
      quoteTimeoutId = window.setTimeout(() => {
        setQuoteIndex((prev) => (prev + 1) % MOTIVATION_MESSAGES.length);
        setQuoteFading(false);
      }, 300);
    }, 3800);

    return () => {
      window.clearInterval(quoteInterval);
      if (quoteTimeoutId) window.clearTimeout(quoteTimeoutId);
    };
  }, [isFull, staticMode, exiting]);

  if (variant === 'inline') {
    const label = message || 'Loading...';
    return (
      <div
        className={`ss-loader-inline ${className}`.trim()}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <MiniBookMark staticMode={staticMode} />
        <span>{label}</span>
      </div>
    );
  }

  if (variant === 'dashboard') {
    return (
      <div
        className={`ss-loader-dashboard ${className}`.trim()}
        style={minHeight ? { minHeight } : undefined}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <BookAnimation
          size="dashboard"
          showSoundWaves
          showParticles={false}
          staticMode={staticMode}
        />
        <p className="ss-loader-compact-title">{message || 'Loading your learning dashboard...'}</p>
        {subtitle && <p className="ss-loader-compact-sub">{subtitle}</p>}
      </div>
    );
  }

  if (variant === 'module') {
    return (
      <div
        className={`ss-loader-module ${className}`.trim()}
        style={minHeight ? { minHeight } : undefined}
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <BookAnimation
          size="module"
          showSoundWaves
          showParticles
          staticMode={staticMode}
        />
        <p className="ss-loader-compact-title">{message || 'Preparing your AI learning tools...'}</p>
        {subtitle && <p className="ss-loader-compact-sub">{subtitle}</p>}
      </div>
    );
  }

  const activeMessage = isOffline && reconnecting
    ? 'Reconnecting...'
    : (message || activeMessages[msgIndex % activeMessages.length]);
  const activeQuote = MOTIVATION_MESSAGES[quoteIndex];

  return (
    <main
      className={`ss-loader-fullscreen${isOffline ? ' is-offline' : ''}${isOffline && reconnecting ? ' is-reconnecting' : ''}${exiting ? ' is-exiting' : ''} ${className}`.trim()}
      role={isOffline ? 'alertdialog' : 'status'}
      aria-live={isOffline ? 'assertive' : 'polite'}
      aria-modal={isOffline ? 'true' : undefined}
      aria-busy={isOffline ? (reconnecting || checking) : !exiting}
      aria-label={isOffline
        ? 'SpeakSphere AI — Your Learning Journey Is Paused'
        : 'SpeakSphere AI — Your Learning Journey Is Loading'}
      data-testid={isOffline ? 'offline-fallback-screen' : 'app-loading-screen'}
    >
      <div className="ss-loader-inner">
        <div className="ss-loader-hero-stage">
          <LearningOrbit staticMode={staticMode} />
          <BookAnimation
            size="full"
            showSoundWaves
            showParticles
            staticMode={staticMode}
          />
          <FloatingLearningElements staticMode={staticMode} />
        </div>

        <div className="ss-loader-copy">
          <div className="ss-loader-brand">
            <BrandMark size={30} />
            <span>SpeakSphere AI</span>
          </div>

          {isOffline ? (
            <>
              <span className={`ss-offline-badge${reconnecting ? ' is-reconnecting' : ''}`}>
                <span className="ss-offline-dot" aria-hidden="true" />
                <WifiOff size={13} aria-hidden="true" />
                <span>{reconnecting ? 'RECONNECTING' : 'OFFLINE MODE'}</span>
              </span>

              <h1 className="ss-loader-tagline">Your Learning Journey Is Paused</h1>

              <p className="ss-offline-body">
                Your internet connection is unavailable. We&apos;re waiting for you to reconnect.
              </p>

              <p className="ss-offline-waiting">
                <span className="ss-offline-circular-spinner" aria-hidden="true" />
                <span>{reconnecting ? 'Restoring your learning experience...' : 'Waiting for internet connection...'}</span>
              </p>

              <div className="ss-loader-underline" aria-hidden="true">
                <span className="ss-loader-underline-bar" />
              </div>

              <p className={`ss-loader-status-text${msgFading ? ' is-fading' : ''}`}>
                {activeMessage}
              </p>

              {onRetry && (
                <div className="ss-offline-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm ss-offline-retry-btn"
                    onClick={onRetry}
                    disabled={checking || reconnecting}
                  >
                    <RefreshCw
                      size={15}
                      className={checking || reconnecting ? 'ss-offline-spin' : undefined}
                      aria-hidden="true"
                    />
                    <span>{checking || reconnecting ? 'Reconnecting...' : 'Retry Connection'}</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <h1 className="ss-loader-tagline">Your Learning Journey Is Loading</h1>

              <div className="ss-loader-underline" aria-hidden="true">
                <span className="ss-loader-underline-bar" />
              </div>

              <p className={`ss-loader-status-text${msgFading ? ' is-fading' : ''}`}>
                {activeMessage}
              </p>

              <p className={`ss-loader-motivation${quoteFading ? ' is-fading' : ''}`}>
                {activeQuote}
              </p>
            </>
          )}
        </div>
      </div>
    </main>
  );
}

/**
 * Branded error / recovery screen sharing the static Living Book identity.
 */
export function SpeakSphereErrorScreen({ error, onRetry, onLogout }) {
  return (
    <main className="ss-loader-fullscreen" role="alert">
      <div className="ss-loader-error-card">
        <BookAnimation
          size="dashboard"
          showSoundWaves={false}
          showParticles={false}
          staticMode
        />
        <div className="ss-loader-brand" style={{ fontSize: '1.12rem' }}>
          <BrandMark size={24} />
          <span>SpeakSphere AI</span>
        </div>
        <h1 className="ss-loader-error-title">Could not load your account</h1>
        <p className="ss-loader-error-desc">
          {error || 'We could not load your profile right now. Please check your connection and try again.'}
        </p>
        <div className="ss-loader-error-actions">
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetry}>
            Retry
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </div>
    </main>
  );
}
