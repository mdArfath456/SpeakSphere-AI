import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext.jsx';
import { LiveVoiceProvider } from './contexts/LiveVoiceContext.jsx';
import { ToastProvider, useToast } from './contexts/ToastContext.jsx';
import { ToastViewport } from './components/Toast/ToastViewport.jsx';
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { OfflineBanner, PWAInstallPrompt } from './components/PWAInstallPrompt.jsx';
import { OfflineFallback } from './components/OfflineFallback/OfflineFallback.jsx';
import { useNetworkStatus } from './hooks/useNetworkStatus.js';
import { SpeakSphereErrorScreen, SpeakSphereLoader } from './components/loader/SpeakSphereLoader.jsx';
import { ScrollRevealObserver } from './components/ScrollReveal/ScrollReveal.jsx';
import {
  appScrollStore,
  getRouteScrollKey,
  resolveNavigationScrollAction,
} from './lib/scrollManager.js';
import { LandingPage } from './pages/LandingPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { OnboardingPage } from './pages/OnboardingPage.jsx';
import { PlacementPage } from './pages/PlacementPage.jsx';
import { ListeningModule } from './pages/modules/ListeningModule.jsx';
import { SpeakingModule } from './pages/modules/SpeakingModule.jsx';
import { ReadingModule } from './pages/modules/ReadingModule.jsx';
import { WritingModule } from './pages/modules/WritingModule.jsx';
import { AITutorPage } from './pages/ai/AITutorPage.jsx';
import { LiveVoiceTutorPage } from './pages/ai/LiveVoiceTutorPage.jsx';
import { SimulatorPage } from './pages/ai/SimulatorPage.jsx';
import { PronunciationLabPage } from './pages/ai/PronunciationLabPage.jsx';
import { VocabularyPage } from './pages/ai/VocabularyPage.jsx';
import { MistakeMemoryPage } from './pages/ai/MistakeMemoryPage.jsx';
import { StoryWorldPage } from './pages/ai/StoryWorldPage.jsx';
import { DebateArenaPage } from './pages/ai/DebateArenaPage.jsx';
import { StudyPlannerPage } from './pages/ai/StudyPlannerPage.jsx';
import { PassportPage } from './pages/PassportPage.jsx';
import { SettingsPage } from './pages/SettingsPage.jsx';
import { CurriculumPage } from './pages/CurriculumPage.jsx';
import { MissionsPage } from './pages/MissionsPage.jsx';
import { NotificationsPage } from './pages/NotificationsPage.jsx';
import {
  LEARNER_AND_NON_ADMIN_ROLES,
  formatLocationDestination,
  resolvePostLoginPath,
  resolveRouteAccess,
} from './lib/authRedirect.js';
import { StudentDashboard } from './pages/dashboards/StudentDashboard.jsx';
import { SuperAdminDashboard } from './pages/dashboards/SuperAdminDashboard.jsx';

const NON_GUEST_SETTINGS_ROLES = [
  'student',
  'learner',
  'super_admin',
];

const NON_ADMIN_ONBOARDING_ROLES = [
  'student',
  'learner',
];

function AuthLoaderOverlay() {
  const { user, authReady, profileLoading } = useAuth();
  const isBusy = !authReady || Boolean(user && profileLoading);
  const [visible, setVisible] = useState(isBusy);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (isBusy) {
      setVisible(true);
      setExiting(false);
      return undefined;
    }

    if (!visible) return undefined;

    setExiting(true);
    const timer = window.setTimeout(() => {
      setVisible(false);
      setExiting(false);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [isBusy, visible]);

  if (!visible) return null;
  return <SpeakSphereLoader variant="fullscreen" exiting={exiting} />;
}

function ConnectivityGuard() {
  const { status, isOnline, backendUnavailable, checking, retryConnection } = useNetworkStatus();
  const { notifyWarning, notifySuccess } = useToast();
  const prevBackendDownRef = useRef(false);

  useEffect(() => {
    const downNow = Boolean(backendUnavailable && isOnline);
    if (downNow && !prevBackendDownRef.current) {
      notifyWarning(
        'Our server is temporarily unavailable. Your work stays safe while we reconnect.',
        'Service temporarily unavailable',
        retryConnection,
      );
    } else if (!downNow && prevBackendDownRef.current && isOnline) {
      notifySuccess('Connection restored. You are back online.', 'Connected');
    }
    prevBackendDownRef.current = downNow;
  }, [backendUnavailable, isOnline, notifySuccess, notifyWarning, retryConnection]);

  return (
    <>
      <OfflineBanner backendUnavailable={backendUnavailable && isOnline} />
      <OfflineFallback
        status={status}
        checking={checking}
        onRetry={retryConnection}
      />
    </>
  );
}

function AuthLoadingScreen() {
  return <div style={{ minHeight: '100vh', background: 'var(--bg-canvas)' }} aria-hidden="true" />;
}

function ProfileRecoveryScreen({ error, onRetry, onLogout }) {
  return <SpeakSphereErrorScreen error={error} onRetry={onRetry} onLogout={onLogout} />;
}

function PublicHomeRoute() {
  const { user, profile, authReady, profileLoading, profileError, getHomePath, retryLoadProfile, logout } = useAuth();

  if (!authReady || (user && profileLoading)) {
    return <AuthLoadingScreen />;
  }

  if (user && !profile && profileError) {
    return <ProfileRecoveryScreen error={profileError} onRetry={retryLoadProfile} onLogout={logout} />;
  }

  if (user && profile) {
    const destination = resolvePostLoginPath({
      role: profile.role,
      onboardingComplete: profile.onboardingComplete !== false,
      homePath: getHomePath(),
    });
    return <Navigate to={destination} replace />;
  }

  return <LandingPage />;
}

function ProtectedRoute({ allowedRoles, children }) {
  const {
    user,
    profile,
    authReady,
    profileLoading,
    profileError,
    getHomePath,
    retryLoadProfile,
    logout,
  } = useAuth();
  const location = useLocation();

  const access = resolveRouteAccess({
    authReady,
    profileLoading,
    user,
    profile,
    profileError,
    allowedRoles,
  });

  if (access === 'loading') {
    return <AuthLoadingScreen />;
  }

  if (access === 'unauthenticated') {
    const from = formatLocationDestination(location);
    return <Navigate to="/login" state={from ? { from } : undefined} replace />;
  }

  if (access === 'profile-error') {
    return <ProfileRecoveryScreen error={profileError} onRetry={retryLoadProfile} onLogout={logout} />;
  }

  if (access === 'suspended') {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg-canvas)', padding: 24 }}>
        <div className="surface-card" style={{ maxWidth: 460, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h1 style={{ fontSize: '1.35rem', color: 'var(--indigo-950)' }}>Account suspended</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
            Your account access has been paused by the administrator. Please contact support if you believe this is a mistake.
          </p>
          <button type="button" className="btn btn-primary btn-sm" style={{ alignSelf: 'center' }} onClick={() => logout()}>
            Sign out
          </button>
        </div>
      </main>
    );
  }

  if (access === 'forbidden') {
    return <Navigate to={getHomePath()} replace />;
  }

  return children;
}

function FallbackRouteRedirect() {
  const { authReady, profileLoading, user, profile, getHomePath } = useAuth();
  if (!authReady || (user && profileLoading)) return <AuthLoadingScreen />;
  if (user && profile) return <Navigate to={getHomePath()} replace />;
  return <Navigate to="/" replace />;
}

function ScrollManager() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const currentKey = getRouteScrollKey(location);
  const prevKeyRef = useRef(currentKey);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    const onScroll = () => {
      appScrollStore.saveRouteScroll(prevKeyRef.current, window.scrollY);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useLayoutEffect(() => {
    if (typeof window === 'undefined') return;
    const prevKey = prevKeyRef.current;
    prevKeyRef.current = currentKey;

    const action = resolveNavigationScrollAction({
      action: navigationType,
      prevKey,
      nextKey: currentKey,
      hash: location.hash,
      savedPositions: appScrollStore.snapshotRoutePositions(),
      currentScrollY: window.scrollY,
    });

    if (action.type === 'hash' && action.target) {
      const targetEl = document.getElementById(action.target.slice(1));
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      return;
    }

    if (action.type === 'restore' && typeof action.top === 'number') {
      const restoreTarget = action.top;
      window.scrollTo({ top: restoreTarget, behavior: 'instant' });
      // Re-apply once layout settles in case async route content extends page height
      const rafId = window.requestAnimationFrame(() => {
        if (document.documentElement.scrollHeight >= restoreTarget) {
          window.scrollTo({ top: restoreTarget, behavior: 'instant' });
        }
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    // Preserve current scroll position when navigating between workspace sections
    appScrollStore.saveRouteScroll(currentKey, window.scrollY);
    return undefined;
  }, [currentKey, location.hash, navigationType]);

  return null;
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <AuthProvider>
          <LiveVoiceProvider>
            <BrowserRouter>
              <ScrollManager />
              <ScrollRevealObserver />
              <ConnectivityGuard />
              <PWAInstallPrompt />
              <AuthLoaderOverlay />
              <ToastViewport />
              <Routes>
            {/* Public */}
            <Route path="/" element={<PublicHomeRoute />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Onboarding & 4-Skill Placement Check */}
            <Route
              path="/onboarding"
              element={
                <ProtectedRoute allowedRoles={NON_ADMIN_ONBOARDING_ROLES}>
                  <OnboardingPage />
                </ProtectedRoute>
              }
            />
            <Route
              path="/placement"
              element={
                <ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}>
                  <PlacementPage />
                </ProtectedRoute>
              }
            />

            {/* Role Dashboards */}
            <Route
              path="/student"
              element={
                <ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}>
                  <StudentDashboard mode="student" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/learner"
              element={
                <ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}>
                  <StudentDashboard mode="learner" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin"
              element={
                <ProtectedRoute allowedRoles={['super_admin']}>
                  <SuperAdminDashboard section="overview" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin/users"
              element={
                <ProtectedRoute allowedRoles={['super_admin']}>
                  <SuperAdminDashboard section="users" />
                </ProtectedRoute>
              }
            />

            {/* Four LSRW Modules */}
            <Route path="/learn/listening" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><ListeningModule /></ProtectedRoute>} />
            <Route path="/learn/speaking" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><SpeakingModule /></ProtectedRoute>} />
            <Route path="/learn/reading" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><ReadingModule /></ProtectedRoute>} />
            <Route path="/learn/writing" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><WritingModule /></ProtectedRoute>} />

            {/* AI Labs & Intelligence */}
            <Route path="/ai/tutor" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><AITutorPage /></ProtectedRoute>} />
            <Route path="/ai/live-voice" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><LiveVoiceTutorPage /></ProtectedRoute>} />
            <Route path="/ai/simulator" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><SimulatorPage /></ProtectedRoute>} />
            <Route path="/ai/pronunciation" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><PronunciationLabPage /></ProtectedRoute>} />
            <Route path="/ai/writing-lab" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><WritingModule /></ProtectedRoute>} />
            <Route path="/ai/vocabulary" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><VocabularyPage /></ProtectedRoute>} />
            <Route path="/ai/mistakes" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><MistakeMemoryPage /></ProtectedRoute>} />
            <Route path="/ai/storyworld" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><StoryWorldPage /></ProtectedRoute>} />
            <Route path="/ai/debate-arena" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><DebateArenaPage /></ProtectedRoute>} />
            <Route path="/ai/planner" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><StudyPlannerPage /></ProtectedRoute>} />

            {/* Curriculum, Missions, Notifications, Passport & Preferences */}
            <Route path="/curriculum" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><CurriculumPage /></ProtectedRoute>} />
            <Route path="/missions" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><MissionsPage /></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><NotificationsPage /></ProtectedRoute>} />
            <Route path="/passport" element={<ProtectedRoute allowedRoles={LEARNER_AND_NON_ADMIN_ROLES}><PassportPage /></ProtectedRoute>} />
            <Route
              path="/settings"
              element={
                <ProtectedRoute allowedRoles={NON_GUEST_SETTINGS_ROLES}>
                  <SettingsPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<FallbackRouteRedirect />} />
              </Routes>
            </BrowserRouter>
          </LiveVoiceProvider>
        </AuthProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}
