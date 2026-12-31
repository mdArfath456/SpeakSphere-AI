import React from 'react';

export function BrandMark({ size = 28, inverted = false }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="brand-mark-svg"
      aria-hidden="true"
    >
      {!inverted && (
        <defs>
          <linearGradient id="speaksphere-mark-grad" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#635BFF" />
            <stop offset="100%" stopColor="#8B7CFF" />
          </linearGradient>
        </defs>
      )}
      <rect
        width="32"
        height="32"
        rx="9"
        fill={inverted ? '#FFFFFF' : 'url(#speaksphere-mark-grad)'}
      />
      <rect x="9" y="13" width="2.6" height="6" rx="1.3" fill={inverted ? '#635BFF' : '#FFFFFF'} />
      <rect x="13.2" y="9" width="2.6" height="14" rx="1.3" fill={inverted ? '#635BFF' : '#FFFFFF'} />
      <rect x="17.4" y="11" width="2.6" height="10" rx="1.3" fill={inverted ? '#635BFF' : '#FFFFFF'} />
      <rect x="21.6" y="14" width="2.4" height="4" rx="1.2" fill={inverted ? '#635BFF' : '#FFFFFF'} fillOpacity={inverted ? '0.85' : '0.88'} />
    </svg>
  );
}
