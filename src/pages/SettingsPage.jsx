import React, { useEffect, useState } from 'react';
import { AppShell } from '../components/AppShell.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { SUPPORTED_LANGUAGES } from '../lib/lsrwEngine.js';
import { fetchAgentStatus } from '../services/aiAgentService.js';
import { ContactSection } from '../components/ContactSection.jsx';

export function SettingsPage() {
  const { profile, updateUserProfile } = useAuth();
  const [fontSize, setFontSize] = useState(() => localStorage.getItem('ss_font_size') || 'normal');
  const [highContrast, setHighContrast] = useState(() => localStorage.getItem('ss_high_contrast') === 'true');
  const [dyslexic, setDyslexic] = useState(() => localStorage.getItem('ss_dyslexic') === 'true');
  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [savedNotice, setSavedNotice] = useState('');
  const [agentStatus, setAgentStatus] = useState(null);
  const [statusError, setStatusError] = useState('');

  useEffect(() => {
    if (profile?.preferredLanguage) {
      setLanguage(profile.preferredLanguage);
    }
  }, [profile?.preferredLanguage]);

  useEffect(() => {
    let active = true;
    fetchAgentStatus({ verifyModel: true })
      .then((data) => {
        if (active) setAgentStatus(data);
      })
      .catch((err) => {
        if (active) setStatusError(err?.message || 'Status check unavailable.');
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-font-size', fontSize);
    document.documentElement.setAttribute('data-high-contrast', String(highContrast));
    document.documentElement.setAttribute('data-dyslexic', String(dyslexic));
    localStorage.setItem('ss_font_size', fontSize);
    localStorage.setItem('ss_high_contrast', String(highContrast));
    localStorage.setItem('ss_dyslexic', String(dyslexic));
  }, [fontSize, highContrast, dyslexic]);

  async function saveLanguage() {
    await updateUserProfile({ preferredLanguage: language });
    setSavedNotice(`Tutor explanation language updated to ${language}.`);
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

      {savedNotice && <div className="alert alert-success">{savedNotice}</div>}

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
          <button type="button" className="btn btn-primary" onClick={saveLanguage} style={{ alignSelf: 'flex-start' }}>
            Save language preference
          </button>
        </section>
      </div>

      <section className="surface-card" style={{ marginTop: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 className="card-title">AI Agent Gateway (Read-only)</h2>
        <p className="page-subtitle">
          Credentials are managed securely on the server only. No API keys are stored or entered in the browser.
        </p>
        {statusError ? (
          <div className="meta-row">{statusError}</div>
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
