import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REVEAL_EXCLUDED_SELECTOR,
  REVEAL_SELECTOR,
  computeStaggerDelayMs,
  easeOutCubic,
  resolveRevealVariant,
  shouldResetRevealOnExit,
} from './scrollRevealConfig.js';

test('computeStaggerDelayMs increments cleanly and caps at maxMs', () => {
  assert.equal(computeStaggerDelayMs(0), 0);
  assert.equal(computeStaggerDelayMs(1), 55);
  assert.equal(computeStaggerDelayMs(4), 220);
  assert.equal(computeStaggerDelayMs(12), 330);
  assert.equal(computeStaggerDelayMs(-3), 0);
});

test('resolveRevealVariant respects explicit data-reveal and maps shared classes accurately', () => {
  assert.equal(resolveRevealVariant({ explicitVariant: 'fade-right', className: 'kpi-card' }), 'fade-right');
  assert.equal(resolveRevealVariant({ explicitVariant: 'invalid', className: 'kpi-card' }), 'scale');
  assert.equal(resolveRevealVariant({ className: 'hero-stage-wrap' }), 'image');
  assert.equal(resolveRevealVariant({ className: 'hero-copy' }), 'fade-left');
  assert.equal(resolveRevealVariant({ className: 'preview-panel' }), 'fade-right');
  assert.equal(resolveRevealVariant({ className: 'section-header' }), 'heading');
  assert.equal(resolveRevealVariant({ className: 'page-header' }), 'heading');
  assert.equal(resolveRevealVariant({ className: 'cta-band' }), 'section');
  assert.equal(resolveRevealVariant({ className: 'surface-card' }), 'fade-up');
});

test('shouldResetRevealOnExit avoids edge flicker while supporting bidirectional scroll replay', () => {
  assert.equal(shouldResetRevealOnExit({ top: 900, bottom: 1100, viewportHeight: 900 }), true);
  assert.equal(shouldResetRevealOnExit({ top: -400, bottom: -200, viewportHeight: 900 }), true);
  assert.equal(shouldResetRevealOnExit({ top: 750, bottom: 950, viewportHeight: 900 }), false);
  assert.equal(shouldResetRevealOnExit({ top: 100, bottom: 400, viewportHeight: 900 }), false);
});

test('reveal selectors cover core app sections and exclude floating widget, nav, and dialogs', () => {
  assert.match(REVEAL_SELECTOR, /\.hero-copy/);
  assert.match(REVEAL_SELECTOR, /\.kpi-card/);
  assert.match(REVEAL_SELECTOR, /\.ai-feature-card/);
  assert.match(REVEAL_SELECTOR, /\.surface-card/);
  assert.match(REVEAL_SELECTOR, /\.data-table-wrap/);
  assert.match(REVEAL_EXCLUDED_SELECTOR, /\.floating-voice-tutor/);
  assert.match(REVEAL_EXCLUDED_SELECTOR, /\.mobile-bottom-nav/);
  assert.match(REVEAL_EXCLUDED_SELECTOR, /\.app-sidebar/);
  assert.match(REVEAL_EXCLUDED_SELECTOR, /\[role="dialog"\]/);
});

test('easeOutCubic starts at 0, decelerates smoothly, and ends at 1', () => {
  assert.equal(easeOutCubic(0), 0);
  assert.ok(easeOutCubic(0.5) > 0.8);
  assert.equal(easeOutCubic(1), 1);
  assert.equal(easeOutCubic(-1), 0);
  assert.equal(easeOutCubic(2), 1);
});
