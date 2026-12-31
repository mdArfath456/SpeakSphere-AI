import React from 'react';

const BAR_WEIGHTS = [0.42, 0.7, 0.96, 1, 0.88, 0.66, 0.4];

const STATE_COPY = {
  idle: {
    title: 'Ready for a live conversation',
    sub: 'Tap Start Conversation once and speak naturally — no Stop button needed.',
  },
  connecting: {
    title: 'Connecting to AI Tutor...',
    sub: 'Opening a secure real-time Gemini Live voice stream.',
  },
  connected: {
    title: 'Connected',
    sub: 'Ready — just start speaking naturally.',
  },
  reconnecting: {
    title: 'Reconnecting...',
    sub: 'Restoring your live voice connection with context.',
  },
  listening: {
    title: 'Listening...',
    sub: 'Speak naturally anytime. Maya responds automatically when you pause.',
  },
  processing: {
    title: 'Thinking...',
    sub: 'Understanding your message in context.',
  },
  speaking: {
    title: 'AI Speaking',
    sub: 'Start talking anytime to interrupt naturally.',
  },
  interrupted: {
    title: 'Go ahead — listening',
    sub: 'Paused immediately so you can speak.',
  },
  session_expired: {
    title: 'Session Expired',
    sub: 'Click Retry Connection to resume right where you left off.',
  },
  auth_failed: {
    title: 'Authentication Failed',
    sub: 'Check your sign-in status or Voice API key permissions.',
  },
  quota_exceeded: {
    title: 'Quota Exceeded',
    sub: 'Voice API rate limit reached. Wait a moment before retrying.',
  },
  connection_lost: {
    title: 'Connection Lost',
    sub: 'Network interrupted. Click Retry Connection to resume.',
  },
  error: {
    title: 'Connection paused',
    sub: 'Review the message beside the transcript and retry when ready.',
  },
};

/**
 * Central audio-reactive orb driven by REAL microphone RMS levels (when listening)
 * and REAL 24kHz Gemini output AnalyserNode levels (when AI is speaking).
 */
export function LiveVoiceOrb({ state = 'idle', micLevel = 0, aiLevel = 0 }) {
  const activeLevel = state === 'speaking'
    ? Math.max(0, Math.min(1, Number(aiLevel) || 0))
    : state === 'listening'
      ? Math.max(0, Math.min(1, Number(micLevel) || 0))
      : 0;

  const coreScale = 1 + activeLevel * 0.14;
  const ringScale = 1 + activeLevel * 0.28;
  const haloScale = 1 + activeLevel * 0.36;
  const copy = STATE_COPY[state] || STATE_COPY.idle;

  return (
    <div className={`voice-orb-stage is-${state}`} role="status" aria-live="polite">
      <div className="voice-orb-container">
        <div
          className="voice-orb-halo"
          style={activeLevel > 0 ? { transform: `scale(${haloScale})`, opacity: 0.65 + activeLevel * 0.35 } : undefined}
          aria-hidden="true"
        />
        <div
          className="voice-orb-ring"
          style={activeLevel > 0 ? { transform: `scale(${ringScale})` } : undefined}
          aria-hidden="true"
        />
        <div
          className="voice-orb-core"
          style={activeLevel > 0 ? { transform: `scale(${coreScale})` } : undefined}
        >
          <div className="orb-waveform" aria-hidden="true">
            {BAR_WEIGHTS.map((weight, idx) => {
              const barHeight = activeLevel > 0.01
                ? Math.max(8, Math.round(8 + activeLevel * 38 * weight))
                : state === 'processing'
                  ? 12 + (idx % 2) * 8
                  : 10;
              return (
                <span
                  key={idx}
                  className="orb-bar"
                  style={{ height: `${barHeight}px` }}
                />
              );
            })}
          </div>
        </div>
      </div>

      <div>
        <div className="orb-state-title">{copy.title}</div>
        <div className="orb-state-sub">{copy.sub}</div>
      </div>
    </div>
  );
}
