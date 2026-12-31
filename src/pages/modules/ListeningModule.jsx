import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Languages, Play, RefreshCw, Sparkles, Square, Volume2 } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { LsrwQuestionList } from '../../components/LsrwQuestionList.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { SUPPORTED_LANGUAGES } from '../../lib/lsrwEngine.js';
import { DIFFICULTY_MODES, EDUCATION_STAGES, resolveEducationStage } from '../../lib/questionEngine.js';
import {
  fetchOrGenerateLsrwActivity,
  saveLsrwActivityCompletion,
  writeCachedLsrwActivity,
} from '../../services/lsrwActivityService.js';
import { createVoicePlayer } from '../../services/textToSpeechService.js';

const LISTENING_MODES = [
  'Audio Comprehension',
  'Everyday Dialogue',
  'Public Announcement',
  'Short Story Listening',
  'Workplace Briefing',
];

export function ListeningModule() {
  const { user, profile, skillProfile, authReady, applySkillProfile } = useAuth();
  const [searchParams] = useSearchParams();
  const paramStage = searchParams.get('stage') || searchParams.get('track') || '';
  const defaultStage = resolveEducationStage(paramStage || profile?.educationStage, profile?.educationalCategory);

  const [stageId, setStageId] = useState(defaultStage.id);
  const [difficulty, setDifficulty] = useState('medium');
  const [mode, setMode] = useState(LISTENING_MODES[0]);
  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainNative, setExplainNative] = useState(
    Boolean(profile?.preferredLanguage && profile.preferredLanguage !== 'English'),
  );
  const [rate, setRate] = useState(0.96);

  const [activity, setActivity] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showScript, setShowScript] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [audioEngine, setAudioEngine] = useState('none');
  const [audioNote, setAudioNote] = useState('');
  const [genMeta, setGenMeta] = useState('');

  const playerRef = useRef(null);
  const savedCompletionRef = useRef('');
  const initKeyRef = useRef('');

  useEffect(() => {
    playerRef.current = createVoicePlayer({
      onStateChange: (state) => setPlaying(state === 'speaking' || state === 'loading'),
      onEngineChange: (engine) => setAudioEngine(engine),
      onError: (msg) => setAudioNote(msg),
    });
    return () => playerRef.current?.destroy();
  }, []);

  const loadActivity = useCallback(async ({
    overrideStageId = stageId,
    overrideDifficulty = difficulty,
    overrideMode = mode,
    forceRegenerate = false,
  } = {}) => {
    if (!user?.uid) return;
    playerRef.current?.stop();
    setPlaying(false);
    setError('');
    setAudioNote('');
    setShowScript(false);
    setLoading(true);
    setGenMeta('');

    const stage = resolveEducationStage(overrideStageId, profile?.educationalCategory);
    try {
      const res = await fetchOrGenerateLsrwActivity({
        uid: user.uid,
        skill: 'listening',
        stageId: stage.id,
        stageLabel: stage.label,
        ageGroup: stage.ageGroup,
        programme: stage.programme,
        subject: 'English Listening',
        level: skillProfile.listeningLevel || 'Intermediate',
        difficulty: overrideDifficulty === 'adaptive' ? 'medium' : overrideDifficulty,
        mode: overrideMode,
        forceRegenerate,
      });
      setActivity(res.activity);
      setGenMeta(res.cached ? 'Restored instantly' : `Generated in ${(res.latencyMs / 1000).toFixed(1)}s`);
    } catch (err) {
      setError(err?.message || 'Could not generate listening activity right now.');
    } finally {
      setLoading(false);
    }
  }, [user?.uid, profile?.educationalCategory, skillProfile.listeningLevel, stageId, difficulty, mode]);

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

  async function handlePlayAudio() {
    if (!activity?.audioScript) return;
    setAudioNote('');
    if (playing) {
      playerRef.current?.stop();
      setPlaying(false);
      return;
    }
    await playerRef.current?.play(activity.audioScript, {
      mode: 'gemini',
      geminiVoice: 'Kore',
      lang: 'en-IN',
      rate,
    });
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
      { uid: user?.uid, skill: 'listening', stageId, difficulty, mode },
      updated,
    );

    const allDone = nextQuestions.every((q) => q.status === 'completed');
    if (allDone && savedCompletionRef.current !== activity.id) {
      savedCompletionRef.current = activity.id;
      const avg = Math.round(nextQuestions.reduce((s, q) => s + (Number(q.score) || 0), 0) / nextQuestions.length);
      saveLsrwActivityCompletion({
        user,
        skillProfile,
        skill: 'listening',
        title: `Listening: ${activity.title}`,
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
    <AppShell title="Listening Module">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Listening Comprehension &amp; Audio Scenarios</h1>
          <p className="page-subtitle">
            Listening level: <strong>{skillProfile.listeningLevel}</strong> ({skillProfile.listeningScore}%) · Playable Gemini audio matched directly to MCQ, True/False &amp; Short Answer questions
          </p>
        </div>
      </div>

      <div className="p4-mode-pills" role="tablist" aria-label="Listening exercise types">
        {LISTENING_MODES.map((m) => (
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

          <label className="p4-field">
            <span>Playback Speed</span>
            <select
              className="field-select"
              style={{ minWidth: 130 }}
              value={rate}
              onChange={(e) => setRate(Number(e.target.value))}
            >
              <option value={0.8}>0.8x (Slow)</option>
              <option value={0.96}>1.0x (Normal)</option>
              <option value={1.15}>1.2x (Brisk)</option>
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
          <span>{loading ? 'Generating...' : 'Generate New Audio Set'}</span>
        </button>
      </div>

      <div className="dq-session-banner">
        <span>
          <strong>Progress:</strong> {completedCount}/{totalCount} answered · Avg {avgScore}%
          {genMeta ? ` · ${genMeta}` : ''}
        </span>
        <span className="meta-row">
          Audio: {audioEngine === 'gemini-tts' ? 'Gemini TTS (Cached WAV)' : audioEngine === 'browser-tts' ? 'Browser Speech' : 'Ready'}
        </span>
      </div>

      {audioNote && <div className="alert alert-info" style={{ marginBottom: 14 }}>{audioNote}</div>}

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
          message="Generating fresh listening script & linked comprehension questions..."
          subtitle="Optimized fast Gemini generation — usually ready in 2–4 seconds."
        />
      )}

      {!loading && activity && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="dq-meta-tags">
              <span className="dq-tag">{activity.mode}</span>
              <span className={`dq-tag diff-${activity.difficulty}`}>{activity.difficulty}</span>
              <span className="dq-tag">{activity.stageLabel}</span>
              <span className="meta-row">~{activity.estimatedSeconds}s audio · {activity.wordCount} words</span>
            </div>

            <h2 style={{ fontSize: '1.25rem' }}>{activity.title}</h2>
            {activity.scenario && <p style={{ color: 'var(--text-muted)', fontSize: '0.94rem' }}>{activity.scenario}</p>}

            <div className="audio-controls-bar" style={{ flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={handlePlayAudio}>
                {playing ? <Square size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                <span>{playing ? 'Stop Audio' : 'Play Listening Audio'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowScript((v) => !v)}
              >
                {showScript ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                <span>{showScript ? 'Hide Transcript' : 'Show Transcript'}</span>
              </button>
              <span className="meta-row" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <Volume2 size={13} aria-hidden="true" />
                Listen carefully before answering the questions below
              </span>
            </div>

            {showScript ? (
              <div className="dq-context-box" style={{ lineHeight: 1.65 }}>
                {activity.audioScript}
              </div>
            ) : (
              <p style={{ fontSize: '0.88rem', fontStyle: 'italic', color: 'var(--text-muted)' }}>
                Transcript is hidden so you practice real listening first. Click Show Transcript anytime if you need help.
              </p>
            )}

            {Array.isArray(activity.keyVocabulary) && activity.keyVocabulary.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
                {activity.keyVocabulary.map((v, i) => (
                  <span key={`${v.word}-${i}`} className="dq-tag" style={{ background: 'rgba(109,40,217,0.06)' }}>
                    <strong>{v.word}:</strong> {v.meaning}
                  </span>
                ))}
              </div>
            )}
          </section>

          <LsrwQuestionList
            questions={activity.questions}
            passage={activity.audioScript}
            skill="listening"
            language={language}
            explainInMyLanguage={explainNative}
            skillLevel={skillProfile.listeningLevel}
            stageLabel={activity.stageLabel}
            onQuestionGraded={handleQuestionGraded}
          />
        </div>
      )}
    </AppShell>
  );
}
