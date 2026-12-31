import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  ZERO_SKILL_PROFILE,
  clearUserScopedBrowserCaches,
  normalizeSkillProfile,
} from '../lib/progressStats.js';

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

function extractAuthMetadata(firebaseUser) {
  const providerId = String(firebaseUser?.providerData?.[0]?.providerId || 'password').trim().slice(0, 64) || 'password';
  const rawPhoto = String(firebaseUser?.photoURL || '').trim();
  const safePhoto = /^https?:\/\//i.test(rawPhoto) ? rawPhoto.slice(0, 500) : '';
  return {
    photoURL: safePhoto,
    authProvider: providerId,
    emailVerified: Boolean(firebaseUser?.emailVerified),
  };
}

function buildInitialProfile(firebaseUser) {
  const email = (firebaseUser.email || '').toLowerCase();
  const isBootstrappedSuperAdmin = Boolean(firebaseUser.emailVerified) && email === MASTER_ADMIN_EMAIL;
  const meta = extractAuthMetadata(firebaseUser);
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
    accountStatus: 'active',
    streakDays: 0,
    xp: 0,
    ...meta,
  };
}

function buildInitialSkillDoc(uid) {
  return {
    ownerId: uid,
    ...ZERO_SKILL_PROFILE,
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
  const [skillProfileError, setSkillProfileError] = useState('');
  const [authError, setAuthError] = useState('');
  const [authErrorCode, setAuthErrorCode] = useState('');
  const inFlightLoadsRef = useRef(new Map());
  const activeUidRef = useRef('');
  const guestActiveRef = useRef(false);
  const syncedMetadataUidsRef = useRef(new Set());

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
          setSkillProfile(null);
          setSkillProfileError(message);
        }
        handleFirestoreError(error, OperationType.GET, `users/${uid}`);
      } else if (activeUidRef.current === uid) {
        setProfile(buildInitialProfile(firebaseUser));
        setSkillProfile(buildInitialSkillDoc(uid));
        setProfileError('');
        setSkillProfileError('');
      }
      return;
    }

    let resolvedProfile = null;
    if (snap.exists()) {
      // Returning user: restore existing Firestore profile strictly as saved — never reset progress.
      resolvedProfile = snap.data();
      if (firebaseUser.emailVerified && !syncedMetadataUidsRef.current.has(uid)) {
        syncedMetadataUidsRef.current.add(uid);
        const meta = extractAuthMetadata(firebaseUser);
        updateDoc(userRef, {
          ...meta,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }).catch(() => {
          syncedMetadataUidsRef.current.delete(uid);
        });
        resolvedProfile = {
          ...resolvedProfile,
          ...meta,
          lastLoginAt: new Date().toISOString(),
        };
      }
    } else {
      const base = buildInitialProfile(firebaseUser);
      const newProfile = {
        ...base,
        lastLoginAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (firebaseUser.emailVerified) {
        try {
          await setDoc(userRef, newProfile);
          syncedMetadataUidsRef.current.add(uid);
          const nowIso = new Date().toISOString();
          resolvedProfile = {
            ...base,
            lastLoginAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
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
        const nowIso = new Date().toISOString();
        resolvedProfile = {
          ...base,
          lastLoginAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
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
      if (activeUidRef.current !== uid) return;

      if (skillSnap.exists()) {
        setSkillProfile(normalizeSkillProfile(skillSnap.data(), uid));
        setSkillProfileError('');
      } else {
        const freshSkill = buildInitialSkillDoc(uid);
        // Only initialize a fresh zeroed skill doc for verified non-admin learners if none exists.
        if (firebaseUser.emailVerified && resolvedProfile?.role !== 'super_admin') {
          try {
            await setDoc(skillRef, {
              ...freshSkill,
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking: UI still renders truthful zeros without fabricating demo scores.
          }
        }
        if (activeUidRef.current === uid) {
          setSkillProfile(freshSkill);
          setSkillProfileError('');
        }
      }
    } catch {
      if (activeUidRef.current === uid) {
        // Never substitute fabricated default scores on database errors.
        setSkillProfile(null);
        setSkillProfileError('Could not load your skill progress from the database. Please retry.');
      }
    }
  }, []);

  const loadUserRecords = useCallback((firebaseUser) => {
    if (!firebaseUser) {
      activeUidRef.current = '';
      setProfile(null);
      setSkillProfile(null);
      setProfileError('');
      setSkillProfileError('');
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
    setSkillProfileError('');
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
          clearUserScopedBrowserCaches();
          activeUidRef.current = '';
          setUser(null);
          setProfile(null);
          setSkillProfile(null);
          setProfileError('');
          setSkillProfileError('');
          setProfileLoading(false);
          setAuthReady(true);
          return;
        }

        guestActiveRef.current = false;
        clearGuestSession();
        const isSwitchingUser = Boolean(activeUidRef.current && activeUidRef.current !== firebaseUser.uid);
        if (isSwitchingUser) {
          clearUserScopedBrowserCaches();
        }
        const needsReset = activeUidRef.current !== firebaseUser.uid;
        activeUidRef.current = firebaseUser.uid;
        setUser(firebaseUser);
        if (needsReset) {
          setProfile(null);
          setSkillProfile(null);
          setProfileError('');
          setSkillProfileError('');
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
    setSkillProfileError('');
    try {
      await authPersistenceReady;
      const result = await signInWithPopup(auth, googleProvider);
      if (activeUidRef.current && activeUidRef.current !== result.user.uid) {
        clearUserScopedBrowserCaches();
        setProfile(null);
        setSkillProfile(null);
      }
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
    setSkillProfileError('');
    try {
      await authPersistenceReady;
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name.trim()) {
        await updateProfile(cred.user, { displayName: name.trim().slice(0, 100) });
      }
      await sendEmailVerification(cred.user);
      clearUserScopedBrowserCaches();
      guestActiveRef.current = false;
      clearGuestSession();
      activeUidRef.current = cred.user.uid;
      setUser(cred.user);
      setProfile(null);
      setSkillProfile(null);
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
    setSkillProfileError('');
    try {
      await authPersistenceReady;
      const cred = await signInWithEmailAndPassword(auth, email, password);
      if (activeUidRef.current && activeUidRef.current !== cred.user.uid) {
        clearUserScopedBrowserCaches();
        setProfile(null);
        setSkillProfile(null);
      }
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
    setSkillProfileError('');
    try {
      clearUserScopedBrowserCaches();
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
        streakDays: 0,
        xp: 0,
      };
      setUser(guestUser);
      setProfile(guestProfile);
      setSkillProfile(buildInitialSkillDoc(session.uid));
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
    clearUserScopedBrowserCaches();
    inFlightLoadsRef.current.clear();
    activeUidRef.current = '';
    setAuthError('');
    setAuthErrorCode('');
    setProfileError('');
    setSkillProfileError('');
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
    const targetUid = user.uid;
    const ref = doc(db, 'users', targetUid);
    try {
      if (user.emailVerified) {
        await updateDoc(ref, { ...allowed, updatedAt: serverTimestamp() });
      }
      if (allowed.onboardingComplete === true) {
        markOnboardingCompletedLocally(targetUid);
      }
      if (activeUidRef.current === targetUid) {
        setProfile((prev) => ({ ...(prev || {}), ...allowed }));
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${targetUid}`);
    }
  }

  const applySkillProfile = useCallback((nextScores) => {
    if (!nextScores) return;
    const uid = activeUidRef.current;
    if (!uid) return;
    setSkillProfile(normalizeSkillProfile(nextScores, uid));
    setSkillProfileError('');
  }, []);

  async function saveSkillProfile(nextScores) {
    if (!user) return;
    const normalized = normalizeSkillProfile(nextScores, user.uid);
    const payload = {
      ownerId: user.uid,
      listeningLevel: normalized.listeningLevel,
      speakingLevel: normalized.speakingLevel,
      readingLevel: normalized.readingLevel,
      writingLevel: normalized.writingLevel,
      listeningScore: normalized.listeningScore,
      speakingScore: normalized.speakingScore,
      readingScore: normalized.readingScore,
      writingScore: normalized.writingScore,
      updatedAt: serverTimestamp(),
    };
    if (isGuestUser(user)) {
      setSkillProfile({ ...normalized, updatedAt: new Date().toISOString() });
      return;
    }
    const targetUid = user.uid;
    const ref = doc(db, 'studentSkillProfiles', targetUid);
    try {
      if (user.emailVerified) {
        await setDoc(ref, payload);
      }
      if (activeUidRef.current === targetUid) {
        setSkillProfile({ ...normalized, updatedAt: new Date().toISOString() });
        setSkillProfileError('');
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `studentSkillProfiles/${targetUid}`);
    }
  }

  const safeSkillProfile = useMemo(
    () => normalizeSkillProfile(skillProfile, user?.uid || ''),
    [skillProfile, user?.uid],
  );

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
        skillProfile: safeSkillProfile,
        hasLoadedSkillProfile: Boolean(skillProfile),
        skillProfileError,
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
        applySkillProfile,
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
