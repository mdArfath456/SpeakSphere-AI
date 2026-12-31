import React from 'react';
import { createRoot } from 'react-dom/client';
import './styles/tokens.css';
import './styles/global.css';
import './styles/landing.css';
import './styles/auth.css';
import './styles/layout.css';
import './styles/dashboards.css';
import './styles/modules.css';
import './styles/voiceAvatar.css';
import './styles/dynamicQuestions.css';
import './styles/phase4.css';
import './styles/phase5.css';
import './styles/live-voice.css';
import './styles/storyworld.css';
import './styles/pwa.css';
import './styles/scrollReveal.css';
import App from './App.jsx';
import { ERROR_CATEGORIES, logAppError } from './lib/errorHandler.js';

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event?.reason;
    const msg = String(reason?.message || reason || '');
    // Ignore benign popup cancellation rejections if any bubble up
    if (reason?.code === 'auth/popup-closed-by-user' || reason?.code === 'auth/cancelled-popup-request') {
      return;
    }
    if (msg.includes('ResizeObserver loop')) {
      return;
    }
    logAppError({
      error: reason instanceof Error ? reason : new Error(msg || 'Unhandled promise rejection'),
      category: ERROR_CATEGORIES.FRONTEND,
      feature: 'unhandled-rejection',
    });
  });

  window.addEventListener('error', (event) => {
    const msg = String(event?.message || '');
    if (!event?.error && !msg) return;
    if (msg.includes('ResizeObserver loop')) return;
    logAppError({
      error: event?.error || new Error(msg),
      category: ERROR_CATEGORIES.FRONTEND,
      feature: 'window-error',
      context: {
        filename: String(event?.filename || '').split('/').pop() || '',
        line: event?.lineno || 0,
      },
    });
  });
}

if ('serviceWorker' in navigator && typeof window !== 'undefined') {
  const registerServiceWorker = () => {
    navigator.serviceWorker
      .register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then((registration) => {
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              installing.postMessage({ type: 'SKIP_WAITING' });
            }
          });
        });
      })
      .catch(() => {
        // Service worker registration skipped when unavailable
      });
  };

  if (document.readyState === 'complete') {
    registerServiceWorker();
  } else {
    window.addEventListener('load', registerServiceWorker, { once: true });
  }
}

createRoot(document.getElementById('root')).render(<App />);
