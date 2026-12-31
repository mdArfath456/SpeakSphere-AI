import React, { useEffect, useState } from 'react';
import { SpeakSphereLoader } from '../loader/SpeakSphereLoader.jsx';
import { shouldShowOfflineFallback } from '../../lib/networkStatus.js';

/**
 * Full-screen animated offline fallback wrapper.
 * Reuses the existing SpeakSphereLoader Living Book animation so users see
 * one cohesive brand identity. Smoothly fades out once connectivity is restored
 * without unmounting underlying routes, auth state, or user progress.
 */
export function OfflineFallback({
  status,
  checking = false,
  onRetry,
}) {
  const shouldShow = shouldShowOfflineFallback(status);
  const [rendered, setRendered] = useState(shouldShow);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (shouldShow) {
      setRendered(true);
      setExiting(false);
      return undefined;
    }

    if (!rendered) return undefined;

    setExiting(true);
    const timer = window.setTimeout(() => {
      setRendered(false);
      setExiting(false);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [shouldShow, rendered]);

  if (!rendered) return null;

  return (
    <SpeakSphereLoader
      variant="offline"
      reconnecting={status === 'reconnecting'}
      checking={checking}
      onRetry={onRetry}
      exiting={exiting}
    />
  );
}
