import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, authPersistenceReady, db, googleProvider } from '../firebase/config.js';
import { handleFirestoreError, OperationType } from '../firebase/errors.js';
import {
  getDashboardPathForRole,
  MASTER_ADMIN_EMAIL,
  markOnboardingCompletedLocally,
  resolveEffectiveOnboardingComplete,
} from '../lib/authRedirect.js';
import { buildApiUrl } from '../lib/apiConfig.js';
import {
  clearGuestSession,
  isGuestUser,
  registerGuestTokenRefresher,
  setGuestSession,
} from '../lib/guestSession.js';

const AuthContext = createContext(null);

const ALLOWED_PROFILE_UPDATE_KEYS = [
  'displayName',
  'preferredLanguage',
  'educationStage',
  'educationalCategory',
  'institutionName',
  'courseOrStream',
  'department',
  'section',
  'englishExperience',
  'learningGoals',
  'onboardingComplete',
  'streakDays',
  'xp',
];

const DEFAULT_SKILL_PROFILE = {
  listeningLevel: 'Intermediate',
  speakingLevel: 'Beginner',
  readingLevel: 'Intermediate',
  writingLevel: 'Elementary',
  listeningScore: 58,
  speakingScore: 28,
  readingScore: 66,
  writingScore: 42,
};

function buildFallbackProfile(firebaseUser) {
  const email = (firebaseUser.email || '').toLowerCase();
  const isBootstrappedSuperAdmin = Boolean(firebaseUser.emailVerified) && email === MASTER_ADMIN_EMAIL;
  return {
    uid: firebaseUser.uid,
    displayName: (firebaseUser.displayName || email.split('@')[0] || 'Learner').trim().slice(0, 100) || 'Learner',
    email: (firebaseUser.email || '').slice(0, 180),
    role: isBootstrappedSuperAdmin ? 'super_admin' : 'student',
    preferredLanguage: 'English',
    educationStage: isBootstrappedSuperAdmin ? 'Platform Administration' : 'Classes 9–10',
    onboardingComplete: resolveEffectiveOnboardingComplete(
      { uid: firebaseUser.uid, onboardingComplete: isBootstrappedSuperAdmin },
      firebaseUser.uid,
    ),
    streakDays: 1,
    xp: 50,
  };
}

function formatAuthError(err, fallback) {
  switch (err?.code) {
    case 'auth/email-already-in-use':
      return 'This email is already registered. Please switch to Sign In or continue with Google instead.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. If you signed up with Google, use Continue with Google above.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method. Please use Google or your original sign-in option.';
    case 'auth/weak-password':
      return 'Please choose a stronger password with at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a minute and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing login.';
    case 'auth/popup-blocked':
      return 'The sign-in popup was blocked by your browser. Please allow popups for this site and retry.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to authentication. Please check your connection and retry.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not yet enabled in the Firebase Console. Please enable it under Authentication > Sign-in method or continue with Google.';
    default:
      return fallback;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [skillProfile, setSkillProfile] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState('');
  const [authError, setAuthError] = useState('');
  const [authErrorCode, setAuthErrorCode] = useState('');
  const inFlightLoadsRef = useRef(new Map());
  const activeUidRef = useRef('');
  const guestActiveRef = useRef(false);

  const requestGuestSessionFromServer = useCallback(async () => {
    const resp = await fetch(buildApiUrl('/api/guest/session'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.token || !data?.uid) {
      throw new Error(data?.error || 'Could not start Guest Mode right now. Please try again.');
    }
    return setGuestSession(data);
  }, []);

  useEffect(() => {
    registerGuestTokenRefresher(requestGuestSessionFromServer);
    return () => registerGuestTokenRefresher(null);
  }, [requestGuestSessionFromServer]);

  const runLoadUserRecords = useCallback(async (firebaseUser) => {
    const uid = firebaseUser.uid;
    const userRef = doc(db, 'users', uid);
    let snap = null;

    try {
      snap = await getDoc(userRef);
    } catch (error) {
      if (firebaseUser.emailVerified) {
        const message = error?.code === 'permission-denied'
          ? 'Could not verify account permissions right now. Please retry or sign in again.'
          : 'Could not load your account profile right now. Please check your connection and retry.';
        if (activeUidRef.current === uid) {
          setProfileError(message);
        }
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      } else if (activeUidRef.current === uid) {
        setProfile(buildFallbackProfile(firebaseUser));
        setSkillProfile(DEFAULT_SKILL_PROFILE);
        setProfileError('');
      }
      return;
    }

    let resolvedProfile = null;
    if (snap.exists()) {
      resolvedProfile = snap.data();
    } else {
      const base = buildFallbackProfile(firebaseUser);
      const newProfile = {
        ...base,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (firebaseUser.emailVerified) {
        try {
          await setDoc(userRef, newProfile);
          resolvedProfile = {
            ...base,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        } catch (error) {
          // Handle cross-tab create race: if another tab just created the doc, read it instead of failing.
          if (error?.code === 'permission-denied') {
            try {
              const retrySnap = await getDoc(userRef);
              if (retrySnap.exists()) {
                resolvedProfile = retrySnap.data();
              } else {
                handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
              }
            } catch {
              handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
            }
          } else {
            handleFirestoreError(error, OperationType.CREATE, `users/${uid}`);
          }
        }
      } else {
        resolvedProfile = {
          ...base,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      }
    }

    if (activeUidRef.current !== uid) return;

    if (resolvedProfile) {
      if (resolvedProfile.onboardingComplete === true) {
        markOnboardingCompletedLocally(uid);
      }
      const effectiveOnboarding = resolveEffectiveOnboardingComplete(resolvedProfile, uid);
      setProfile(
        effectiveOnboarding !== resolvedProfile.onboardingComplete
          ? { ...resolvedProfile, onboardingComplete: effectiveOnboarding }
          : resolvedProfile,
      );
      setProfileError('');
    }

    const skillRef = doc(db, 'studentSkillProfiles', uid);
    try {
      const skillSnap = await getDoc(skillRef);
      if (activeUidRef.current === uid) {
        setSkillProfile(skillSnap.exists() ? skillSnap.data() : DEFAULT_SKILL_PROFILE);
      }
    } catch {
      if (activeUidRef.current === uid) {
        setSkillProfile(DEFAULT_SKILL_PROFILE);
      }
    }
  }, []);

  const loadUserRecords = useCallback((firebaseUser) => {
    if (!firebaseUser) {
      activeUidRef.current = '';
      setProfile(null);
      setSkillProfile(null);
      setProfileError('');
      setProfileLoading(false);
      return Promise.resolve();
    }

    const uid = firebaseUser.uid;
    activeUidRef.current = uid;
    const existingPromise = inFlightLoadsRef.current.get(uid);
    if (existingPromise) {
      return existingPromise;
    }

    setProfileLoading(true);
    setProfileError('');
    const promise = runLoadUserRecords(firebaseUser)
      .catch((err) => {
        if (activeUidRef.current === uid) {
          setProfileError('Could not load your account profile. Please tap Retry.');
        }
        throw err;
      })
      .finally(() => {
        inFlightLoadsRef.current.delete(uid);
        if (activeUidRef.current === uid) {
          setProfileLoading(false);
        }
      });
    inFlightLoadsRef.current.set(uid, promise);
    return promise;
  }, [runLoadUserRecords]);

  const retryLoadProfile = useCallback(async () => {
    if (!user) return;
    setAuthError('');
    try {
      await loadUserRecords(user);
    } catch {
      // profileError is already populated
    }
  }, [user, loadUserRecords]);

  useEffect(() => {
    let mounted = true;
    let unsubscribe = () => {};

    Promise.resolve(authPersistenceReady).finally(() => {
      if (!mounted) return;
      unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
        if (!mounted) return;

        if (!firebaseUser) {
          if (guestActiveRef.current) {
            setAuthReady(true);
            return;
          }
          activeUidRef.current = '';
          setUser(null);
          setProfile(null);
          setSkillProfile(null);
          setProfileError('');
          setProfileLoading(false);
          setAuthReady(true);
          return;
        }

        guestActiveRef.current = false;
        clearGuestSession();
        const isSwitchingUser = activeUidRef.current !== firebaseUser.uid;
        activeUidRef.current = firebaseUser.uid;
        setUser(firebaseUser);
        if (isSwitchingUser) {
          setProfile(null);
          setSkillProfile(null);
        }

        try {
          await loadUserRecords(firebaseUser);
        } catch (err) {
          console.error('Profile load failed:', err?.message || err);
        } finally {
          if (mounted) {
            setAuthReady(true);
          }
        }
      });
    });

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [loadUserRecords]);

  async function signInWithGoogle() {
    setAuthError('');
    setAuthErrorCode('');
    setProfileError('');
    try {
      await authPersistenceReady;
      const result = await signInWithPopup(auth, googleProvider);
      guestActiveRef.current = false;
      clearGuestSession();
      activeUidRef.current = result.user.uid;
      setUser(result.user);
      await loadUserRecords(result.user);
      return result.user;
    } catch (err) {
      const message = formatAuthError(err, 'Unable to sign in with Google right now. Please try again.');
      setAuthErrorCode(err?.code || '');
      setAuthError(message);
      throw new Error(message);
    }
  }

  async function registerWithEmail(name, email, password) {
    setAuthError('');
    setAuthErrorCode('');
    setProfileError('');
    try {
      await authPersistenceReady;
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
      }
      await sendEmailVerification(cred.user);
      guestActiveRef.current = false;
      clearGuestSession();
      activeUidRef.current = cred.user.uid;
      setUser(cred.user);
      await loadUserRecords(cred.user).catch(() => {});
      return cred.user;
    } catch (err) {
      const message = formatAuthError(err, 'Could not create your account right now. Please try again.');
      setAuthErrorCode(err?.code || '');
      setAuthError(message);
      throw new Error(message);
    }
  }

  async function signInWithEmail(email, password) {
    setAuthError('');
    setAuthErrorCode('');
    setProfileError('');
    try {
      await authPersistenceReady;
      const cred = await signInWithEmailAndPassword(auth, email, password);
      guestActiveRef.current = false;
      clearGuestSession();
      activeUidRef.current = cred.user.uid;
      setUser(cred.user);
      await loadUserRecords(cred.user);
      return cred.user;
    } catch (err) {
      const message = formatAuthError(err, 'Invalid email or password. Please try again.');
      setAuthErrorCode(err?.code || '');
      setAuthError(message);
      throw new Error(message);
    }
  }

  async function continueAsGuest() {
    setAuthError('');
    setAuthErrorCode('');
    setProfileError('');
    try {
      const session = await requestGuestSessionFromServer();
      guestActiveRef.current = true;
      activeUidRef.current = session.uid;
      const guestUser = {
        uid: session.uid,
        isGuest: true,
        email: '',
        emailVerified: false,
        displayName: 'Guest Learner',
      };
      const guestProfile = {
        uid: session.uid,
        displayName: 'Guest Learner',
        email: '',
        role: 'guest',
        isGuest: true,
        preferredLanguage: 'English',
        educationStage: 'Classes 9–10',
        onboardingComplete: true,
        streakDays: 1,
        xp: 0,
      };
      setUser(guestUser);
      setProfile(guestProfile);
      setSkillProfile(DEFAULT_SKILL_PROFILE);
      setProfileLoading(false);
      setAuthReady(true);
      return guestUser;
    } catch (err) {
      const message = err?.message || 'Could not start Guest Mode right now. Please try again.';
      setAuthError(message);
      throw new Error(message);
    }
  }

  async function requestPasswordReset(email) {
    setAuthError('');
    setAuthErrorCode('');
    try {
      await sendPasswordResetEmail(auth, email);
    } catch (err) {
      const message = formatAuthError(err, 'Could not send password reset email. Please check the address and retry.');
      setAuthErrorCode(err?.code || '');
      setAuthError(message);
      throw new Error(message);
    }
  }

  async function logout() {
    const wasGuest = guestActiveRef.current || isGuestUser(user);
    guestActiveRef.current = false;
    clearGuestSession();
    activeUidRef.current = '';
    setAuthError('');
    setAuthErrorCode('');
    setProfileError('');
    if (!wasGuest || auth.currentUser) {
      await signOut(auth);
    }
    setUser(null);
    setProfile(null);
    setSkillProfile(null);
    setProfileLoading(false);
  }

  async function updateUserProfile(patch) {
    if (!user) return;
    const allowed = {};
    for (const key of ALLOWED_PROFILE_UPDATE_KEYS) {
      if (key in patch) allowed[key] = patch[key];
    }
    if (isGuestUser(user)) {
      setProfile((prev) => ({ ...(prev || {}), ...allowed }));
      return;
    }
    const ref = doc(db, 'users', user.uid);
    try {
      if (user.emailVerified) {
        await updateDoc(ref, { ...allowed, updatedAt: serverTimestamp() });
      }
      if (allowed.onboardingComplete === true) {
        markOnboardingCompletedLocally(user.uid);
      }
      setProfile((prev) => ({ ...(prev || {}), ...allowed }));
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${user.uid}`);
    }
  }

  async function saveSkillProfile(nextScores) {
    if (!user) return;
    const payload = {
      ownerId: user.uid,
      listeningLevel: nextScores.listeningLevel,
      speakingLevel: nextScores.speakingLevel,
      readingLevel: nextScores.readingLevel,
      writingLevel: nextScores.writingLevel,
      listeningScore: Number(nextScores.listeningScore),
      speakingScore: Number(nextScores.speakingScore),
      readingScore: Number(nextScores.readingScore),
      writingScore: Number(nextScores.writingScore),
      updatedAt: serverTimestamp(),
    };
    if (isGuestUser(user)) {
      setSkillProfile({ ...payload, updatedAt: new Date().toISOString() });
      return;
    }
    const ref = doc(db, 'studentSkillProfiles', user.uid);
    try {
      if (user.emailVerified) {
        await setDoc(ref, payload);
      }
      setSkillProfile({ ...payload, updatedAt: new Date().toISOString() });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `studentSkillProfiles/${user.uid}`);
    }
  }

  const getHomePath = useCallback(() => {
    if (profile?.isGuest || isGuestUser(user)) {
      return '/student';
    }
    return getDashboardPathForRole(profile?.role || 'student');
  }, [profile?.isGuest, profile?.role, user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        skillProfile: skillProfile || DEFAULT_SKILL_PROFILE,
        isGuest: isGuestUser(user) || profile?.role === 'guest',
        authReady,
        profileLoading,
        profileError,
        authError,
        authErrorCode,
        signInWithGoogle,
        registerWithEmail,
        signInWithEmail,
        continueAsGuest,
        requestPasswordReset,
        retryLoadProfile,
        logout,
        updateUserProfile,
        saveSkillProfile,
        getHomePath,
        setAuthError,
        setAuthErrorCode,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
