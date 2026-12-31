import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Headphones, Languages, Mic, PenTool, RefreshCw, Sparkles } from 'lucide-react';
import { AppShell } from '../components/AppShell.jsx';
import { SpeakSphereLoader } from '../components/loader/SpeakSphereLoader.jsx';
import { DynamicQuestionCard } from '../components/DynamicQuestionCard.jsx';
import { useAuth } from '../contexts/AuthContext.jsx';
import { SUPPORTED_LANGUAGES, detectLearningGaps, generateStudyPlan } from '../lib/lsrwEngine.js';
import { CURRICULUM_TRACKS } from '../data/curriculumEngine.js';
import { DIFFICULTY_MODES, EDUCATION_STAGES, resolveEducationStage } from '../lib/questionEngine.js';
import { useModuleSession } from '../hooks/useModuleSession.js';

function findTrackMeta(stageId) {
  if (stageId === 'classes-1-2') return CURRICULUM_TRACKS.find((t) => t.id === 'school-1-2');
  if (stageId === 'classes-3-5') return CURRICULUM_TRACKS.find((t) => t.id === 'school-3-5');
  if (stageId === 'classes-6-8') return CURRICULUM_TRACKS.find((t) => t.id === 'school-6-8');
  if (stageId === 'classes-9-10') return CURRICULUM_TRACKS.find((t) => t.id === 'school-9-10');
  if (stageId === 'classes-11-12' || stageId === 'intermediate') return CURRICULUM_TRACKS.find((t) => t.id === 'school-11-12');
  if (stageId === 'undergraduate' || stageId === 'engineering') return CURRICULUM_TRACKS.find((t) => t.id === 'ug-1-4');
  if (stageId === 'postgraduate') return CURRICULUM_TRACKS.find((t) => t.id === 'pg');
  return CURRICULUM_TRACKS.find((t) => t.id === 'career');
}

export function CurriculumPage() {
  const { profile, skillProfile } = useAuth();
  const defaultStage = resolveEducationStage(profile?.educationStage, profile?.educationalCategory);

  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainNative, setExplainNative] = useState(
    Boolean(profile?.preferredLanguage && profile.preferredLanguage !== 'English')
  );

  const {
    stageId,
    setStageId,
    difficultyMode,
    setDifficultyMode,
    session,
    loading,
    error,
    loadSession,
    completeItem,
    questions,
  } = useModuleSession({
    scope: 'curriculum',
    initialStageId: defaultStage.id,
    count: 6,
    autoLoad: true,
  });

  const activeStage = EDUCATION_STAGES.find((s) => s.id === stageId) || defaultStage;
  const trackMeta = findTrackMeta(activeStage.id) || CURRICULUM_TRACKS[2];
  const gapReport = detectLearningGaps(skillProfile || {});
  const plan = generateStudyPlan(skillProfile || {});

  function handleSelectStage(nextStageId) {
    setStageId(nextStageId);
    loadSession({ overrideStageId: nextStageId });
  }

  return (
    <AppShell title="Curriculum Engine">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI-Powered Curriculum Engine</h1>
          <p className="page-subtitle">
            Explore all 12 educational stages with independent LSRW objectives, weekly targets, and dynamically generated Gemini activities.
          </p>
        </div>
        <Link to="/missions" className="btn btn-primary btn-sm">
          Daily Missions
        </Link>
      </div>

      {/* Educational Stage Selector (All 12 stages) */}
      <div className="p4-toolbar">
        <div className="p4-toolbar-group">
          <label className="p4-field">
            <span>Select Educational Class / Stage</span>
            <select
              className="field-select"
              value={stageId}
              onChange={(e) => handleSelectStage(e.target.value)}
            >
              {EDUCATION_STAGES.map((stage) => (
                <option key={stage.id} value={stage.id}>
                  {stage.label} · {stage.ageGroup}
                </option>
              ))}
            </select>
          </label>

          <label className="p4-field">
            <span>Difficulty Calibration</span>
            <select
              className="field-select"
              value={difficultyMode}
              onChange={(e) => {
                const next = e.target.value;
                setDifficultyMode(next);
                loadSession({ overrideDifficulty: next, forceRegenerate: true });
              }}
            >
              {DIFFICULTY_MODES.map((d) => (
                <option key={d.id} value={d.id}>{d.label}</option>
              ))}
            </select>
          </label>

          <button
            type="button"
            className={`toggle-control ${explainNative ? 'is-on' : ''}`}
            style={{ height: 36 }}
            aria-pressed={explainNative}
            onClick={() => setExplainNative((v) => !v)}
          >
            <Languages size={14} aria-hidden="true" />
            <span>Explain: {explainNative ? language : 'English'}</span>
          </button>

          {explainNative && (
            <label className="p4-field">
              <span>Language</span>
              <select
                className="field-select"
                style={{ minWidth: 120 }}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>{lang}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => loadSession({ forceRegenerate: true })}
          disabled={loading}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>Generate Fresh Class Set</span>
        </button>
      </div>

      {/* Stage Overview & Learning Progress */}
      <div className="kpi-grid" style={{ marginBottom: 18 }}>
        <div className="kpi-card">
          <span className="kpi-label">Active Stage</span>
          <span className="kpi-value" style={{ fontSize: '1.15rem' }}>{activeStage.label}</span>
          <span className="kpi-detail">{activeStage.programme} · {activeStage.ageGroup}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Weekly Target</span>
          <span className="kpi-value">{plan.weeklyGoalMinutes} min</span>
          <span className="kpi-detail">Priority: {gapReport.weakestSkill}</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Generated Activities</span>
          <span className="kpi-value">{session?.completedCount || 0}/{questions.length}</span>
          <span className="kpi-detail">Saved for today</span>
        </div>
        <div className="kpi-card">
          <span className="kpi-label">Avg LSRW Progress</span>
          <span className="kpi-value">{gapReport.averageScore}%</span>
          <span className="kpi-detail">Independent 4-skill tracking</span>
        </div>
      </div>

      {/* Four Independent LSRW Launch Cards */}
      <div className="p4-module-links">
        <Link to={`/learn/listening?stage=${activeStage.id}`} className="p4-module-link-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Headphones size={18} color="#635BFF" aria-hidden="true" />
            <span className="dq-tag">{skillProfile?.listeningScore ?? 0}%</span>
          </div>
          <strong>Listening Activities</strong>
          <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {skillProfile?.listeningLevel} · Playable AI audio &amp; quizzes
          </span>
        </Link>

        <Link to={`/learn/speaking?stage=${activeStage.id}`} className="p4-module-link-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Mic size={18} color="#8B7CFF" aria-hidden="true" />
            <span className="dq-tag">{skillProfile?.speakingScore ?? 0}%</span>
          </div>
          <strong>Speaking Activities</strong>
          <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {skillProfile?.speakingLevel} · Voice recorder, feedback &amp; Maya tutor
          </span>
        </Link>

        <Link to={`/learn/reading?stage=${activeStage.id}`} className="p4-module-link-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <BookOpen size={18} color="#3B82F6" aria-hidden="true" />
            <span className="dq-tag">{skillProfile?.readingScore ?? 0}%</span>
          </div>
          <strong>Reading Activities</strong>
          <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {skillProfile?.readingLevel} · Passages, WPM timer &amp; vocabulary
          </span>
        </Link>

        <Link to={`/learn/writing?stage=${activeStage.id}`} className="p4-module-link-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <PenTool size={18} color="#16A34A" aria-hidden="true" />
            <span className="dq-tag">{skillProfile?.writingScore ?? 0}%</span>
          </div>
          <strong>Writing Activities</strong>
          <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            {skillProfile?.writingLevel} · 7-point AI rubric &amp; side-by-side fixes
          </span>
        </Link>
      </div>

      {/* Stage Blueprint: Objectives, Grammar, Vocabulary & Communication */}
      <section className="surface-card" style={{ marginBottom: 20, display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
          <div>
            <h2 className="card-title">{activeStage.label} Curriculum Blueprint</h2>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
              {trackMeta.milestone}
            </p>
          </div>
          <Link to="/ai/live-voice" className="btn btn-secondary btn-sm">
            <Mic size={14} aria-hidden="true" />
            <span>Open Live Voice Tutor</span>
          </Link>
        </div>

        <div className="p4-compare-grid">
          <div className="p4-compare-box">
            <strong>Learning Objectives</strong>
            <ul className="track-list">
              {trackMeta.objectives.map((obj) => (
                <li key={obj}>{obj}</li>
              ))}
            </ul>
          </div>

          <div className="p4-compare-box">
            <strong>Grammar Focus</strong>
            <div className="chip-row" style={{ marginTop: 4 }}>
              {trackMeta.grammar.map((g) => (
                <span key={g} className="chip-item">{g}</span>
              ))}
            </div>
            <strong style={{ marginTop: 8 }}>Target Vocabulary</strong>
            <div className="chip-row" style={{ marginTop: 4 }}>
              {trackMeta.vocabulary.map((v) => (
                <span key={v} className="chip-item">{v}</span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* AI-Generated Class-Specific Activities (powered by centralized Phase 3 engine) */}
      <section aria-label="AI-generated curriculum activities">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 14 }}>
          <h2 style={{ fontSize: '1.2rem', color: 'var(--indigo-950)' }}>
            AI-Generated Activities for {activeStage.label}
          </h2>
          <span className="meta-row">
            Covering Listening, Speaking, Reading, Writing, Grammar &amp; Vocabulary
          </span>
        </div>

        {error && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 14 }}>
            {error}{' '}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ marginLeft: 8 }}
              onClick={() => loadSession({ forceRegenerate: false })}
            >
              Retry
            </button>
          </div>
        )}

        {loading && (
          <SpeakSphereLoader
            variant="module"
            message={`Generating personalized ${activeStage.label} curriculum activities...`}
            subtitle="Tailoring difficulty and contexts to your LSRW proficiency and learning history."
          />
        )}

        {!loading && questions.length > 0 && (
          <div className="dq-list">
            {questions.map((q, idx) => (
              <DynamicQuestionCard
                key={q.id}
                question={q}
                index={idx}
                language={language}
                explainInMyLanguage={explainNative}
                skillLevel={skillProfile?.[`${q.skill}Level`] || 'Intermediate'}
                onCompleted={completeItem}
              />
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
