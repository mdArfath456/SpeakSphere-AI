import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPWAPlatform,
  getInstallActionState,
  isExcludedInstallPath,
  isPublicHomePath,
  shouldShowInstallPopup,
} from './pwaInstall.js';

test('detectPWAPlatform identifies iOS (including iPadOS), Android, and Desktop', () => {
  assert.equal(
    detectPWAPlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile/15E148 Safari/604.1' }).kind,
    'ios',
  );
  assert.equal(
    detectPWAPlatform({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', platform: 'MacIntel', maxTouchPoints: 5 }).kind,
    'ios',
  );
  assert.equal(
    detectPWAPlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0.0.0 Mobile Safari/537.36' }).kind,
    'android',
  );
  assert.equal(
    detectPWAPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36' }).kind,
    'desktop',
  );
});

test('shouldShowInstallPopup shows strictly on the public homepage for logged-out visitors', () => {
  const student = { uid: 'u1', email: 'learner@example.com' };
  const masterAdmin = { uid: 'a1', email: 'arfath12356@gmail.com' };
  const guest = { uid: 'guest_1', isGuest: true };

  // Eligible logged-out visitor on public homepage
  assert.equal(
    shouldShowInstallPopup({
      authReady: true,
      profileLoading: false,
      user: null,
      pathname: '/',
      isInstalled: false,
      dismissedForSession: false,
    }),
    true,
  );
  assert.equal(
    shouldShowInstallPopup({
      authReady: true,
      profileLoading: false,
      user: null,
      pathname: '/?utm=test',
      isInstalled: false,
      dismissedForSession: false,
    }),
    true,
  );

  // Hidden while auth is loading
  assert.equal(shouldShowInstallPopup({ authReady: false, user: null, pathname: '/' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, profileLoading: true, user: null, pathname: '/' }), false);

  // Hidden for all logged-in / guest / admin users (even if path is '/')
  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, pathname: '/' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: masterAdmin, pathname: '/super-admin' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: guest, pathname: '/student' }), false);

  // Hidden on all non-homepage routes even when logged out
  assert.equal(isPublicHomePath('/'), true);
  assert.equal(isExcludedInstallPath('/'), false);
  assert.equal(isExcludedInstallPath('/login'), true);
  assert.equal(isExcludedInstallPath('/student'), true);
  assert.equal(isExcludedInstallPath('/super-admin'), true);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: null, pathname: '/login' }), false);

  // Hidden when already installed or dismissed for the session
  assert.equal(shouldShowInstallPopup({ authReady: true, user: null, pathname: '/', isInstalled: true }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: null, pathname: '/', dismissedForSession: true }), false);
});

test('getInstallActionState enables native prompt when captured and offers menu guidance otherwise', () => {
  const ready = getInstallActionState({ canPromptNative: true, isIOS: false, isPrompting: false });
  assert.equal(ready.disabled, false);
  assert.equal(ready.mode, 'native');
  assert.equal(ready.unsupportedMessage, '');

  const prompting = getInstallActionState({ canPromptNative: true, isIOS: false, isPrompting: true });
  assert.equal(prompting.disabled, true);
  assert.equal(prompting.mode, 'native');

  const ios = getInstallActionState({ canPromptNative: false, isIOS: true, isPrompting: false });
  assert.equal(ios.disabled, false);
  assert.equal(ios.mode, 'guide');
  assert.match(ios.unsupportedMessage, /Safari/i);
  assert.match(ios.unsupportedMessage, /Home Screen/i);

  const unsupported = getInstallActionState({ canPromptNative: false, isIOS: false, isPrompting: false });
  assert.equal(unsupported.disabled, false);
  assert.equal(unsupported.mode, 'guide');
  assert.match(unsupported.unsupportedMessage, /browser menu/i);
});
