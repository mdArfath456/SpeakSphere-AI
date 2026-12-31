import React, { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Compass, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { BrandMark } from '../components/BrandMark.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { MEDIA_ASSETS } from '../data/curriculum.js';
import { isSafeInternalPath, resolvePostLoginPath } from '../lib/authRedirect.js';

export function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    user,
    profile,
    authReady,
    profileLoading,
    profileError,
    authError,
    authErrorCode,
    authErrorSeverity,
    setAuthError,
    setAuthErrorCode,
    setAuthErrorSeverity,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    continueAsGuest,
    requestPasswordReset,
    retryLoadProfile,
    logout,
    getHomePath,
  } = useAuth();
  const initialModeParam = searchParams.get('mode');
  const resolvedParamMode = initialModeParam === 'register' || initialModeParam === 'forgot'
    ? initialModeParam
    : 'login';
  const [mode, setMode] = useState(resolvedParamMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);

  useEffect(() => {
    const paramMode = searchParams.get('mode');
    if (paramMode === 'register' || paramMode === 'forgot' || paramMode === 'login') {
      setMode(paramMode);
    }
  }, [searchParams]);

  const requestedFrom = typeof location.state?.from === 'string' && isSafeInternalPath(location.state.from)
    ? location.state.from
    : '';

  if (authReady && user && profileLoading) {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg-canvas)', padding: 24 }}>
        <p style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>Signing you in to SpeakSphere AI...</p>
      </main>
    );
  }

  if (authReady && user && !profile && profileError) {
    return (
      <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', background: 'var(--bg-canvas)', padding: 24 }}>
        <div className="surface-card" style={{ maxWidth: 460, textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h1 style={{ fontSize: '1.3rem', color: 'var(--indigo-950)' }}>Could not load your account</h1>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.94rem' }}>{profileError}</p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => retryLoadProfile()}>
              Retry
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => logout()}>
              Sign out
            </button>
          </div>
        </div>
      </main>
    );
  }

  if (authReady && user && profile) {
    const destination = resolvePostLoginPath({
      role: profile.role,
      onboardingComplete: profile.onboardingComplete !== false,
      requestedFrom,
      homePath: getHomePath(),
    });
    return <Navigate to={destination} replace />;
  }

  function switchMode(next) {
    setMode(next);
    setShowPassword(false);
    setNotice('');
    setAuthError('');
    setAuthErrorCode('');
    setAuthErrorSeverity?.('error');
  }

  async function handleGoogleLogin() {
    setSubmitting(true);
    setNotice('');
    try {
      await signInWithGoogle();
    } catch {
      // Surfaced via authError / authErrorSeverity
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEmailSubmit(e) {
    e.preventDefault();
    setNotice('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setAuthErrorSeverity?.('warning');
      setAuthError('Please enter your email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setAuthErrorSeverity?.('warning');
      setAuthError('Please enter a valid email address.');
      return;
    }
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        await requestPasswordReset(trimmedEmail);
        setNotice('Password reset instructions have been sent to your email address.');
      } else if (mode === 'register') {
        if (!name.trim() || password.length < 6) {
          setAuthErrorSeverity?.('warning');
          setAuthError('Enter your name and a password with at least 6 characters.');
          setSubmitting(false);
          return;
        }
        const res = await registerWithEmail(name, trimmedEmail, password);
        if (res && res.verificationSent === false) {
          setNotice('Account created! We could not send the verification email right now—please check back shortly.');
        } else {
          setNotice('Account created! Please check your inbox and verify your email before accessing cloud records.');
        }
      } else {
        await signInWithEmail(trimmedEmail, password);
      }
    } catch {
      // Surfaced via authError / authErrorSeverity
    } finally {
      setSubmitting(false);
    }
  }

  async function handleContinueAsGuest() {
    setGuestLoading(true);
    setNotice('');
    setAuthError('');
    setAuthErrorCode('');
    try {
      await continueAsGuest();
      navigate('/student', { replace: true });
    } catch {
      // Surfaced via authError
    } finally {
      setGuestLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-visual-panel">
        <div>
          <Link to="/" className="brand-lockup" style={{ color: '#ffffff' }}>
            <BrandMark size={30} inverted />
            <span>SpeakSphere AI</span>
          </Link>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div>
            <h1>Learn English. Practise Real Life. Build Confidence.</h1>
            <p>
              Sign in securely to access your personal four-skill LSRW workspace, AI English
              tutor, real-time voice conversations, and daily missions.
            </p>
          </div>
          <div className="media-frame auth-media-card">
            <img
              src={MEDIA_ASSETS.hero}
              alt="Learners practising English communication together"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>

        <div className="meta-row" style={{ color: 'rgba(255, 255, 255, 0.85)' }}>
          <span>Protected by Firebase Auth</span>
          <span className="meta-sep" style={{ color: 'rgba(255, 255, 255, 0.5)' }} aria-hidden="true">·</span>
          <span>Secure role-based access</span>
        </div>
      </div>

      <div className="auth-form-panel">
        <div className="auth-card">
          <div>
            <h2 className="auth-card-title">
              {mode === 'register'
                ? 'Create your learner account'
                : mode === 'forgot'
                  ? 'Reset your password'
                  : 'Sign in to SpeakSphere AI'}
            </h2>
            <p className="auth-card-sub" style={{ marginTop: 6 }}>
              {requestedFrom
                ? 'Sign in to continue to the page you requested.'
                : 'Continue with Google or use your email address to access your workspace.'}
            </p>
          </div>

          <div className="segmented-tabs" role="tablist" aria-label="Authentication mode" style={{ alignSelf: 'flex-start' }}>
            <button type="button" role="tab" aria-selected={mode === 'login'} className={`segmented-tab ${mode === 'login' ? 'is-active' : ''}`} onClick={() => switchMode('login')}>
              Sign In
            </button>
            <button type="button" role="tab" aria-selected={mode === 'register'} className={`segmented-tab ${mode === 'register' ? 'is-active' : ''}`} onClick={() => switchMode('register')}>
              Register
            </button>
            <button type="button" role="tab" aria-selected={mode === 'forgot'} className={`segmented-tab ${mode === 'forgot' ? 'is-active' : ''}`} onClick={() => switchMode('forgot')}>
              Reset Password
            </button>
          </div>

          {authError && (() => {
            const alertClass = authErrorSeverity === 'info'
              ? 'alert-info'
              : authErrorSeverity === 'warning'
                ? 'alert-warning'
                : 'alert-error';
            const roleAttr = authErrorSeverity === 'error' ? 'alert' : 'status';
            return (
              <div className={`alert ${alertClass} ss-alert-with-dismiss`} role={roleAttr} style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, width: '100%' }}>
                  <span>{authError}</span>
                  <button
                    type="button"
                    className="alert-dismiss-btn"
                    aria-label="Dismiss message"
                    onClick={() => {
                      setAuthError('');
                      setAuthErrorCode('');
                    }}
                  >
                    ×
                  </button>
                </div>
                {authErrorCode === 'auth/email-already-in-use' && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => switchMode('login')}>
                      Switch to Sign In
                    </button>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => switchMode('forgot')}>
                      Reset Password
                    </button>
                  </div>
                )}
              </div>
            );
          })()}
          {notice && <div className="alert alert-success" role="status"><span>{notice}</span></div>}

          <button
            type="button"
            className="btn btn-primary btn-lg"
            style={{ width: '100%' }}
            onClick={handleGoogleLogin}
            disabled={submitting}
          >
            {submitting ? 'Connecting...' : 'Continue with Google'}
          </button>

          <form onSubmit={handleEmailSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {mode === 'register' && (
              <div className="field-group">
                <label className="field-label" htmlFor="auth-name">Full name</label>
                <input id="auth-name" className="field-input" type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" />
              </div>
            )}
            <div className="field-group">
              <label className="field-label" htmlFor="auth-email">Email</label>
              <input id="auth-email" className="field-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </div>
            {mode !== 'forgot' && (
              <div className="field-group">
                <label className="field-label" htmlFor="auth-pass">Password</label>
                <div className="password-input-wrap">
                  <input
                    id="auth-pass"
                    className="field-input password-input"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                    title={showPassword ? 'Hide password' : 'Show password'}
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>
            )}
            <button type="submit" className="btn btn-secondary" disabled={submitting || guestLoading}>
              {mode === 'register'
                ? 'Create account with Email'
                : mode === 'forgot'
                  ? 'Send Reset Link'
                  : 'Sign in with Email'}
            </button>
          </form>

          <div className="auth-guest-divider" aria-hidden="true">
            <span>or explore right away</span>
          </div>

          <div className="auth-guest-box">
            <button
              type="button"
              className="btn btn-secondary auth-guest-btn"
              onClick={handleContinueAsGuest}
              disabled={submitting || guestLoading}
            >
              <Compass size={17} aria-hidden="true" />
              <span>{guestLoading ? 'Starting Guest Session...' : 'Continue as Guest'}</span>
            </button>
            <p className="auth-guest-note">
              Instant access to speaking, reading, writing, and AI tutors. Nothing is saved to any database.
            </p>
          </div>

          <div className="alert alert-info">
            <ShieldCheck size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>
              New accounts receive safe learner defaults. Administrator privileges are assigned only
              through verified platform administration.
            </span>
          </div>

          <div className="meta-row" style={{ justifyContent: 'space-between', paddingTop: 4 }}>
            <Link to="/" style={{ color: 'var(--violet-600)', fontWeight: 600 }}>
              Back to home
            </Link>
            <span>7 languages supported</span>
          </div>
        </div>
      </div>
    </div>
  );
}
