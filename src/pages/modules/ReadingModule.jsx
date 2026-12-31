import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BookMarked, Languages, RefreshCw, Sparkles } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { LsrwQuestionList } from '../../components/LsrwQuestionList.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { isGuestUser } from '../../lib/guestSession.js';
import { SUPPORTED_LANGUAGES, calculateReadingWpm } from '../../lib/lsrwEngine.js';
import { DIFFICULTY_MODES, EDUCATION_STAGES, resolveEducationStage } from '../../lib/questionEngine.js';
import { saveVocabularyWord } from '../../services/learningLabService.js';
import {
  fetchOrGenerateLsrwActivity,
  saveLsrwActivityCompletion,
  writeCachedLsrwActivity,
} from '../../services/lsrwActivityService.js';

const READING_MODES = [
  'Informational Article',
  'Short Story',
  'Science & Nature',
  'Everyday Dialogue',
  'Opinion & Essay',
];

export function ReadingModule() {
  const { user, profile, skillProfile, authReady, applySkillProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramStage = searchParams.get('stage') || searchParams.get('track') || '';
  const defaultStage = resolveEducationStage(paramStage || profile?.educationStage, profile?.educationalCategory);

  const [stageId, setStageId] = useState(defaultStage.id);
  const [difficulty, setDifficulty] = useState('medium');
  const [mode, setMode] = useState(READING_MODES[0]);
  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainNative, setExplainNative] = useState(
    Boolean(profile?.preferredLanguage && profile.preferredLanguage !== 'English'),
  );
  const [timerRunning, setTimerRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [quickWord, setQuickWord] = useState('');
  const [quickMeaning, setQuickMeaning] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  const [activity, setActivity] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [genMeta, setGenMeta] = useState('');

  const initKeyRef = useRef('');
  const savedCompletionRef = useRef('');

  const loadActivity = useCallback(async ({
    overrideStageId = stageId,
    overrideDifficulty = difficulty,
    overrideMode = mode,
    forceRegenerate = false,
  } = {}) => {
    if (!user?.uid) return;
    setError('');
    setLoading(true);
    setGenMeta('');
    setElapsedSeconds(0);
    setTimerRunning(false);

    const stage = resolveEducationStage(overrideStageId, profile?.educationalCategory);
    try {
      const res = await fetchOrGenerateLsrwActivity({
        uid: user.uid,
        skill: 'reading',
        stageId: stage.id,
        stageLabel: stage.label,
        ageGroup: stage.ageGroup,
        programme: stage.programme,
        subject: 'English Reading',
        level: skillProfile.readingLevel || 'Intermediate',
        difficulty: overrideDifficulty === 'adaptive' ? 'medium' : overrideDifficulty,
        mode: overrideMode,
        forceRegenerate,
      });
      setActivity(res.activity);
      setGenMeta(res.cached ? 'Restored instantly' : `Generated in ${(res.latencyMs / 1000).toFixed(1)}s`);
    } catch (err) {
      setError(err?.message || 'Could not generate reading passage right now.');
    } finally {
      setLoading(false);
    }
  }, [user?.uid, profile?.educationalCategory, skillProfile.readingLevel, stageId, difficulty, mode]);

  useEffect(() => {
    setActivity(null);
    savedCompletionRef.current = '';
    initKeyRef.current = '';
  }, [user?.uid]);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const key = `${user.uid}:${stageId}:${difficulty}:${mode}`;
    if (initKeyRef.current === key) return;
    initKeyRef.current = key;
    loadActivity({ overrideStageId: stageId, overrideDifficulty: difficulty, overrideMode: mode });
  }, [authReady, user?.uid, stageId, difficulty, mode, loadActivity]);

  useEffect(() => {
    if (!timerRunning) return undefined;
    const id = setInterval(() => setElapsedSeconds((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const wpm = elapsedSeconds > 0 && activity?.wordCount
    ? calculateReadingWpm(activity.wordCount, elapsedSeconds)
    : 0;

  async function saveWordToDeck(word, meaning, example = '') {
    const w = String(word || '').trim();
    const m = String(meaning || '').trim();
    if (!w || !m) return;
    setSavedNotice('');
    const guestMode = isGuestUser(user);
    if (!guestMode && !user?.emailVerified) {
      setSavedNotice('Sign in with a verified email to save words permanently.');
      return;
    }
    try {
      await saveVocabularyWord(user, {
        word: w.slice(0, 80),
        meaning: m.slice(0, 300),
        example: example || `Saved from Reading Module (${activity?.title || defaultStage.label})`,
      });
      setSavedNotice(
        guestMode
          ? `Added "${w}" to your temporary Guest Vocabulary Deck (not saved to database).`
          : `Saved "${w}" to your spaced-repetition Vocabulary Deck.`,
      );
    } catch {
      setSavedNotice('Could not save vocabulary word right now.');
    }
  }

  async function handleSaveVocab(e) {
    e.preventDefault();
    await saveWordToDeck(quickWord, quickMeaning);
    setQuickWord('');
    setQuickMeaning('');
  }

  function handleQuestionGraded(questionId, userAnswer, evaluation) {
    if (!activity) return;
    const nextQuestions = activity.questions.map((q) =>
      q.id === questionId
        ? { ...q, status: 'completed', userAnswer, score: evaluation.score, aiFeedback: evaluation }
        : q,
    );
    const updated = { ...activity, questions: nextQuestions };
    setActivity(updated);
    writeCachedLsrwActivity(
      { uid: user?.uid, skill: 'reading', stageId, difficulty, mode },
      updated,
    );

    const allDone = nextQuestions.every((q) => q.status === 'completed');
    if (allDone && savedCompletionRef.current !== activity.id) {
      savedCompletionRef.current = activity.id;
      const avg = Math.round(nextQuestions.reduce((s, q) => s + (Number(q.score) || 0), 0) / nextQuestions.length);
      saveLsrwActivityCompletion({
        user,
        skillProfile,
        skill: 'reading',
        title: `Reading: ${activity.title}`,
        score: avg,
        minutes: 8,
        onSkillProfileUpdated: applySkillProfile,
      });
    }
  }

  const completedCount = activity?.questions?.filter((q) => q.status === 'completed').length || 0;
  const totalCount = activity?.questions?.length || 0;
  const scoredItems = activity?.questions?.filter((q) => typeof q.score === 'number') || [];
  const avgScore = scoredItems.length > 0
    ? Math.round(scoredItems.reduce((s, q) => s + q.score, 0) / scoredItems.length)
    : 0;

  return (
    <AppShell title="Reading Module">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Reading Passages, Comprehension &amp; Vocabulary</h1>
          <p className="page-subtitle">
            Reading level: <strong>{skillProfile.readingLevel}</strong> ({skillProfile.readingScore}%) · Fresh passages with linked MCQ, True/False, Short Answer &amp; Vocabulary
          </p>
        </div>

        <div className="audio-controls-bar" style={{ padding: '8px 12px' }}>
          <span className="mono" style={{ fontSize: '0.88rem' }}>
            {elapsedSeconds}s {wpm > 0 ? `· ${wpm} WPM` : ''}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setTimerRunning((r) => !r)}
          >
            {timerRunning ? 'Pause Timer' : 'Start Timed Read'}
          </button>
        </div>
      </div>

      <div className="p4-mode-pills" role="tablist" aria-label="Reading genres">
        {READING_MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            className={`p4-mode-btn ${mode === m ? 'is-active' : ''}`}
            disabled={loading}
            onClick={() => {
              setMode(m);
              loadActivity({ overrideMode: m });
            }}
          >
            {m}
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
                setSearchParams({ stage: next }, { replace: true });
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
          className="btn btn-primary btn-sm"
          onClick={() => loadActivity({ forceRegenerate: true })}
          disabled={loading}
        >
          <RefreshCw size={14} aria-hidden="true" />
          <span>{loading ? 'Generating...' : 'Generate Fresh Reading Set'}</span>
        </button>
      </div>

      <form
        className="surface-card"
        style={{ marginBottom: 18, padding: 14, display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}
        onSubmit={handleSaveVocab}
      >
        <BookMarked size={18} color="var(--primary)" aria-hidden="true" />
        <input
          type="text"
          className="field-input"
          style={{ flex: '1 1 160px' }}
          placeholder="New word from passage..."
          value={quickWord}
          onChange={(e) => setQuickWord(e.target.value)}
        />
        <input
          type="text"
          className="field-input"
          style={{ flex: '2 1 240px' }}
          placeholder="Simple meaning..."
          value={quickMeaning}
          onChange={(e) => setQuickMeaning(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary btn-sm" disabled={!quickWord.trim() || !quickMeaning.trim()}>
          Save to Deck
        </button>
        {savedNotice && <span style={{ fontSize: '0.82rem', color: 'var(--state-success)', width: '100%' }}>{savedNotice}</span>}
      </form>

      <div className="dq-session-banner">
        <span>
          <strong>Progress:</strong> {completedCount}/{totalCount} answered · Avg {avgScore}%
          {genMeta ? ` · ${genMeta}` : ''}
        </span>
        <span className="meta-row">
          {activity ? `${activity.wordCount} words · ${activity.genre}` : 'Passage & comprehension ready'}
        </span>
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
          message="Generating a fresh reading passage, vocabulary & comprehension questions..."
          subtitle="Optimized fast Gemini generation — usually ready in 2–4 seconds."
        />
      )}

      {!loading && activity && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="dq-meta-tags">
              <span className="dq-tag">{activity.genre}</span>
              <span className={`dq-tag diff-${activity.difficulty}`}>{activity.difficulty}</span>
              <span className="dq-tag">{activity.stageLabel}</span>
              <span className="meta-row">{activity.wordCount} words</span>
            </div>

            <h2 style={{ fontSize: '1.3rem', lineHeight: 1.4 }}>{activity.title}</h2>
            <p style={{ lineHeight: 1.8, fontSize: '1.02rem', whiteSpace: 'pre-line' }}>
              {activity.passage}
            </p>

            {Array.isArray(activity.vocabulary) && activity.vocabulary.length > 0 && (
              <div className="feedback-grid" style={{ paddingTop: 8 }}>
                {activity.vocabulary.map((v, i) => (
                  <div key={`${v.word}-${i}`} className="feedback-item" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <strong>{v.word}</strong>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '2px 8px', fontSize: '0.75rem' }}
                        onClick={() => saveWordToDeck(v.word, v.meaning, v.example)}
                      >
                        Save
                      </button>
                    </div>
                    <div style={{ fontSize: '0.88rem' }}>{v.meaning}</div>
                    {v.example && <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>{v.example}</div>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <LsrwQuestionList
            questions={activity.questions}
            passage={activity.passage}
            skill="reading"
            language={language}
            explainInMyLanguage={explainNative}
            skillLevel={skillProfile.readingLevel}
            stageLabel={activity.stageLabel}
            onQuestionGraded={handleQuestionGraded}
          />
        </div>
      )}
    </AppShell>
  );
}
