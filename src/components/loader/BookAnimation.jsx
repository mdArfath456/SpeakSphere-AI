import React, { useId } from 'react';

const KNOWLEDGE_PARTICLES = [
  { id: 'p1', left: '42%', delay: '0.2s', duration: '3.6s', size: 5, drift: '-14px' },
  { id: 'p2', left: '47%', delay: '0.9s', duration: '4.1s', size: 4, drift: '-6px' },
  { id: 'p3', left: '51%', delay: '0.5s', duration: '3.4s', size: 6, drift: '8px' },
  { id: 'p4', left: '56%', delay: '1.5s', duration: '3.9s', size: 4, drift: '16px' },
  { id: 'p5', left: '49%', delay: '2.2s', duration: '4.3s', size: 5, drift: '-10px' },
  { id: 'p6', left: '54%', delay: '2.7s', duration: '3.7s', size: 3.5, drift: '12px' },
  { id: 'p7', left: '45%', delay: '1.9s', duration: '4.5s', size: 3.5, drift: '-18px' },
];

const LEFT_WAVE_BARS = [
  { id: 'lw1', delay: '0.0s', min: 10, max: 24 },
  { id: 'lw2', delay: '0.18s', min: 14, max: 36 },
  { id: 'lw3', delay: '0.36s', min: 12, max: 30 },
  { id: 'lw4', delay: '0.52s', min: 8, max: 20 },
];

const RIGHT_WAVE_BARS = [
  { id: 'rw1', delay: '0.12s', min: 8, max: 20 },
  { id: 'rw2', delay: '0.3s', min: 12, max: 30 },
  { id: 'rw3', delay: '0.48s', min: 14, max: 36 },
  { id: 'rw4', delay: '0.24s', min: 10, max: 24 },
];

export function BookAnimation({
  size = 'full',
  showSoundWaves = true,
  showParticles = true,
  staticMode = false,
}) {
  const uid = useId().replace(/:/g, '');
  const coverGradId = `ss-cover-${uid}`;
  const coverDeepGradId = `ss-cover-deep-${uid}`;
  const pageLeftGradId = `ss-page-l-${uid}`;
  const pageRightGradId = `ss-page-r-${uid}`;
  const spineGlowId = `ss-spine-glow-${uid}`;
  const lightBeamId = `ss-beam-${uid}`;

  return (
    <div
      className={`ss-book-stage is-size-${size}${staticMode ? ' is-static' : ''}`}
      aria-hidden="true"
    >
      {/* Soft radial purple/lavender glow emerging behind the book */}
      <div className="ss-book-aura" />

      {/* Grounding layered shadow beneath the floating book */}
      <div className="ss-book-shadow" />

      {/* Left Sound Wave Bars */}
      {showSoundWaves && (
        <div className="ss-soundwaves ss-soundwaves-left">
          {LEFT_WAVE_BARS.map((bar) => (
            <span
              key={bar.id}
              className="ss-wave-bar"
              style={{
                '--ss-wave-delay': bar.delay,
                '--ss-wave-min': `${bar.min}px`,
                '--ss-wave-max': `${bar.max}px`,
              }}
            />
          ))}
        </div>
      )}

      {/* Right Sound Wave Bars */}
      {showSoundWaves && (
        <div className="ss-soundwaves ss-soundwaves-right">
          {RIGHT_WAVE_BARS.map((bar) => (
            <span
              key={bar.id}
              className="ss-wave-bar"
              style={{
                '--ss-wave-delay': bar.delay,
                '--ss-wave-min': `${bar.min}px`,
                '--ss-wave-max': `${bar.max}px`,
              }}
            />
          ))}
        </div>
      )}

      {/* Rising knowledge particles emerging from the pages */}
      {showParticles && (
        <div className="ss-book-particles">
          {KNOWLEDGE_PARTICLES.map((p) => (
            <span
              key={p.id}
              className="ss-knowledge-particle"
              style={{
                left: p.left,
                width: `${p.size}px`,
                height: `${p.size}px`,
                '--ss-p-delay': p.delay,
                '--ss-p-dur': p.duration,
                '--ss-p-drift': p.drift,
              }}
            />
          ))}
        </div>
      )}

      {/* 3D Living Book Assembly */}
      <div className="ss-book-float">
        <div className="ss-book-3d">
          {/* Luminous core beam rising softly from the spine */}
          <div className="ss-spine-beam" />

          {/* Back / Base Cover & Curved Pages SVG */}
          <svg
            className="ss-book-base-svg"
            viewBox="0 0 240 160"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id={coverGradId} x1="20" y1="30" x2="220" y2="145" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#635BFF" />
                <stop offset="55%" stopColor="#7C6CFF" />
                <stop offset="100%" stopColor="#8B7CFF" />
              </linearGradient>
              <linearGradient id={coverDeepGradId} x1="120" y1="28" x2="120" y2="148" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#4F46E5" />
                <stop offset="100%" stopColor="#3B35B8" />
              </linearGradient>
              <linearGradient id={pageLeftGradId} x1="34" y1="80" x2="120" y2="80" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F5F7FF" />
                <stop offset="68%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#E6E4FF" />
              </linearGradient>
              <linearGradient id={pageRightGradId} x1="120" y1="80" x2="206" y2="80" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#E6E4FF" />
                <stop offset="32%" stopColor="#FFFFFF" />
                <stop offset="100%" stopColor="#F5F7FF" />
              </linearGradient>
              <radialGradient id={spineGlowId} cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#8B7CFF" stopOpacity="0.65" />
                <stop offset="100%" stopColor="#635BFF" stopOpacity="0" />
              </radialGradient>
              <linearGradient id={lightBeamId} x1="120" y1="112" x2="120" y2="14" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#8B7CFF" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#8B7CFF" stopOpacity="0" />
              </linearGradient>
            </defs>

            {/* Soft upward light wedge from inside the open book */}
            <path
              className="ss-book-light-cone"
              d="M90 112L58 18H182L150 112H90Z"
              fill={`url(#${lightBeamId})`}
            />

            {/* Thick Hardcover Boards (left & right with spine bridge) */}
            <path
              d="M18 46C18 41.5817 21.5817 38 26 38H107C112 38 117 40.5 120 44C123 40.5 128 38 133 38H214C218.418 38 222 41.5817 222 46V128C222 132.418 218.418 136 214 136H132C127 136 123 139 120 142C117 139 113 136 108 136H26C21.5817 136 18 132.418 18 128V46Z"
              fill={`url(#${coverGradId})`}
            />

            {/* Bottom edge cover depth / thickness */}
            <path
              d="M18 124V128C18 132.418 21.5817 136 26 136H108C113 136 117 139 120 142C123 139 127 136 132 136H214C218.418 136 222 132.418 222 128V124C222 128.418 218.418 132 214 132H132C127 132 123 134.5 120 137.5C117 134.5 113 132 108 132H26C21.5817 132 18 128.418 18 124Z"
              fill={`url(#${coverDeepGradId})`}
            />

            {/* Stacked side paper edges (gives 3D page-block depth) */}
            <path
              d="M25 122C25 126.5 29 128.5 34 128.5H107C112.5 128.5 117 131 120 134C123 131 127.5 128.5 133 128.5H206C211 128.5 215 126.5 215 122V50C215 47 213 45 210 44.5H30C27 45 25 47 25 50V122Z"
              fill="#E8EDF7"
              stroke="#D2D9EC"
              strokeWidth="1"
            />
            <path d="M27 123C55 120.5 92 121 120 129C148 121 185 120.5 213 123" stroke="#CBD5E1" strokeWidth="1" />
            <path d="M29 126C56 123.5 92 124 120 131.5C148 124 184 123.5 211 126" stroke="#D5DCE8" strokeWidth="1" />

            {/* Left Open Page */}
            <path
              d="M32 39.5C57 35 94 37.5 120 49V124.5C94 113.5 57 111.5 32 117.5V39.5Z"
              fill={`url(#${pageLeftGradId})`}
              stroke="#DDE3F2"
              strokeWidth="1"
            />

            {/* Right Open Page */}
            <path
              d="M208 39.5C183 35 146 37.5 120 49V124.5C146 113.5 183 111.5 208 117.5V39.5Z"
              fill={`url(#${pageRightGradId})`}
              stroke="#DDE3F2"
              strokeWidth="1"
            />

            {/* Printed page text lines (left) */}
            <g className="ss-page-lines" opacity="0.72">
              <path d="M46 56C66 53.5 87 55 104 60" stroke="#C7D2FE" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M46 67C66 64.5 87 66 106 71" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M46 78C65 75.5 84 77 102 81.5" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M46 89C64 86.5 82 88 99 92" stroke="#C7D2FE" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M46 100C61 98 76 99 92 102" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
            </g>

            {/* Printed page text lines (right) */}
            <g className="ss-page-lines" opacity="0.72">
              <path d="M136 60C153 55 174 53.5 194 56" stroke="#C7D2FE" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M134 71C153 66 174 64.5 194 67" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M138 81.5C156 77 175 75.5 194 78" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M141 92C158 88 176 86.5 194 89" stroke="#C7D2FE" strokeWidth="2.2" strokeLinecap="round" />
              <path d="M148 102C164 99 179 98 194 100" stroke="#E2E8F0" strokeWidth="2.2" strokeLinecap="round" />
            </g>

            {/* Center glowing crease ellipse */}
            <ellipse cx="120" cy="88" rx="14" ry="38" fill={`url(#${spineGlowId})`} />

            {/* Crisp spine center seam */}
            <path d="M120 49V126" stroke="#8B7CFF" strokeWidth="1.6" strokeLinecap="round" opacity="0.6" />

            {/* Bookmark ribbon peeking from the spine */}
            <path
              d="M120 123L116 149L120 145.5L124 149L120 123Z"
              fill="#635BFF"
              className="ss-book-ribbon"
            />
          </svg>

          {/* Realistic 3D CSS flipping pages emerging from the center crease */}
          {!staticMode && (
            <div className="ss-flip-pages-layer">
              <div className="ss-flip-page ss-flip-page-1">
                <span className="ss-flip-line" />
                <span className="ss-flip-line is-short" />
                <span className="ss-flip-line" />
              </div>
              <div className="ss-flip-page ss-flip-page-2">
                <span className="ss-flip-line is-accent" />
                <span className="ss-flip-line" />
                <span className="ss-flip-line is-short" />
              </div>
              <div className="ss-flip-page ss-flip-page-3">
                <span className="ss-flip-line" />
                <span className="ss-flip-line is-short" />
                <span className="ss-flip-line is-accent" />
              </div>
            </div>
          )}

          {/* Subtle hinged opening cover flaps (play smoothly on mount) */}
          {!staticMode && (
            <div className="ss-cover-flap-layer">
              <div className="ss-cover-flap ss-cover-flap-left" />
              <div className="ss-cover-flap ss-cover-flap-right" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
