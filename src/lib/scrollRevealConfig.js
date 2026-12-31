/**
 * Pure configuration and classification helpers for SpeakSphere AI's
 * global Intersection Observer scroll-reveal system.
 */

export const REVEAL_SELECTOR = [
  '[data-reveal]',
  '.hero-copy',
  '.hero-stage-wrap',
  '.section-header',
  '.hero-metric-card',
  '.programme-card',
  '.ai-feature-card',
  '.preview-panel',
  '.cta-band',
  '.contact-card',
  '.page-header',
  '.dashboard-welcome-card',
  '.kpi-card',
  '.skill-card',
  '.surface-card',
  '.surface-card-soft',
  '.passport-section',
  '.passport-badge-card',
  '.mission-card',
  '.data-table-wrap',
  '.admin-quick-access',
  '.empty-state',
  '.live-transcript-card',
].join(', ');

export const REVEAL_EXCLUDED_SELECTOR = [
  '.floating-voice-tutor',
  '.app-sidebar',
  '.app-topbar',
  '.mobile-bottom-nav',
  '.admin-modal-backdrop',
  '.modal-backdrop',
  '.ss-loader-overlay',
  '.offline-fallback',
  '.live-stage-card',
  '[role="dialog"]',
  '[role="menu"]',
  '[data-no-reveal]',
].join(', ');

export const VALID_REVEAL_VARIANTS = Object.freeze([
  'fade-up',
  'fade-left',
  'fade-right',
  'scale',
  'image',
  'heading',
  'section',
]);

/**
 * Computes a gentle, capped stagger delay so sibling cards reveal progressively
 * without ever feeling sluggish on long grids.
 */
export function computeStaggerDelayMs(index = 0, stepMs = 55, maxMs = 330) {
  const safeIndex = Math.max(0, Math.floor(Number(index) || 0));
  const safeStep = Math.max(0, Number(stepMs) || 0);
  const safeMax = Math.max(0, Number(maxMs) || 0);
  return Math.min(safeMax, safeIndex * safeStep);
}

/**
 * Picks a cohesive reveal preset from explicit `data-reveal` or element class names.
 */
export function resolveRevealVariant({ explicitVariant = '', className = '' } = {}) {
  const cleanExplicit = String(explicitVariant || '').trim().toLowerCase();
  if (VALID_REVEAL_VARIANTS.includes(cleanExplicit)) {
    return cleanExplicit;
  }

  const cls = ` ${String(className || '')} `;
  if (cls.includes(' hero-stage-wrap ') || cls.includes(' media-frame ')) return 'image';
  if (cls.includes(' hero-copy ')) return 'fade-left';
  if (cls.includes(' preview-panel ')) return 'fade-right';
  if (cls.includes(' section-header ') || cls.includes(' page-header ')) return 'heading';
  if (
    cls.includes(' kpi-card ')
    || cls.includes(' skill-card ')
    || cls.includes(' ai-feature-card ')
    || cls.includes(' programme-card ')
    || cls.includes(' hero-metric-card ')
    || cls.includes(' passport-badge-card ')
    || cls.includes(' mission-card ')
  ) {
    return 'scale';
  }
  if (cls.includes(' cta-band ') || cls.includes(' passport-section ') || cls.includes(' dashboard-welcome-card ')) {
    return 'section';
  }
  return 'fade-up';
}

/**
 * Determines whether an element leaving the viewport should reset so scrolling
 * back into view replays smoothly without flickering near the edge.
 */
export function shouldResetRevealOnExit({ top = 0, bottom = 0, viewportHeight = 900 } = {}) {
  const vh = Math.max(1, Number(viewportHeight) || 900);
  const belowFoldMargin = vh * 0.92;
  const aboveFoldMargin = -vh * 0.15;
  return top > belowFoldMargin || bottom < aboveFoldMargin;
}

/**
 * Smooth ease-out cubic curve for optional numeric stat count-up highlights.
 */
export function easeOutCubic(t) {
  const clamped = Math.max(0, Math.min(1, Number(t) || 0));
  return 1 - ((1 - clamped) ** 3);
}
