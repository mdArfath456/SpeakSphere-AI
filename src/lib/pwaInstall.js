import { MASTER_ADMIN_EMAIL } from './authRedirect.js';

const ADMIN_ROLES = new Set(['super_admin']);
const NORMAL_LEARNER_ROLES = new Set(['student', 'learner']);

/**
 * Detects device/browser category so iOS Safari's lack of programmatic install prompt is handled honestly.
 */
export function detectPWAPlatform({ userAgent = '', maxTouchPoints = 0, platform = '' } = {}) {
  const ua = String(userAgent || '').toLowerCase();
  const plat = String(platform || '').toLowerCase();

  const isIPhoneOrIPod = /iphone|ipod/.test(ua);
  const isIPad = /ipad/.test(ua) || ((/macintosh|macintel/.test(ua) || plat === 'macintel') && maxTouchPoints > 1);
  const isIOS = isIPhoneOrIPod || isIPad;

  if (isIOS) {
    return { isIOS: true, label: isIPad ? 'iPad' : 'iPhone', kind: 'ios' };
  }
  if (/android/.test(ua)) {
    return { isIOS: false, label: 'Android', kind: 'android' };
  }
  return { isIOS: false, label: 'Desktop', kind: 'desktop' };
}

/**
 * Checks whether SpeakSphere AI is already running in installed standalone mode.
 */
export function isStandaloneMode(win = typeof window !== 'undefined' ? window : null) {
  if (!win) return false;
  try {
    if (win.matchMedia?.('(display-mode: standalone)')?.matches) return true;
    if (win.matchMedia?.('(display-mode: fullscreen)')?.matches) return true;
    if (win.matchMedia?.('(display-mode: minimal-ui)')?.matches) return true;
    if (win.matchMedia?.('(display-mode: window-controls-overlay)')?.matches) return true;
    if (win.navigator?.standalone === true) return true;
  } catch {
    return false;
  }
  return false;
}

export function isAdminAccount({ user, profile } = {}) {
  const email = String(user?.email || profile?.email || '').trim().toLowerCase();
  if (email && email === MASTER_ADMIN_EMAIL) return true;
  if (profile?.role && ADMIN_ROLES.has(profile.role)) return true;
  return false;
}

export function isNormalLearner({ user, profile } = {}) {
  if (!user || !profile) return false;
  if (user.isGuest || profile.isGuest || profile.role === 'guest') return false;
  if (isAdminAccount({ user, profile })) return false;
  return NORMAL_LEARNER_ROLES.has(profile.role);
}

/**
 * Checks if the route is the public homepage (`/`).
 * The install card is ONLY displayed on the public homepage for logged-out visitors.
 */
export function isPublicHomePath(pathname = '/') {
  const cleanPath = String(pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return cleanPath === '/';
}

export function isExcludedInstallPath(pathname = '/') {
  return !isPublicHomePath(pathname);
}

/**
 * Homepage-only PWA install prompt visibility rule:
 * - Visible ONLY to logged-out visitors on the public homepage (`/`)
 * - Hidden while auth/profile resolution is in progress (no flash on load)
 * - Hidden for any authenticated user (learner, guest, or Master Admin)
 * - Hidden when already running as an installed standalone PWA
 * - Hidden after dismissal for the current browsing session
 */
export function shouldShowInstallPopup({
  authReady = false,
  profileLoading = false,
  user = null,
  pathname = '/',
  isInstalled = false,
  dismissedForSession = false,
} = {}) {
  if (!authReady || profileLoading) return false;
  if (user) return false;
  if (!isPublicHomePath(pathname)) return false;
  if (isInstalled || dismissedForSession) return false;
  return true;
}

/**
 * Determines Install App action state honestly:
 * - Enables one-click native install ONLY when `beforeinstallprompt` has fired.
 * - On iOS Safari and unsupported browsers, shows concise browser-menu instructions
 *   rather than pretending installation succeeded.
 */
export function getInstallActionState({
  canPromptNative = false,
  isIOS = false,
  isPrompting = false,
} = {}) {
  if (isIOS) {
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage: 'Tap Share in Safari, then choose Add to Home Screen.',
    };
  }
  if (!canPromptNative) {
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage: 'Open your browser menu and choose Install app or Add to Home Screen.',
    };
  }
  return {
    disabled: Boolean(isPrompting),
    mode: 'native',
    unsupportedMessage: '',
  };
}
