import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Languages, RefreshCw, Sparkles } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { SUPPORTED_LANGUAGES } from '../../lib/lsrwEngine.js';
import { isGuestUser } from '../../lib/guestSession.js';
import { DIFFICULTY_MODES, EDUCATION_STAGES, resolveEducationStage } from '../../lib/questionEngine.js';
import {
  fetchOrGenerateLsrwActivity,
  saveLsrwActivityCompletion,
} from '../../services/lsrwActivityService.js';
import { evaluateWritingSubmission } from '../../services/aiEvaluationService.js';
import { recordMistakeEntry } from '../../services/learningLabService.js';

const WRITING_TYPES = [
  'Paragraph Writing',
  'Sentence Construction',
  'Grammar Correction',
  'Essays',
  'Guided Writing',
  'Emails',
  'Letters',
  'Professional Writing',
];

export function WritingModule() {
  const { user, profile, skillProfile, authReady, applySkillProfile } = useAuth();
  const [searchParams] = useSearchParams();
  const paramStage = searchParams.get('stage') || searchParams.get('track') || '';
  const defaultStage = resolveEducationStage(paramStage || profile?.educationStage, profile?.educationalCategory);

  const [stageId, setStageId] = useState(defaultStage.id);
  const [difficulty, setDifficulty] = useState('medium');
  const [writingType, setWritingType] = useState(WRITING_TYPES[0]);
  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainNative, setExplainNative] = useState(
    Boolean(profile?.preferredLanguage && profile.preferredLanguage !== 'English'),
  );

  const [activity, setActivity] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [genMeta, setGenMeta] = useState('');

  const [draft, setDraft] = useState('');
  const [review, setReview] = useState(null);
  const [evaluating, setEvaluating] = useState(false);
  const [localError, setLocalError] = useState('');
  const [showOutline, setShowOutline] = useState(false);
  const [revealedFixes, setRevealedFixes] = useState({});

  const initKeyRef = useRef('');

  const loadActivity = useCallback(async ({
    overrideStageId = stageId,
    overrideDifficulty = difficulty,
    overrideMode = writingType,
    forceRegenerate = false,
  } = {}) => {
    if (!user?.uid) return;
    setError('');
    setLocalError('');
    setReview(null);
    setDraft('');
    setShowOutline(false);
    setRevealedFixes({});
    setLoading(true);
    setGenMeta('');

    const stage = resolveEducationStage(overrideStageId, profile?.educationalCategory);
    try {
      const res = await fetchOrGenerateLsrwActivity({
        uid: user.uid,
        skill: 'writing',
        stageId: stage.id,
        stageLabel: stage.label,
        ageGroup: stage.ageGroup,
        programme: stage.programme,
        subject: 'English Writing',
        level: skillProfile.writingLevel || 'Intermediate',
        difficulty: overrideDifficulty === 'adaptive' ? 'medium' : overrideDifficulty,
        mode: overrideMode,
        forceRegenerate,
      });
      setActivity(res.activity);
      setGenMeta(res.cached ? 'Restored instantly' : `Generated in ${(res.latencyMs / 1000).toFixed(1)}s`);
    } catch (err) {
      setError(err?.message || 'Could not generate writing task right now.');
    } finally {
      setLoading(false);
    }
  }, [user?.uid, profile?.educationalCategory, skillProfile.writingLevel, stageId, difficulty, writingType]);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const key = `${user.uid}:${stageId}:${difficulty}:${writingType}`;
    if (initKeyRef.current === key) return;
    initKeyRef.current = key;
    loadActivity({ overrideStageId: stageId, overrideDifficulty: difficulty, overrideMode: writingType });
  }, [authReady, user?.uid, stageId, difficulty, writingType, loadActivity]);

  async function handleEvaluate() {
    const trimmed = draft.trim();
    if (trimmed.length < 12) {
      setLocalError('Please write at least 12 characters before evaluating.');
      return;
    }
    setLocalError('');
    setEvaluating(true);
    try {
      const data = await evaluateWritingSubmission({
        text: trimmed,
        taskType: `${writingType} (${activity?.stageLabel || defaultStage.label})`,
        level: skillProfile.writingLevel,
        language: explainNative ? language : 'English',
      });
      setReview(data);

      const overall = Math.max(0, Math.min(100, Math.round(Number(data.overallScore) || 70)));
      await saveLsrwActivityCompletion({
        user,
        skillProfile,
        skill: 'writing',
        title: `Writing (${writingType}): ${activity?.title || 'Practice'}`,
        score: overall,
        minutes: 12,
        onSkillProfileUpdated: applySkillProfile,
      });

      const firstFix = data.corrections?.[0];
      if ((user?.emailVerified || isGuestUser(user)) && firstFix?.original && firstFix?.suggested) {
        recordMistakeEntry(user, {
          category: writingType,
          original: firstFix.original,
          corrected: firstFix.suggested,
          explanation: firstFix.reason || '',
        }).catch(() => {});
      }
    } catch (err) {
      setLocalError(err?.message || 'Could not evaluate your writing right now.');
    } finally {
      setEvaluating(false);
    }
  }

  return (
    <AppShell title="Writing Studio">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Writing Studio &amp; 7-Point Rubric Review</h1>
          <p className="page-subtitle">
            Writing level: <strong>{skillProfile.writingLevel}</strong> ({skillProfile.writingScore}%) · Mode-specific assignments, grammar correction &amp; detailed AI evaluation
          </p>
        </div>
      </div>

      <div className="p4-mode-pills" role="tablist" aria-label="Writing task types">
        {WRITING_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={writingType === t}
            className={`p4-mode-btn ${writingType === t ? 'is-active' : ''}`}
            disabled={loading}
            onClick={() => {
              setWritingType(t);
              loadActivity({ overrideMode: t });
            }}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="p4-toolbar">
        <div className="p4-toolbar-group">
          <label className="p4-field">
            <span>Class / Educational Stage</span>
            <select
              className="field-select"
              value={stageId}
              disabled={loading}
              onChange={(e) => {
                const next = e.target.value;
                setStageId(next);
                loadActivity({ overrideStageId: next });
              }}
            >
              {EDUCATION_STAGES.map((stage) => (
                <option key={stage.id} value={stage.id}>{stage.label}</option>
              ))}
            </select>
          </label>

          <label className="p4-field">
            <span>Difficulty</span>
            <select
              className="field-select"
              value={difficulty}
              disabled={loading}
              onChange={(e) => {
                const next = e.target.value;
                setDifficulty(next);
                loadActivity({ overrideDifficulty: next, forceRegenerate: true });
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
          onClick={() => loadActivity({ forceRegenerate: true })}
          disabled={loading}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>{loading ? 'Generating...' : 'Generate Fresh Task'}</span>
        </button>
      </div>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 14 }}>
          {error}{' '}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ marginLeft: 8 }}
            onClick={() => loadActivity({ forceRegenerate: true })}
          >
            Retry
          </button>
        </div>
      )}

      {loading && (
        <SpeakSphereLoader
          variant="module"
          message={`Generating a fresh ${writingType} assignment tailored to your level...`}
          subtitle="Includes instructions, hints, grammar focus, and evaluation criteria."
        />
      )}

      {!loading && activity && (
        <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="dq-meta-tags">
            <span className="dq-tag">{activity.mode}</span>
            <span className={`dq-tag diff-${activity.difficulty}`}>{activity.difficulty}</span>
            <span className="dq-tag">{activity.stageLabel}</span>
            <span className="meta-row">Target: {activity.wordTarget}</span>
            {genMeta && <span className="meta-row">· {genMeta}</span>}
          </div>

          <h2 style={{ fontSize: '1.25rem' }}>{activity.title}</h2>
          {activity.context && <div className="dq-context-box">{activity.context}</div>}
          <p style={{ fontSize: '1.06rem', lineHeight: 1.55 }}>{activity.prompt}</p>

          {Array.isArray(activity.instructions) && activity.instructions.length > 0 && (
            <ul className="track-list">
              {activity.instructions.map((ins, i) => <li key={i}>{ins}</li>)}
            </ul>
          )}

          {Array.isArray(activity.sentencesToFix) && activity.sentencesToFix.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <strong>Sentences to Correct:</strong>
              {activity.sentencesToFix.map((s) => (
                <div key={s.id} className="feedback-item" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div><strong>Fix:</strong> {s.faulty}</div>
                  {s.hint && <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)' }}>Hint: {s.hint}</div>}
                  <div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => setRevealedFixes((prev) => ({ ...prev, [s.id]: !prev[s.id] }))}
                    >
                      {revealedFixes[s.id] ? 'Hide Answer' : 'Reveal Correction & Rule'}
                    </button>
                  </div>
                  {revealedFixes[s.id] && (
                    <div style={{ fontSize: '0.9rem' }}>
                      <strong>Corrected:</strong> {s.corrected}
                      {s.rule && <div style={{ color: 'var(--text-muted)' }}>Rule: {s.rule}</div>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            {activity.grammarFocus && <span className="dq-tag">Focus: {activity.grammarFocus}</span>}
            {activity.sampleOutline && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowOutline((v) => !v)}
              >
                {showOutline ? 'Hide Outline & Hints' : 'Show Outline & Hints'}
              </button>
            )}
          </div>

          {showOutline && (
            <div className="dq-guidance-box">
              {activity.sampleOutline && (
                <div>
                  <strong>Outline:</strong>
                  <p>{activity.sampleOutline}</p>
                </div>
              )}
              {Array.isArray(activity.hints) && activity.hints.length > 0 && (
                <div>
                  <strong>Helpful Hints:</strong>
                  <ul className="track-list">{activity.hints.map((h, i) => <li key={i}>{h}</li>)}</ul>
                </div>
              )}
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="writing-draft">Your writing draft</label>
            <textarea
              id="writing-draft"
              className="field-textarea"
              style={{ minHeight: 170 }}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write your sentences, paragraph, corrected versions, email, letter, or essay here..."
            />
          </div>

          {localError && <div className="alert alert-error" role="alert">{localError}</div>}

          <div>
            <button type="button" className="btn btn-primary" onClick={handleEvaluate} disabled={evaluating}>
              {evaluating ? 'Evaluating 7 writing dimensions...' : 'Evaluate with AI Writing Assistant'}
            </button>
          </div>

          {review && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="p4-score-grid">
                <div className="kpi-card"><span className="kpi-label">Overall</span><span className="kpi-value">{review.overallScore}%</span></div>
                <div className="kpi-card"><span className="kpi-label">Grammar</span><span className="kpi-value">{review.grammarScore}%</span></div>
                <div className="kpi-card"><span className="kpi-label">Vocabulary</span><span className="kpi-value">{review.vocabularyScore}%</span></div>
                <div className="kpi-card"><span className="kpi-label">Structure</span><span className="kpi-value">{review.sentenceStructureScore ?? review.grammarScore}%</span></div>
                <div className="kpi-card"><span className="kpi-label">Clarity</span><span className="kpi-value">{review.clarityScore}%</span></div>
                <div className="kpi-card"><span className="kpi-label">Relevance</span><span className="kpi-value">{review.relevanceScore ?? review.overallScore}%</span></div>
                <div className="kpi-card"><span className="kpi-label">Organization</span><span className="kpi-value">{review.organizationScore ?? review.clarityScore}%</span></div>
              </div>

              <div className="p4-compare-grid">
                <div className="p4-compare-box">
                  <strong>Original Writing (Preserved)</strong>
                  <p>{draft}</p>
                </div>
                <div className="p4-compare-box is-corrected">
                  <strong>Corrected &amp; Upgraded Writing</strong>
                  <p>{review.correctedText}</p>
                </div>
              </div>

              <div className="surface-card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <p><strong>Summary:</strong> {review.summary}</p>
                <p><strong>Explanation ({explainNative ? language : 'English'}):</strong> {review.nativeExplanation}</p>
                {Array.isArray(review.betterAlternatives) && review.betterAlternatives.length > 0 && (
                  <div>
                    <strong>Better Alternatives:</strong>
                    <ul className="track-list" style={{ marginTop: 4 }}>
                      {review.betterAlternatives.map((alt, i) => <li key={i}>{alt}</li>)}
                    </ul>
                  </div>
                )}
                {review.recommendedPractice && (
                  <p><strong>Recommended Next Practice:</strong> {review.recommendedPractice}</p>
                )}
              </div>

              {Array.isArray(review.corrections) && review.corrections.length > 0 && (
                <div className="data-table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Original Phrase</th>
                        <th>Suggested</th>
                        <th>Why</th>
                      </tr>
                    </thead>
                    <tbody>
                      {review.corrections.map((c, idx) => (
                        <tr key={`${c.original}-${idx}`}>
                          <td>{c.original}</td>
                          <td style={{ fontWeight: 600, color: 'var(--indigo-900)' }}>{c.suggested}</td>
                          <td>{c.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </AppShell>
  );
}
