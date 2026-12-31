import React, { useId } from 'react';
import { BookOpen, Headphones, Mic, PenTool, Sparkles, Type } from 'lucide-react';

const ORBIT_NODES = [
  { id: 'listen', label: 'Listening', Icon: Headphones, angle: 28, accent: '#635BFF' },
  { id: 'ai', label: 'AI Intelligence', Icon: Sparkles, angle: 88, accent: '#8B7CFF' },
  { id: 'speak', label: 'Speaking', Icon: Mic, angle: 148, accent: '#635BFF' },
  { id: 'vocab', label: 'Vocabulary', Icon: Type, angle: 208, accent: '#8B7CFF' },
  { id: 'read', label: 'Reading', Icon: BookOpen, angle: 268, accent: '#635BFF' },
  { id: 'write', label: 'Writing', Icon: PenTool, angle: 328, accent: '#8B7CFF' },
];

export function LearningOrbit({ staticMode = false }) {
  const uid = useId().replace(/:/g, '');
  const ringGradId = `ss-orbit-ring-${uid}`;

  return (
    <div
      className={`ss-orbit-layer${staticMode ? ' is-static' : ''}`}
      aria-hidden="true"
    >
      {/* Subtle orbital ring & glowing connection arcs between the skills */}
      <svg
        className="ss-orbit-svg"
        viewBox="0 0 360 360"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={ringGradId} x1="0" y1="0" x2="360" y2="360" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#635BFF" stopOpacity="0.45" />
            <stop offset="50%" stopColor="#8B7CFF" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#635BFF" stopOpacity="0.45" />
          </linearGradient>
        </defs>

        <circle
          cx="180"
          cy="180"
          r="152"
          stroke={`url(#${ringGradId})`}
          strokeWidth="1.25"
          strokeDasharray="6 8"
        />
        <circle
          cx="180"
          cy="180"
          r="122"
          stroke="#8B7CFF"
          strokeOpacity="0.14"
          strokeWidth="1"
        />

        {/* Delicate glowing connection nodes between skills */}
        <circle cx="180" cy="28" r="3" fill="#635BFF" fillOpacity="0.55" />
        <circle cx="312" cy="104" r="2.5" fill="#8B7CFF" fillOpacity="0.5" />
        <circle cx="312" cy="256" r="3" fill="#635BFF" fillOpacity="0.55" />
        <circle cx="180" cy="332" r="2.5" fill="#8B7CFF" fillOpacity="0.5" />
        <circle cx="48" cy="256" r="3" fill="#635BFF" fillOpacity="0.55" />
        <circle cx="48" cy="104" r="2.5" fill="#8B7CFF" fillOpacity="0.5" />
      </svg>

      {/* Slowly orbiting icon ring with upright counter-rotation */}
      <div className="ss-orbit-rotator">
        {ORBIT_NODES.map(({ id, Icon, angle, accent }) => (
          <div
            key={id}
            className="ss-orbit-arm"
            style={{ '--ss-angle': `${angle}deg` }}
          >
            <div className="ss-orbit-node-offset">
              <div className="ss-orbit-counter">
                <span className="ss-orbit-icon-tile" style={{ '--ss-node-accent': accent }}>
                  <Icon size={15} strokeWidth={2} />
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
