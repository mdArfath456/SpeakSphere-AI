import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectPWAPlatform,
  getInstallActionState,
  isAdminAccount,
  isExcludedInstallPath,
  isNormalLearner,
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

test('shouldShowInstallPopup shows for normal learners and hides for logged-out users, admins, and installed mode', () => {
  const student = { uid: 'u1', email: 'learner@example.com' };
  const studentProfile = { role: 'student', email: 'learner@example.com' };
  const learnerProfile = { role: 'learner', email: 'learner@example.com' };
  const masterAdmin = { uid: 'a1', email: 'arfath12356@gmail.com' };
  const masterProfile = { role: 'super_admin', email: 'arfath12356@gmail.com' };

  assert.equal(isNormalLearner({ user: student, profile: studentProfile }), true);
  assert.equal(isNormalLearner({ user: student, profile: learnerProfile }), true);

  assert.equal(
    shouldShowInstallPopup({
      authReady: true,
      profileLoading: false,
      user: student,
      profile: studentProfile,
      pathname: '/student',
      isInstalled: false,
      closedForPageView: false,
    }),
    true,
  );
  assert.equal(
    shouldShowInstallPopup({
      authReady: true,
      profileLoading: false,
      user: student,
      profile: learnerProfile,
      pathname: '/learner',
      isInstalled: false,
      closedForPageView: false,
    }),
    true,
  );

  assert.equal(shouldShowInstallPopup({ authReady: false, user: student, profile: studentProfile, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, profileLoading: true, user: student, profile: studentProfile, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: null, profile: null, pathname: '/student' }), false);

  assert.equal(isAdminAccount({ user: masterAdmin, profile: masterProfile }), true);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: masterAdmin, profile: masterProfile, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, profile: { role: 'school_admin' }, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, profile: { role: 'college_admin' }, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, profile: { role: 'teacher' }, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, profile: { role: 'parent' }, pathname: '/student' }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: { uid: 'guest_1', isGuest: true }, profile: { role: 'guest', isGuest: true }, pathname: '/student' }), false);

  assert.equal(isExcludedInstallPath('/'), true);
  assert.equal(isExcludedInstallPath('/login'), true);
  assert.equal(isExcludedInstallPath('/onboarding'), true);
  assert.equal(isExcludedInstallPath('/super-admin'), true);
  assert.equal(isExcludedInstallPath('/school-admin'), true);
  assert.equal(isExcludedInstallPath('/college-admin'), true);
  assert.equal(isExcludedInstallPath('/student'), false);
  assert.equal(isExcludedInstallPath('/learner'), false);

  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, profile: studentProfile, pathname: '/student', isInstalled: true }), false);
  assert.equal(shouldShowInstallPopup({ authReady: true, user: student, profile: studentProfile, pathname: '/student', closedForPageView: true }), false);
});

test('getInstallActionState enables one-click native install only when beforeinstallprompt is captured', () => {
  const ready = getInstallActionState({ canPromptNative: true, isIOS: false, isPrompting: false });
  assert.equal(ready.disabled, false);
  assert.equal(ready.unsupportedMessage, '');

  const prompting = getInstallActionState({ canPromptNative: true, isIOS: false, isPrompting: true });
  assert.equal(prompting.disabled, true);
  assert.equal(prompting.unsupportedMessage, '');

  const ios = getInstallActionState({ canPromptNative: false, isIOS: true, isPrompting: false });
  assert.equal(ios.disabled, true);
  assert.match(ios.unsupportedMessage, /iOS Safari/i);

  const unsupported = getInstallActionState({ canPromptNative: false, isIOS: false, isPrompting: false });
  assert.equal(unsupported.disabled, true);
  assert.match(unsupported.unsupportedMessage, /unsupported/i);
});
