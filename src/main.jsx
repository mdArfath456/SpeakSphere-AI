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
