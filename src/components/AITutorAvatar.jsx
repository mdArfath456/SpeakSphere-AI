import React from 'react';

const STATE_LABELS = {
  idle: 'Ready to chat',
  listening: 'Listening to you...',
  thinking: 'Thinking of your reply...',
  speaking: 'Speaking...',
  paused: 'Playback paused',
  loading: 'Preparing voice reply...',
};

const BAR_FACTORS = [0.45, 0.75, 1, 0.85, 1, 0.7, 0.4];

/**
 * Interactive vector AI tutor avatar synced to conversation state and live mic volume.
 * Clearly distinguishes vector animation from photorealistic 3D lip-sync SDKs.
 */
export function AITutorAvatar({ state = 'idle', audioLevel = 0, tutorName = 'Maya' }) {
  const safeLevel = Math.max(0, Math.min(1, Number(audioLevel) || 0));
  const ringScale = state === 'listening' ? 1 + safeLevel * 0.14 : 1;
  const outerRingScale = state === 'listening' ? 1 + safeLevel * 0.22 : 1;
  const stageStateClass =
    state === 'loading' ? 'is-thinking' : state === 'paused' ? 'is-idle' : `is-${state}`;

  return (
    <div className={`avatar-stage ${stageStateClass}`} role="region" aria-label={`${tutorName} AI tutor avatar`}>
      <div className="avatar-ring-wrap">
        <div
          className="avatar-acoustic-ring ring-outer"
          style={state === 'listening' ? { transform: `scale(${outerRingScale})` } : undefined}
          aria-hidden="true"
        />
        <div
          className="avatar-acoustic-ring"
          style={state === 'listening' ? { transform: `scale(${ringScale})` } : undefined}
          aria-hidden="true"
        />

        <div className="avatar-svg-frame">
          <svg
            className="avatar-svg"
            viewBox="0 0 200 200"
            xmlns="http://www.w3.org/2000/svg"
            role="img"
            aria-label={`${tutorName}, status: ${STATE_LABELS[state] || STATE_LABELS.idle}`}
          >
            <defs>
              <linearGradient id="ssBgGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#ede9fe" />
                <stop offset="55%" stopColor="#dbeafe" />
                <stop offset="100%" stopColor="#f5f3ff" />
              </linearGradient>
              <linearGradient id="ssShirtGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#635BFF" />
                <stop offset="100%" stopColor="#4338CA" />
              </linearGradient>
              <linearGradient id="ssSkinGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#f5cfb0" />
                <stop offset="100%" stopColor="#e6b08c" />
              </linearGradient>
              <linearGradient id="ssHairGrad" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#231b3a" />
                <stop offset="100%" stopColor="#3a2c5a" />
              </linearGradient>
            </defs>

            <rect width="200" height="200" fill="url(#ssBgGrad)" />
            <circle cx="100" cy="100" r="88" fill="#ffffff" fillOpacity="0.32" />

            {/* Shoulders & Blazer */}
            <path
              d="M34 202 C38 158 64 146 100 146 C136 146 162 158 166 202 Z"
              fill="url(#ssShirtGrad)"
            />
            <path d="M84 146 L100 176 L116 146 Z" fill="#ffffff" fillOpacity="0.92" />
            <path d="M82 146 L94 184 L68 172 Z" fill="#1e1b4b" />
            <path d="M118 146 L106 184 L132 172 Z" fill="#1e1b4b" />

            <g className="avatar-head-group">
              {/* Back Hair */}
              <path
                d="M52 96 C48 56 68 32 100 32 C132 32 152 56 148 96 L151 142 C143 149 135 152 126 150 L74 150 C65 152 57 149 49 142 Z"
                fill="url(#ssHairGrad)"
              />

              {/* Neck */}
              <rect x="86" y="130" width="28" height="26" rx="12" fill="#dfb08e" />

              {/* Ears */}
              <ellipse cx="62" cy="102" rx="7" ry="10" fill="#e6b08c" />
              <ellipse cx="138" cy="102" rx="7" ry="10" fill="#e6b08c" />
              <circle cx="62" cy="112" r="2.6" fill="#7c3aed" />
              <circle cx="138" cy="112" r="2.6" fill="#7c3aed" />

              {/* Face */}
              <path
                d="M64 88 C64 56 80 46 100 46 C120 46 136 56 136 88 C136 122 121 141 100 141 C79 141 64 122 64 88 Z"
                fill="url(#ssSkinGrad)"
              />

              {/* Soft Cheek Blush */}
              <ellipse cx="77" cy="112" rx="9" ry="5" fill="#e17b84" fillOpacity="0.22" />
              <ellipse cx="123" cy="112" rx="9" ry="5" fill="#e17b84" fillOpacity="0.22" />

              {/* Eyebrows */}
              <path
                className="avatar-brow-left"
                d="M73 84 Q81 79 90 83"
                stroke="#2b2042"
                strokeWidth="3.2"
                strokeLinecap="round"
                fill="none"
              />
              <path
                className="avatar-brow-right"
                d="M110 83 Q119 79 127 84"
                stroke="#2b2042"
                strokeWidth="3.2"
                strokeLinecap="round"
                fill="none"
              />

              {/* Eyes with subtle blink */}
              <g className="avatar-eyelid" style={{ transformOrigin: '82px 96px' }}>
                <ellipse cx="82" cy="96" rx="6.2" ry="6.8" fill="#ffffff" />
                <circle cx="82" cy="96" r="3.6" fill="#1e1b4b" />
                <circle cx="83.4" cy="94.4" r="1.3" fill="#ffffff" />
              </g>
              <g className="avatar-eyelid" style={{ transformOrigin: '118px 96px' }}>
                <ellipse cx="118" cy="96" rx="6.2" ry="6.8" fill="#ffffff" />
                <circle cx="118" cy="96" r="3.6" fill="#1e1b4b" />
                <circle cx="119.4" cy="94.4" r="1.3" fill="#ffffff" />
              </g>

              {/* Nose */}
              <path
                d="M100 96 Q97 109 99 113 Q101.5 115 104 113"
                stroke="#c78b68"
                strokeWidth="2.1"
                strokeLinecap="round"
                fill="none"
              />

              {/* Idle Smile */}
              <path
                className="avatar-mouth-idle"
                d="M88 124 Q100 133 112 124"
                stroke="#8f4148"
                strokeWidth="3.2"
                strokeLinecap="round"
                fill="none"
              />

              {/* Speaking Mouth (synced to real audio playback state) */}
              <g className="avatar-mouth-speaking">
                <ellipse cx="100" cy="126" rx="11" ry="6.5" fill="#7c2d3a" />
                <path d="M92 123 Q100 121 108 123" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" fill="none" />
                <ellipse cx="100" cy="129.5" rx="6" ry="2.6" fill="#d96b75" />
              </g>

              {/* Front Hair Sweep */}
              <path
                d="M59 86 C60 52 80 39 102 40 C124 41 140 54 141 84 C132 68 118 58 100 57 C83 56 69 66 59 86 Z"
                fill="url(#ssHairGrad)"
              />
              <path
                d="M72 48 Q95 62 128 50"
                stroke="#584880"
                strokeWidth="2.2"
                strokeOpacity="0.45"
                fill="none"
              />
            </g>
          </svg>
        </div>
      </div>

      {/* Acoustic bars (live mic amplitude while listening, animated while speaking) */}
      {state === 'thinking' || state === 'loading' ? (
        <div className="avatar-thinking-dots" aria-hidden="true">
          <span className="avatar-dot" />
          <span className="avatar-dot" />
          <span className="avatar-dot" />
        </div>
      ) : (
        <div className="avatar-wave-bars" aria-hidden="true">
          {BAR_FACTORS.map((factor, idx) => (
            <span
              key={idx}
              className="avatar-wave-bar"
              style={
                state === 'listening'
                  ? { height: `${Math.max(6, Math.round(6 + safeLevel * 22 * factor))}px` }
                  : undefined
              }
            />
          ))}
        </div>
      )}

      <div className="avatar-caption">
        <div className="avatar-name">{tutorName} · AI English Tutor</div>
        <div className="avatar-state-label" aria-live="polite">
          {STATE_LABELS[state] || STATE_LABELS.idle}
        </div>
      </div>

      <p className="avatar-honest-note">
        Animated vector tutor synced to live audio playback and microphone volume. Photorealistic 3D lip-sync requires an external facial-animation SDK.
      </p>
    </div>
  );
}
