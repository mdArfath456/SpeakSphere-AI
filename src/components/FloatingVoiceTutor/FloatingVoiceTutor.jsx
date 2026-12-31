import React, { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Mic, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { shouldShowFloatingVoiceTutor } from '../../lib/networkStatus.js';
import './FloatingVoiceTutor.css';

// In-memory page-session dismissal flag: persists across SPA navigation without
// writing to localStorage/sessionStorage/Firestore, and resets automatically on refresh.
let dismissedForPageSession = false;

/**
 * Floating Live Voice Tutor widget.
 * Strictly visible ONLY on the public homepage (`/`) for logged-out visitors
 * after Firebase auth initialization completes, unless dismissed for the current page session.
 * Navigates to `/ai/live-voice`, letting ProtectedRoute handle authentication without
 * auto-starting the microphone or bypassing login.
 */
export function FloatingVoiceTutor() {
  const { user, authReady, profileLoading } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [dismissed, setDismissed] = useState(() => dismissedForPageSession);

  const visible = shouldShowFloatingVoiceTutor({
    pathname: location.pathname,
    authReady,
    profileLoading,
    user,
    dismissed,
  });

  if (!visible) return null;

  const handleOpenVoiceTutor = () => {
    navigate('/ai/live-voice');
  };

  const handleDismiss = (event) => {
    event.preventDefault();
    event.stopPropagation();
    dismissedForPageSession = true;
    setDismissed(true);
  };

  return (
    <div
      className="floating-voice-tutor no-print"
      role="region"
      aria-label="Live Voice Tutor shortcut"
      data-testid="floating-live-voice-tutor"
    >
      <button
        type="button"
        className="fvt-main-btn"
        onClick={handleOpenVoiceTutor}
        aria-label="Live Voice Tutor — Natural two-way speaking practice"
      >
        <span className="fvt-orb-wrap" aria-hidden="true">
          <span className="fvt-orb-halo" />
          <span className="fvt-orb">
            <Mic size={18} strokeWidth={2.2} className="fvt-mic-icon" />
          </span>
          <span className="fvt-live-dot" />
        </span>

        <span className="fvt-copy">
          <span className="fvt-title-row">
            <span className="fvt-title">Live Voice Tutor</span>
          </span>
          <span className="fvt-subtitle">Natural two-way speaking practice</span>
        </span>
      </button>

      <button
        type="button"
        className="fvt-close-btn"
        onClick={handleDismiss}
        aria-label="Close Live Voice Tutor"
        title="Close"
        data-testid="floating-live-voice-tutor-close"
      >
        <X size={13} strokeWidth={2.4} aria-hidden="true" />
      </button>
    </div>
  );
}
