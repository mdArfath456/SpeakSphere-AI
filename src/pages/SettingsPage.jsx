import React, { useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { SUPPORTED_LANGUAGES } from '../lib/lsrwEngine.js';
import { fetchAgentStatus } from '../services/aiAgentService.js';
import { ContactSection } from '../components/ContactSection.jsx';
import { resolveProviderLabel } from '../lib/adminUsers.js';
import { useToast } from '../contexts/ToastContext.jsx';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../lib/errorHandler.js';

export function SettingsPage() {
  const { user, profile, updateUserProfile } = useAuth();
  const isSuperAdmin = profile?.role === 'super_admin';
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('ss_font_size') || 'normal');
  const [highContrast, setHighContrast] = useState(() => localStorage.getItem('ss_high_contrast') === 'true');
  const [dyslexic, setDyslexic] = useState(() => localStorage.getItem('ss_dyslexic') === 'true');
  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const { notifyError, notifySuccess } = useToast();
  const [savedNotice, setSavedNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [savingLang, setSavingLang] = useState(false);
  const [agentStatus, setAgentStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [statusCheckNonce, setStatusCheckNonce] = useState(0);

  useEffect(() => {
    if (profile?.preferredLanguage) {
      setLanguage(profile.preferredLanguage);
    }
  }, [profile?.preferredLanguage]);

  useEffect(() => {
    if (isSuperAdmin) return undefined;
    let active = true;
    setStatusError('');
    fetchAgentStatus({ verifyModel: true })
      .then((data) => {
        if (active) setAgentStatus(data);
      })
      .catch((err) => {
        if (active) {
          setStatusError(toUserFriendlyError(err, 'AI status check is temporarily unavailable.', { category: ERROR_CATEGORIES.AI }));
        }
      });
    return () => { active = false; };
  }, [isSuperAdmin, statusCheckNonce]);

  useEffect(() => {
    try {
      document.documentElement.setAttribute('data-font-size', fontSize);
      document.documentElement.setAttribute('data-high-contrast', String(highContrast));
      document.documentElement.setAttribute('data-dyslexic', String(dyslexic));
      localStorage.setItem('ss_font_size', fontSize);
      localStorage.setItem('ss_high_contrast', String(highContrast));
      localStorage.setItem('ss_dyslexic', String(dyslexic));
    } catch {
      // Ignore storage quota/privacy-mode errors safely
    }
  }, [fontSize, highContrast, dyslexic]);

  async function saveLanguage() {
    setSaveError('');
    setSavedNotice('');
    setSavingLang(true);
    try {
      await updateUserProfile({ preferredLanguage: language });
      const msg = `Tutor explanation language updated to ${language}.`;
      setSavedNotice(msg);
      notifySuccess(msg, 'Preference saved');
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'settings-save-language' });
      const msg = toUserFriendlyError(err, 'Could not save your language preference. Please try again.', { category: ERROR_CATEGORIES.DATABASE });
      setSaveError(msg);
      notifyError(err, { feature: 'settings-save-language', category: ERROR_CATEGORIES.DATABASE, fallback: msg, onRetry: saveLanguage, skipLog: true });
    } finally {
      setSavingLang(false);
    }
  }

  if (isSuperAdmin) {
    const providerLabel = resolveProviderLabel(user?.providerData?.[0]?.providerId || '');
    return (
      <AppShell title="Account Settings">
        <div className="page-header">
          <div>
            <h1 className="page-title">Account Settings</h1>
            <p className="page-subtitle">
              Review your Master Admin account details and display accessibility preferences.
            </p>
          </div>
        </div>

        <div className="dashboard-equal-col">
          <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2 className="card-title">Admin Account Details</h2>
            <div className="list-stack">
              <div className="list-row">
                <span className="list-row-sub">Full Name</span>
                <span className="list-row-title">{profile?.displayName || user?.displayName || 'Master Admin'}</span>
              </div>
              <div className="list-row">
                <span className="list-row-sub">Email Address</span>
                <span className="list-row-title">{profile?.email || user?.email || '—'}</span>
              </div>
              <div className="list-row">
                <span className="list-row-sub">Role</span>
                <span className="list-row-title">Master Admin</span>
              </div>
              <div className="list-row">
                <span className="list-row-sub">Sign-in Provider</span>
                <span className="list-row-title">{providerLabel}</span>
              </div>
              <div className="list-row">
                <span className="list-row-sub">Email Verification</span>
                <span className="list-row-title">{user?.emailVerified ? 'Verified' : 'Unverified'}</span>
              </div>
              <div className="list-row">
                <span className="list-row-sub">Firebase UID</span>
                <span className="list-row-title mono" style={{ fontSize: '0.8rem' }}>{user?.uid || '—'}</span>
              </div>
            </div>
          </section>

          <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <h2 className="card-title">Display accessibility</h2>
            <div className="field-group">
              <label className="field-label" htmlFor="set-font">Text size</label>
              <select id="set-font" className="field-select" value={fontSize} onChange={(e) => setFontSize(e.target.value)}>
                <option value="normal">Standard (100%)</option>
                <option value="large">Large (110%)</option>
                <option value="xlarge">Extra Large (120%)</option>
              </select>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.94rem' }}>
              <input type="checkbox" checked={highContrast} onChange={(e) => setHighContrast(e.target.checked)} />
              <span>High contrast borders and text</span>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.94rem' }}>
              <input type="checkbox" checked={dyslexic} onChange={(e) => setDyslexic(e.target.checked)} />
              <span>Extra letter and word spacing</span>
            </label>
          </section>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Accessibility & Preferences">
      <div className="page-header">
        <div>
          <h1 className="page-title">Accessibility &amp; learning preferences</h1>
          <p className="page-subtitle">
            Customize text legibility, contrast, spacing, and your preferred tutor explanation language.
          </p>
        </div>
      </div>

      {saveError && <div className="alert alert-error" role="alert">{saveError}</div>}
      {savedNotice && <div className="alert alert-success" role="status">{savedNotice}</div>}

      <div className="dashboard-equal-col">
        <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <h2 className="card-title">Display accessibility</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="set-font">Text size</label>
            <select id="set-font" className="field-select" value={fontSize} onChange={(e) => setFontSize(e.target.value)}>
              <option value="normal">Standard (100%)</option>
              <option value="large">Large (110%)</option>
              <option value="xlarge">Extra Large (120%)</option>
            </select>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.94rem' }}>
            <input type="checkbox" checked={highContrast} onChange={(e) => setHighContrast(e.target.checked)} />
            <span>High contrast borders and text</span>
          </label>

          <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.94rem' }}>
            <input type="checkbox" checked={dyslexic} onChange={(e) => setDyslexic(e.target.checked)} />
            <span>Extra letter and word spacing</span>
          </label>
        </section>

        <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <h2 className="card-title">Tutor explanation language</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="set-lang">Preferred language</label>
            <select id="set-lang" className="field-select" value={language} onChange={(e) => setLanguage(e.target.value)}>
              {SUPPORTED_LANGUAGES.map((lang) => (
                <option key={lang} value={lang}>{lang}</option>
              ))}
            </select>
          </div>
          <button type="button" className="btn btn-primary" disabled={savingLang} onClick={saveLanguage} style={{ alignSelf: 'flex-start' }}>
            {savingLang ? 'Saving...' : 'Save language preference'}
          </button>
        </section>
      </div>

      <section className="surface-card" style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 className="card-title">AI Agent Gateway (Read-only)</h2>
        <p className="page-subtitle">
          Credentials are managed securely on the server only. No API keys are stored or entered in the browser.
        </p>
        {statusError ? (
          <div className="alert alert-warning" role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{statusError}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setStatusCheckNonce((n) => n + 1)}>
              Retry
            </button>
          </div>
        ) : !agentStatus ? (
          <div className="meta-row">Checking gateway status…</div>
        ) : (
          <div className="list-stack">
            <div className="list-row">
              <div>
                <div className="list-row-title">Active primary text engine</div>
                <div className="list-row-sub">
                  {agentStatus.activePrimaryProvider === 'gemini'
                    ? `Google Gemini (${agentStatus.gemini?.model || 'configured'})`
                    : 'Not configured'}
                </div>
              </div>
              <span className="meta-row">
                {agentStatus.gemini?.configured ? 'Gemini Ready' : 'Awaiting Setup'}
              </span>
            </div>
            <div className="list-row">
              <div>
                <div className="list-row-title">Gemini model verification</div>
                <div className="list-row-sub">
                  {agentStatus.gemini?.modelVerification?.reason || 'Not verified yet.'}
                </div>
              </div>
            </div>
            <div className="list-row">
              <div>
                <div className="list-row-title">Voice &amp; audio pipeline (separate services)</div>
                <div className="list-row-sub">
                  Speech-to-text, text-to-speech, microphone capture, and animated avatar run via dedicated audio services.
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      <div style={{ marginTop: 18 }}>
        <ContactSection variant="compact" />
      </div>
    </AppShell>
  );
}
