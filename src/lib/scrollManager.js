/**
 * Pure scroll-preservation helpers for route navigation, sidebar scroll retention,
 * and browser Back/Forward restoration. Free of DOM globals so it can be unit tested.
 */

const WORKSPACE_PREFIXES = [
  '/student',
  '/learner',
  '/teacher',
  '/parent',
  '/school-admin',
  '/college-admin',
  '/super-admin',
  '/learn/',
  '/ai/',
  '/curriculum',
  '/missions',
  '/notifications',
  '/passport',
  '/settings',
];

export function isWorkspaceRoute(pathname = '') {
  const clean = String(pathname || '');
  return WORKSPACE_PREFIXES.some((prefix) => clean === prefix || clean.startsWith(prefix));
}

export function getRouteScrollKey(location = {}) {
  const pathname = String(location?.pathname || '/');
  const search = String(location?.search || '');
  return `${pathname}${search}`;
}

export function clampScrollTop(value, maxScrollTop = Infinity) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  const max = Number(maxScrollTop);
  if (Number.isFinite(max) && max >= 0) {
    return Math.min(numeric, max);
  }
  return numeric;
}

/**
 * Decides what scroll action to take after a React Router navigation.
 *
 * - Hash links (`#section`) delegate to native/target anchor scrolling.
 * - Browser Back/Forward (`POP`) restores the saved scroll position for that route key.
 * - Workspace `PUSH`/`REPLACE` navigations preserve the current scroll position (never force 0)
 *   unless explicitly moving from a public marketing page into a new page.
 */
export function resolveNavigationScrollAction({
  action = 'PUSH',
  prevKey = '',
  nextKey = '',
  hash = '',
  savedPositions = {},
  currentScrollY = 0,
} = {}) {
  if (hash) {
    return { type: 'hash', target: String(hash), top: null };
  }

  if (prevKey && prevKey === nextKey) {
    return { type: 'preserve', top: clampScrollTop(currentScrollY) };
  }

  if (action === 'POP') {
    const saved = savedPositions && Object.prototype.hasOwnProperty.call(savedPositions, nextKey)
      ? savedPositions[nextKey]
      : null;
    if (typeof saved === 'number' && Number.isFinite(saved)) {
      return { type: 'restore', top: clampScrollTop(saved) };
    }
    return { type: 'preserve', top: clampScrollTop(currentScrollY) };
  }

  // Navigating inside the app workspace or switching tabs/views: keep the user's scroll position
  // instead of jumping unexpectedly back to the top.
  return { type: 'preserve', top: clampScrollTop(currentScrollY) };
}

/**
 * Creates a lightweight bounded in-memory store for route scroll positions
 * and sidebar scrollTop so navigation feels continuous without growing forever.
 */
export function createScrollStore({ maxEntries = 80 } = {}) {
  const routePositions = new Map();
  let sidebarScrollTop = 0;

  return {
    saveRouteScroll(key, scrollY) {
      if (!key) return;
      const clamped = clampScrollTop(scrollY);
      if (routePositions.has(key)) {
        routePositions.delete(key);
      }
      routePositions.set(key, clamped);
      if (routePositions.size > maxEntries) {
        const oldest = routePositions.keys().next().value;
        routePositions.delete(oldest);
      }
    },

    getRouteScroll(key) {
      if (!key || !routePositions.has(key)) return null;
      return routePositions.get(key);
    },

    snapshotRoutePositions() {
      const out = {};
      for (const [k, v] of routePositions.entries()) {
        out[k] = v;
      }
      return out;
    },

    saveSidebarScroll(scrollTop) {
      sidebarScrollTop = clampScrollTop(scrollTop);
    },

    getSidebarScroll() {
      return sidebarScrollTop;
    },
  };
}

export const appScrollStore = createScrollStore();
