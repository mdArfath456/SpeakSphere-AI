import React, { useEffect, useLayoutEffect, useRef } from 'react';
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
import { ErrorBoundary } from './components/ErrorBoundary.jsx';
import { OfflineBanner, PWAInstallPrompt } from './components/PWAInstallPrompt.jsx';
import {
  appScrollStore,
  getRouteScrollKey,
  resolveNavigationScrollAction,
} from './lib/scrollManager.js';
import { LandingPage } from './pages/LandingPage.jsx';
import { LoginPage } from './pages/LoginPage.jsx';
import { OnboardingPage } from './pages/OnboardingPage.jsx';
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
  formatLocationDestination,
  resolvePostLoginPath,
  resolveRouteAccess,
} from './lib/authRedirect.js';
import { StudentDashboard } from './pages/dashboards/StudentDashboard.jsx';
import { TeacherDashboard } from './pages/dashboards/TeacherDashboard.jsx';
import { ParentDashboard } from './pages/dashboards/ParentDashboard.jsx';
import { InstitutionAdminDashboard } from './pages/dashboards/InstitutionAdminDashboard.jsx';
import { SuperAdminDashboard } from './pages/dashboards/SuperAdminDashboard.jsx';

const NON_GUEST_ROLES = [
  'student',
  'learner',
  'teacher',
  'parent',
  'school_admin',
  'college_admin',
  'super_admin',
];

function AuthLoadingScreen({ message = 'Loading SpeakSphere AI...' }) {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg-canvas)', padding: 24 }}>
      <p style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{message}</p>
    </main>
  );
}

function ProfileRecoveryScreen({ error, onRetry, onLogout }) {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg-canvas)', padding: 24 }}>
      <div className="surface-card" style={{ maxWidth: 460, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 style={{ fontSize: '1.3rem', color: 'var(--indigo-950)' }}>Could not load your account</h1>
        <p style={{ color: 'var(--text-secondary)', fontSize: '0.94rem' }}>
          {error || 'We could not load your profile right now. Please retry.'}
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn btn-primary btn-sm" onClick={onRetry}>
            Retry
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onLogout}>
            Sign out
          </button>
        </div>
      </div>
    </main>
  );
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

function LegacyPlacementRedirect() {
  const { authReady, profileLoading, user, profile, getHomePath } = useAuth();
  if (!authReady || (user && profileLoading)) return <AuthLoadingScreen />;
  if (!user) return <Navigate to="/login" replace />;
  if (!profile) return <AuthLoadingScreen />;
  return <Navigate to={getHomePath()} replace />;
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
      <AuthProvider>
        <LiveVoiceProvider>
          <BrowserRouter>
            <ScrollManager />
            <OfflineBanner />
            <PWAInstallPrompt />
            <Routes>
            {/* Public */}
            <Route path="/" element={<PublicHomeRoute />} />
            <Route path="/login" element={<LoginPage />} />

            {/* Onboarding (legacy /placement safely redirects to home dashboard) */}
            <Route
              path="/onboarding"
              element={
                <ProtectedRoute allowedRoles={NON_GUEST_ROLES}>
                  <OnboardingPage />
                </ProtectedRoute>
              }
            />
            <Route path="/placement" element={<LegacyPlacementRedirect />} />

            {/* Role Dashboards */}
            <Route path="/student" element={<ProtectedRoute><StudentDashboard mode="student" /></ProtectedRoute>} />
            <Route path="/learner" element={<ProtectedRoute><StudentDashboard mode="learner" /></ProtectedRoute>} />
            <Route
              path="/teacher"
              element={
                <ProtectedRoute allowedRoles={['teacher', 'school_admin', 'college_admin', 'super_admin']}>
                  <TeacherDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/parent"
              element={
                <ProtectedRoute allowedRoles={['parent', 'super_admin']}>
                  <ParentDashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/school-admin"
              element={
                <ProtectedRoute allowedRoles={['school_admin', 'super_admin']}>
                  <InstitutionAdminDashboard type="school" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/college-admin"
              element={
                <ProtectedRoute allowedRoles={['college_admin', 'super_admin']}>
                  <InstitutionAdminDashboard type="college" />
                </ProtectedRoute>
              }
            />
            <Route
              path="/super-admin"
              element={
                <ProtectedRoute allowedRoles={['super_admin']}>
                  <SuperAdminDashboard />
                </ProtectedRoute>
              }
            />

            {/* Four LSRW Modules */}
            <Route path="/learn/listening" element={<ProtectedRoute><ListeningModule /></ProtectedRoute>} />
            <Route path="/learn/speaking" element={<ProtectedRoute><SpeakingModule /></ProtectedRoute>} />
            <Route path="/learn/reading" element={<ProtectedRoute><ReadingModule /></ProtectedRoute>} />
            <Route path="/learn/writing" element={<ProtectedRoute><WritingModule /></ProtectedRoute>} />

            {/* AI Labs & Intelligence */}
            <Route path="/ai/tutor" element={<ProtectedRoute><AITutorPage /></ProtectedRoute>} />
            <Route path="/ai/live-voice" element={<ProtectedRoute><LiveVoiceTutorPage /></ProtectedRoute>} />
            <Route path="/ai/simulator" element={<ProtectedRoute><SimulatorPage /></ProtectedRoute>} />
            <Route path="/ai/pronunciation" element={<ProtectedRoute><PronunciationLabPage /></ProtectedRoute>} />
            <Route path="/ai/writing-lab" element={<ProtectedRoute><WritingModule /></ProtectedRoute>} />
            <Route path="/ai/vocabulary" element={<ProtectedRoute><VocabularyPage /></ProtectedRoute>} />
            <Route path="/ai/mistakes" element={<ProtectedRoute><MistakeMemoryPage /></ProtectedRoute>} />
            <Route path="/ai/storyworld" element={<ProtectedRoute><StoryWorldPage /></ProtectedRoute>} />
            <Route path="/ai/debate-arena" element={<ProtectedRoute><DebateArenaPage /></ProtectedRoute>} />
            <Route path="/ai/planner" element={<ProtectedRoute><StudyPlannerPage /></ProtectedRoute>} />

            {/* Curriculum, Missions, Notifications, Passport & Preferences */}
            <Route path="/curriculum" element={<ProtectedRoute><CurriculumPage /></ProtectedRoute>} />
            <Route path="/missions" element={<ProtectedRoute><MissionsPage /></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
            <Route path="/passport" element={<ProtectedRoute><PassportPage /></ProtectedRoute>} />
            <Route
              path="/settings"
              element={
                <ProtectedRoute allowedRoles={NON_GUEST_ROLES}>
                  <SettingsPage />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<FallbackRouteRedirect />} />
            </Routes>
          </BrowserRouter>
        </LiveVoiceProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
