import { MASTER_ADMIN_EMAIL } from './authRedirect.js';

const ADMIN_ROLES = new Set(['super_admin', 'school_admin', 'college_admin']);
const NORMAL_LEARNER_ROLES = new Set(['student', 'learner']);
const EXCLUDED_PATHS = ['/login', '/onboarding', '/super-admin', '/school-admin', '/college-admin'];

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

export function isExcludedInstallPath(pathname = '/') {
  const cleanPath = String(pathname || '/').split(/[?#]/)[0];
  if (cleanPath === '/') return true;
  return EXCLUDED_PATHS.some((p) => cleanPath === p || cleanPath.startsWith(`${p}/`));
}

/**
 * Popup visibility state — strictly independent of whether beforeinstallprompt has fired.
 * Never reads or writes localStorage, sessionStorage, cookies, or database flags.
 */
export function shouldShowInstallPopup({
  authReady = false,
  profileLoading = false,
  user = null,
  profile = null,
  pathname = '/',
  isInstalled = false,
  closedForPageView = false,
} = {}) {
  if (!authReady || profileLoading || !user || !profile) return false;
  if (!isNormalLearner({ user, profile })) return false;
  if (isExcludedInstallPath(pathname)) return false;
  if (isInstalled || closedForPageView) return false;
  return true;
}

/**
 * Determines Install App availability without any instructional guides or tutorials.
 * Programmatic one-click install is only enabled when a valid beforeinstallprompt event exists.
 */
export function getInstallActionState({
  canPromptNative = false,
  isIOS = false,
  isPrompting = false,
} = {}) {
  if (isIOS) {
    return {
      disabled: true,
      unsupportedMessage: 'Native one-click installation is not supported on iOS Safari.',
    };
  }
  if (!canPromptNative) {
    return {
      disabled: true,
      unsupportedMessage: 'Native installation is currently unsupported in this browser.',
    };
  }
  return {
    disabled: Boolean(isPrompting),
    unsupportedMessage: '',
  };
}
