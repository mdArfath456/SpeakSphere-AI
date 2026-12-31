import React, { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  REVEAL_EXCLUDED_SELECTOR,
  REVEAL_SELECTOR,
  computeStaggerDelayMs,
  easeOutCubic,
  resolveRevealVariant,
  shouldResetRevealOnExit,
} from '../../lib/scrollRevealConfig.js';

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Single global Intersection Observer controller mounted once inside BrowserRouter.
 * Automatically adds subtle, bidirectional, staggered scroll-reveal animations
 * across every route (homepage, dashboards, LSRW modules, AI labs, Passport, Admin)
 * while excluding fixed widgets, navigation chrome, dialogs, and active voice stages.
 */
export function ScrollRevealObserver() {
  const { pathname } = useLocation();

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    if (typeof window.IntersectionObserver !== 'function') return undefined;
    if (prefersReducedMotion()) return undefined;

    const observed = new WeakSet();
    let rafId = 0;

    const observer = new window.IntersectionObserver(
      (entries) => {
        const vh = window.innerHeight || 900;
        for (const entry of entries) {
          const el = entry.target;
          if (entry.isIntersecting) {
            el.classList.add('sr-visible');
          } else if (
            shouldResetRevealOnExit({
              top: entry.boundingClientRect.top,
              bottom: entry.boundingClientRect.bottom,
              viewportHeight: vh,
            })
          ) {
            el.classList.remove('sr-visible');
          }
        }
      },
      {
        threshold: 0.14,
        rootMargin: '0px 0px -28px 0px',
      },
    );

    const scanAndAttach = () => {
      const candidates = document.querySelectorAll(REVEAL_SELECTOR);
      const siblingCounters = new Map();
      const vh = window.innerHeight || 900;

      for (const el of candidates) {
        if (observed.has(el)) continue;
        if (el.matches(REVEAL_EXCLUDED_SELECTOR) || el.closest(REVEAL_EXCLUDED_SELECTOR)) {
          continue;
        }
        // Avoid double-animating a reveal card nested directly inside another animated card
        // except explicit [data-reveal] items.
        if (!el.hasAttribute('data-reveal')) {
          const parentReveal = el.parentElement?.closest('.sr-ready');
          if (parentReveal && !parentReveal.classList.contains('passport-section')) {
            continue;
          }
        }

        const variant = resolveRevealVariant({
          explicitVariant: el.getAttribute('data-reveal') || '',
          className: el.className,
        });

        const parent = el.parentElement;
        const siblingIndex = parent ? (siblingCounters.get(parent) || 0) : 0;
        if (parent) {
          siblingCounters.set(parent, siblingIndex + 1);
        }

        const delayMs = el.hasAttribute('data-reveal-delay')
          ? Math.max(0, Number(el.getAttribute('data-reveal-delay')) || 0)
          : computeStaggerDelayMs(siblingIndex, 55, 330);

        el.classList.add('sr-ready', `sr-${variant}`);
        el.style.setProperty('--sr-delay', `${delayMs}ms`);

        // Immediately show above-the-fold / already-visible elements with zero lag
        const rect = el.getBoundingClientRect();
        if (rect.top < vh * 0.96 && rect.bottom > 0) {
          el.classList.add('sr-visible');
        }

        observed.add(el);
        observer.observe(el);
      }
    };

    // Initial scan after current paint
    rafId = window.requestAnimationFrame(scanAndAttach);

    // Watch for async Firestore/AI content inserted after initial route render
    const mutationObserver = new window.MutationObserver(() => {
      if (rafId) window.cancelAnimationFrame(rafId);
      rafId = window.requestAnimationFrame(scanAndAttach);
    });
    mutationObserver.observe(document.body, { childList: true, subtree: true });

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      mutationObserver.disconnect();
      observer.disconnect();
    };
  }, [pathname]);

  return null;
}

/**
 * Optional explicit wrapper component for custom sections or cards.
 */
export function ScrollReveal({
  as: Tag = 'div',
  variant = 'fade-up',
  delay = 0,
  className = '',
  children,
  ...rest
}) {
  return (
    <Tag
      data-reveal={variant}
      data-reveal-delay={delay}
      className={className}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/**
 * Subtle count-up animation for prominent numeric statistics when scrolled into view.
 */
export function AnimatedNumber({ value, durationMs = 700, suffix = '', prefix = '' }) {
  const numericTarget = Number(value);
  const isAnimatable = Number.isFinite(numericTarget);
  const [display, setDisplay] = useState(() => (isAnimatable ? numericTarget : value));
  const ref = useRef(null);
  const animatedRef = useRef(false);

  useEffect(() => {
    if (!isAnimatable || prefersReducedMotion() || typeof window.IntersectionObserver !== 'function') {
      setDisplay(isAnimatable ? numericTarget : value);
      return undefined;
    }

    const el = ref.current;
    if (!el) return undefined;

    let frameId = 0;
    const observer = new window.IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !animatedRef.current) {
          animatedRef.current = true;
          const startTime = performance.now();
          const step = (now) => {
            const progress = Math.min(1, (now - startTime) / Math.max(200, durationMs));
            setDisplay(Math.round(numericTarget * easeOutCubic(progress)));
            if (progress < 1) {
              frameId = window.requestAnimationFrame(step);
            }
          };
          frameId = window.requestAnimationFrame(step);
          observer.disconnect();
        }
      },
      { threshold: 0.2 },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      if (frameId) window.cancelAnimationFrame(frameId);
    };
  }, [durationMs, isAnimatable, numericTarget, value]);

  return (
    <span ref={ref}>
      {prefix}
      {isAnimatable ? display : value}
      {suffix}
    </span>
  );
}
