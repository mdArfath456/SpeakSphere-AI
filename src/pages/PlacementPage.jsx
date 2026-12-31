import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { addDoc, collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AppShell } from '../components/AppShell.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { db } from '../firebase/config.js';
import { PLACEMENT_QUESTIONS } from '../data/curriculum.js';
import { isGuestUser } from '../lib/guestSession.js';
import { evaluatePlacementAnswers, generateStudyPlan, levelToCefrEstimate } from '../lib/lsrwEngine.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../lib/errorHandler.js';

export function PlacementPage() {
  const { user, saveSkillProfile, getHomePath } = useAuth();
  const navigate = useNavigate();

  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState({});
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [error, setError] = useState('');

  const currentQuestion = PLACEMENT_QUESTIONS[step];
  const progressPct = Math.round(((step + 1) / PLACEMENT_QUESTIONS.length) * 100);

  function selectOption(optionIdx) {
    setAnswers((prev) => ({ ...prev, [currentQuestion.id]: optionIdx }));
    setError('');
  }

  async function persistPlacementResults(computed) {
    if (!user || isGuestUser(user) || !user.emailVerified) return;
    setSaving(true);
    setSaveFailed(false);
    setError('');
    try {
      await saveSkillProfile(computed);

      await addDoc(collection(db, 'assessments'), {
        ownerId: user.uid,
        type: 'placement',
        listeningScore: computed.listeningScore,
        speakingScore: computed.speakingScore,
        readingScore: computed.readingScore,
        writingScore: computed.writingScore,
        createdAt: serverTimestamp(),
      });

      const plan = generateStudyPlan(computed);
      await setDoc(doc(db, 'learningPlans', user.uid), {
        ownerId: user.uid,
        focusSkill: plan.focusSkill,
        weeklyGoalMinutes: plan.weeklyGoalMinutes,
        summary: plan.summary,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'placement-save' });
      setSaveFailed(true);
      setError(toUserFriendlyError(err, 'Results calculated! Could not sync to cloud right now. Please try saving again.', { category: ERROR_CATEGORIES.DATABASE }));
    } finally {
      setSaving(false);
    }
  }

  async function finishAssessment() {
    const computed = evaluatePlacementAnswers(PLACEMENT_QUESTIONS, answers);
    setResult(computed);
    if (!user) return;
    if (isGuestUser(user)) {
      await saveSkillProfile(computed);
      setError('Calculated for your active Guest session only. Create a free account to save your placement profile permanently.');
      return;
    }
    if (!user.emailVerified) {
      setError('Results calculated locally. Verify your email address to save your placement profile to the cloud.');
      return;
    }
    await persistPlacementResults(computed);
  }

  function handleNext() {
    if (answers[currentQuestion.id] === undefined) {
      setError('Please choose an answer before continuing.');
      return;
    }
    if (step < PLACEMENT_QUESTIONS.length - 1) {
      setStep((s) => s + 1);
    } else {
      finishAssessment();
    }
  }

  if (result) {
    const plan = generateStudyPlan(result);
    return (
      <AppShell title="Placement Results">
        <div className="page-header">
          <div>
            <h1 className="page-title">Your individual LSRW profile is ready</h1>
            <p className="page-subtitle">
              Each skill is measured separately so your daily plan focuses where it helps most.
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => navigate(getHomePath())}>
            Go to Dashboard
          </button>
        </div>

        {error && (
          <div className="alert alert-warning" role="status" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>{error}</span>
            {saveFailed && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={saving}
                onClick={() => persistPlacementResults(result)}
              >
                {saving ? 'Saving...' : 'Retry Save'}
              </button>
            )}
          </div>
        )}

        <div className="skill-level-grid">
          {[
            { label: 'Listening', level: result.listeningLevel, score: result.listeningScore },
            { label: 'Speaking', level: result.speakingLevel, score: result.speakingScore },
            { label: 'Reading', level: result.readingLevel, score: result.readingScore },
            { label: 'Writing', level: result.writingLevel, score: result.writingScore },
          ].map((item) => (
            <div className="skill-card" key={item.label}>
              <span className="kpi-label">{item.label}</span>
              <span className="skill-card-score">{item.score}%</span>
              <span style={{ fontWeight: 700, color: 'var(--violet-700)' }}>{item.level}</span>
              <span className="meta-row">CEFR est. {levelToCefrEstimate(item.level)}</span>
              <div className="progress-track">
                <div className="progress-fill" style={{ transform: `scaleX(${Math.max(0, Math.min(1, item.score / 100))})` }} />
              </div>
            </div>
          ))}
        </div>
        <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: -8 }}>
          CEFR bands are educational reference estimates only, not official certification.
        </p>

        <div className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 className="card-title">Personalized learning plan</h2>
          <p style={{ color: 'var(--text-secondary)' }}>{plan.summary}</p>
          <div className="list-stack">
            {plan.schedule.map((item) => (
              <div className="list-row" key={item.day}>
                <div>
                  <div className="list-row-title">{item.day} · {item.task}</div>
                  <div className="list-row-sub">Focus: {item.skill}</div>
                </div>
                <span className="mono" style={{ fontSize: '0.84rem', color: 'var(--indigo-900)' }}>
                  {item.minutes} min
                </span>
              </div>
            ))}
          </div>
          {saving && <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Saving profile to Firestore...</p>}
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell title="LSRW Placement Assessment">
      <div className="page-header">
        <div>
          <h1 className="page-title">Four-skill placement assessment</h1>
          <p className="page-subtitle">
            Question {step + 1} of {PLACEMENT_QUESTIONS.length} · Skill: {currentQuestion.skill}
          </p>
        </div>
        <span className="mono" style={{ fontWeight: 600, color: 'var(--indigo-900)' }}>
          {progressPct}%
        </span>
      </div>

      <div className="progress-track">
        <div className="progress-fill" style={{ transform: `scaleX(${progressPct / 100})` }} />
      </div>

      <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
        <h2 style={{ fontSize: '1.18rem', lineHeight: 1.45 }}>{currentQuestion.prompt}</h2>

        <div className="quiz-option-list">
          {currentQuestion.options.map((opt, idx) => (
            <button
              key={opt}
              type="button"
              className={`quiz-option-btn ${answers[currentQuestion.id] === idx ? 'is-selected' : ''}`}
              onClick={() => selectOption(idx)}
            >
              {opt}
            </button>
          ))}
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            Previous
          </button>
          <button type="button" className="btn btn-primary" onClick={handleNext}>
            {step === PLACEMENT_QUESTIONS.length - 1 ? 'Generate LSRW Profile' : 'Next question'}
          </button>
        </div>
      </section>
    </AppShell>
  );
}
