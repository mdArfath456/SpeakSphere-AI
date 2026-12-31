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
    const isIOSChrome = /crios/.test(ua);
    const isIOSEdge = /edgios/.test(ua);
    const isIOSFirefox = /fxios/.test(ua);
    const browser = isIOSChrome
      ? 'ios-chrome'
      : isIOSEdge
        ? 'ios-edge'
        : isIOSFirefox
          ? 'ios-firefox'
          : 'ios-safari';
    return { isIOS: true, label: isIPad ? 'iPad' : 'iPhone', kind: 'ios', browser };
  }

  let browser = 'other';
  if (/samsungbrowser/.test(ua)) browser = 'samsung';
  else if (/edg\//.test(ua) || /edga\//.test(ua)) browser = 'edge';
  else if (/firefox\//.test(ua)) browser = 'firefox';
  else if (/opr\//.test(ua) || /opera/.test(ua)) browser = 'opera';
  else if (/chrome\//.test(ua) || /chromium\//.test(ua)) browser = 'chrome';
  else if (/safari\//.test(ua)) browser = 'safari';

  if (/android/.test(ua)) {
    return { isIOS: false, label: 'Android', kind: 'android', browser };
  }
  return { isIOS: false, label: 'Desktop', kind: 'desktop', browser };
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
 */
export function isPublicHomePath(pathname = '/') {
  const cleanPath = String(pathname || '/').split(/[?#]/)[0].replace(/\/+$/, '') || '/';
  return cleanPath === '/';
}

export function isExcludedInstallPath(pathname = '/') {
  return !isPublicHomePath(pathname);
}

/**
 * Public-homepage PWA install prompt visibility rule:
 * - Visible on the public homepage (`/`) for BOTH logged-out and authenticated users
 * - Never hidden while Firebase auth initializes or when a user is signed in
 * - Hidden when already running as an installed standalone PWA or after `appinstalled`
 * - Hidden only while temporarily closed in current page state (reappears on refresh)
 */
export function shouldShowInstallPopup({
  pathname = '/',
  isInstalled = false,
  dismissed = false,
} = {}) {
  if (!isPublicHomePath(pathname)) return false;
  if (isInstalled || dismissed) return false;
  return true;
}

/**
 * Determines Install App action state honestly:
 * - Enables one-click native install ONLY when `beforeinstallprompt` has fired.
 * - Otherwise returns browser-specific manual steps and clearly notes when
 *   one-click installation is unavailable.
 */
export function getInstallActionState({
  canPromptNative = false,
  isIOS = false,
  isPrompting = false,
  browser = '',
  kind = '',
} = {}) {
  if (isIOS || browser === 'ios-safari' || browser === 'ios-chrome' || browser === 'ios-edge' || browser === 'ios-firefox') {
    const appLabel =
      browser === 'ios-chrome'
        ? 'Chrome'
        : browser === 'ios-edge'
          ? 'Edge'
          : browser === 'ios-firefox'
            ? 'Firefox'
            : 'Safari';
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage: `Direct install prompts are not supported in ${appLabel} on iOS. Tap the Share button, then choose Add to Home Screen.`,
    };
  }

  if (canPromptNative) {
    return {
      disabled: Boolean(isPrompting),
      mode: 'native',
      unsupportedMessage: '',
    };
  }

  if (browser === 'firefox') {
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage:
        kind === 'android'
          ? 'One-click install is not supported in Firefox for Android. Open the browser menu (⋮) and tap Install.'
          : 'One-click PWA installation is not supported in Firefox on desktop. Use Chrome, Edge, or another Chromium browser to install SpeakSphere AI.',
    };
  }

  if (browser === 'safari') {
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage:
        'Direct install prompts are not supported in Safari. Open File → Add to Dock (macOS Sonoma+) or Share → Add to Home Screen.',
    };
  }

  if (browser === 'samsung') {
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage:
        'Direct install is currently unavailable. Tap the menu (☰) in Samsung Internet, choose Add page to, then Home screen.',
    };
  }

  if (browser === 'edge') {
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage:
        kind === 'android'
          ? 'One-click install is not ready in this browser session. Open Edge menu (⋯) and tap Add to phone to install if available.'
          : 'One-click install is currently unavailable (the browser has not satisfied PWA install prompts yet). Open Edge menu (⋯) → Apps → Install this site as an app.',
    };
  }

  if (browser === 'chrome' || browser === 'opera') {
    return {
      disabled: false,
      mode: 'guide',
      unsupportedMessage:
        kind === 'android'
          ? 'One-click install is currently unavailable (browser install requirements are not met yet or the prompt was previously dismissed). Open the menu (⋮) and tap Install app or Add to Home screen.'
          : 'One-click install is currently unavailable (your browser has not enabled the install prompt yet or HTTPS/service worker requirements are not met). Check the address bar install icon or browser menu (⋮) → Cast, save, and share → Install SpeakSphere AI.',
    };
  }

  return {
    disabled: false,
    mode: 'guide',
    unsupportedMessage:
      'One-click installation is unavailable in this browser right now because native install prompts are unsupported or PWA install requirements are not currently satisfied. Open your browser menu and choose Install app or Add to Home Screen.',
  };
}
