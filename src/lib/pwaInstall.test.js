import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPWAPlatform,
  getInstallActionState,
  isExcludedInstallPath,
  isPublicHomePath,
  isStandaloneMode,
  shouldShowInstallPopup,
} from './pwaInstall.js';

test('detectPWAPlatform identifies device kind and specific browsers accurately', () => {
  const iosSafari = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile/15E148 Safari/604.1',
  });
  assert.equal(iosSafari.kind, 'ios');
  assert.equal(iosSafari.isIOS, true);
  assert.equal(iosSafari.browser, 'ios-safari');

  const iosChrome = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1',
  });
  assert.equal(iosChrome.kind, 'ios');
  assert.equal(iosChrome.browser, 'ios-chrome');

  const ipad = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
    platform: 'MacIntel',
    maxTouchPoints: 5,
  });
  assert.equal(ipad.kind, 'ios');
  assert.equal(ipad.label, 'iPad');

  const androidChrome = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0.0.0 Mobile Safari/537.36',
  });
  assert.equal(androidChrome.kind, 'android');
  assert.equal(androidChrome.browser, 'chrome');

  const samsung = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) SamsungBrowser/25.0 Chrome/121.0.0.0 Mobile Safari/537.36',
  });
  assert.equal(samsung.kind, 'android');
  assert.equal(samsung.browser, 'samsung');

  const desktopEdge = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36 Edg/126.0.0.0',
  });
  assert.equal(desktopEdge.kind, 'desktop');
  assert.equal(desktopEdge.browser, 'edge');

  const desktopFirefox = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:128.0) Gecko/20100101 Firefox/128.0',
  });
  assert.equal(desktopFirefox.kind, 'desktop');
  assert.equal(desktopFirefox.browser, 'firefox');

  const desktopChrome = detectPWAPlatform({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
  });
  assert.equal(desktopChrome.kind, 'desktop');
  assert.equal(desktopChrome.browser, 'chrome');
});

test('isStandaloneMode detects installed display modes and navigator.standalone', () => {
  assert.equal(isStandaloneMode(null), false);

  const regularBrowser = {
    matchMedia: () => ({ matches: false }),
    navigator: { standalone: false },
  };
  assert.equal(isStandaloneMode(regularBrowser), false);

  const standaloneMedia = {
    matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }),
    navigator: {},
  };
  assert.equal(isStandaloneMode(standaloneMedia), true);

  const iosStandalone = {
    matchMedia: () => ({ matches: false }),
    navigator: { standalone: true },
  };
  assert.equal(isStandaloneMode(iosStandalone), true);
});

test('shouldShowInstallPopup displays on public homepage regardless of auth state and resets on refresh', () => {
  // Visible on first visit and refresh (even before/after auth resolves)
  assert.equal(shouldShowInstallPopup({ pathname: '/', isInstalled: false, dismissed: false }), true);
  assert.equal(shouldShowInstallPopup({ pathname: '/?utm=test', isInstalled: false, dismissed: false }), true);
  assert.equal(shouldShowInstallPopup({ pathname: '///', isInstalled: false, dismissed: false }), true);

  // Auth fields passed by callers never suppress the homepage install card
  assert.equal(
    shouldShowInstallPopup({
      authReady: false,
      profileLoading: true,
      user: { uid: 'u1', email: 'learner@example.com' },
      pathname: '/',
      isInstalled: false,
      dismissed: false,
    }),
    true,
  );

  // Hidden on non-homepage routes
  assert.equal(isPublicHomePath('/'), true);
  assert.equal(isExcludedInstallPath('/'), false);
  assert.equal(isExcludedInstallPath('/login'), true);
  assert.equal(isExcludedInstallPath('/student'), true);
  assert.equal(isExcludedInstallPath('/super-admin'), true);
  assert.equal(shouldShowInstallPopup({ pathname: '/login', isInstalled: false, dismissed: false }), false);
  assert.equal(shouldShowInstallPopup({ pathname: '/student', isInstalled: false, dismissed: false }), false);

  // Hidden when already installed or temporarily dismissed
  assert.equal(shouldShowInstallPopup({ pathname: '/', isInstalled: true, dismissed: false }), false);
  assert.equal(shouldShowInstallPopup({ pathname: '/', isInstalled: false, dismissed: true }), false);
});

test('getInstallActionState enables native prompt when captured and gives browser-specific guidance otherwise', () => {
  const ready = getInstallActionState({ canPromptNative: true, isIOS: false, isPrompting: false, browser: 'chrome', kind: 'desktop' });
  assert.equal(ready.disabled, false);
  assert.equal(ready.mode, 'native');
  assert.equal(ready.unsupportedMessage, '');

  const prompting = getInstallActionState({ canPromptNative: true, isIOS: false, isPrompting: true, browser: 'chrome', kind: 'desktop' });
  assert.equal(prompting.disabled, true);
  assert.equal(prompting.mode, 'native');

  const iosSafari = getInstallActionState({ canPromptNative: false, isIOS: true, browser: 'ios-safari', kind: 'ios' });
  assert.equal(iosSafari.mode, 'guide');
  assert.match(iosSafari.unsupportedMessage, /Safari/i);
  assert.match(iosSafari.unsupportedMessage, /Add to Home Screen/i);

  const iosChrome = getInstallActionState({ canPromptNative: false, isIOS: true, browser: 'ios-chrome', kind: 'ios' });
  assert.equal(iosChrome.mode, 'guide');
  assert.match(iosChrome.unsupportedMessage, /Chrome on iOS/i);

  const firefoxDesktop = getInstallActionState({ canPromptNative: false, isIOS: false, browser: 'firefox', kind: 'desktop' });
  assert.equal(firefoxDesktop.mode, 'guide');
  assert.match(firefoxDesktop.unsupportedMessage, /Firefox/i);

  const edgeDesktop = getInstallActionState({ canPromptNative: false, isIOS: false, browser: 'edge', kind: 'desktop' });
  assert.equal(edgeDesktop.mode, 'guide');
  assert.match(edgeDesktop.unsupportedMessage, /Edge/i);

  const chromeDesktop = getInstallActionState({ canPromptNative: false, isIOS: false, browser: 'chrome', kind: 'desktop' });
  assert.equal(chromeDesktop.mode, 'guide');
  assert.match(chromeDesktop.unsupportedMessage, /requirements are not met/i);

  const fallback = getInstallActionState({ canPromptNative: false, isIOS: false, browser: 'other', kind: 'desktop' });
  assert.equal(fallback.mode, 'guide');
  assert.match(fallback.unsupportedMessage, /requirements are not currently satisfied/i);
});
