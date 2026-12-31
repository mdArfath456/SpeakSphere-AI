import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AudioLines, Languages, Mic, RefreshCw, Sparkles, Square, Volume2 } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { isGuestUser } from '../../lib/guestSession.js';
import { SUPPORTED_LANGUAGES } from '../../lib/lsrwEngine.js';
import { DIFFICULTY_MODES, EDUCATION_STAGES, resolveEducationStage } from '../../lib/questionEngine.js';
import {
  fetchOrGenerateLsrwActivity,
  saveLsrwActivityCompletion,
} from '../../services/lsrwActivityService.js';
import { createAudioRecorder } from '../../services/speechRecognitionService.js';
import { sendVoiceConversationTurn, transcribeAudioBlob } from '../../services/aiConversationService.js';
import { createVoicePlayer } from '../../services/textToSpeechService.js';
import { recordMistakeEntry, saveAiConversationLog } from '../../services/learningLabService.js';

const SPEAKING_MODES = [
  'Conversation Practice',
  'Pronunciation',
  'Role-Play Scenario',
  'Topic Challenge',
  'Self-Introduction',
  'Storytelling',
  'Debate Practice',
  'Interview Practice',
];

export function SpeakingModule() {
  const { user, profile, skillProfile, authReady, applySkillProfile } = useAuth();
  const [searchParams] = useSearchParams();
  const paramStage = searchParams.get('stage') || searchParams.get('track') || '';
  const defaultStage = resolveEducationStage(paramStage || profile?.educationStage, profile?.educationalCategory);

  const [stageId, setStageId] = useState(defaultStage.id);
  const [difficulty, setDifficulty] = useState('medium');
  const [activeMode, setActiveMode] = useState(SPEAKING_MODES[0]);
  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainNative, setExplainNative] = useState(
    Boolean(profile?.preferredLanguage && profile.preferredLanguage !== 'English'),
  );

  const [activity, setActivity] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [genMeta, setGenMeta] = useState('');

  const [responseText, setResponseText] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [localError, setLocalError] = useState('');
  const [showSample, setShowSample] = useState(false);

  const recorderRef = useRef(null);
  const playerRef = useRef(null);
  const initKeyRef = useRef('');

  useEffect(() => {
    recorderRef.current = createAudioRecorder();
    playerRef.current = createVoicePlayer({});
    return () => {
      recorderRef.current?.cancel();
      playerRef.current?.destroy();
    };
  }, []);

  const loadActivity = useCallback(async ({
    overrideStageId = stageId,
    overrideDifficulty = difficulty,
    overrideMode = activeMode,
    forceRegenerate = false,
  } = {}) => {
    if (!user?.uid) return;
    setError('');
    setLocalError('');
    setFeedback(null);
    setResponseText('');
    setShowSample(false);
    setLoading(true);
    setGenMeta('');

    const stage = resolveEducationStage(overrideStageId, profile?.educationalCategory);
    try {
      const res = await fetchOrGenerateLsrwActivity({
        uid: user.uid,
        skill: 'speaking',
        stageId: stage.id,
        stageLabel: stage.label,
        ageGroup: stage.ageGroup,
        programme: stage.programme,
        subject: 'English Speaking',
        level: skillProfile.speakingLevel || 'Intermediate',
        difficulty: overrideDifficulty === 'adaptive' ? 'medium' : overrideDifficulty,
        mode: overrideMode,
        forceRegenerate,
      });
      setActivity(res.activity);
      setGenMeta(res.cached ? 'Restored instantly' : `Generated in ${(res.latencyMs / 1000).toFixed(1)}s`);
    } catch (err) {
      setError(err?.message || 'Could not generate speaking exercise right now.');
    } finally {
      setLoading(false);
    }
  }, [user?.uid, profile?.educationalCategory, skillProfile.speakingLevel, stageId, difficulty, activeMode]);

  useEffect(() => {
    setActivity(null);
    setFeedback(null);
    setResponseText('');
    setShowSample(false);
    initKeyRef.current = '';
  }, [user?.uid]);

  useEffect(() => {
    if (!authReady || !user?.uid) return;
    const key = `${user.uid}:${stageId}:${difficulty}:${activeMode}`;
    if (initKeyRef.current === key) return;
    initKeyRef.current = key;
    loadActivity({ overrideStageId: stageId, overrideDifficulty: difficulty, overrideMode: activeMode });
  }, [authReady, user?.uid, stageId, difficulty, activeMode, loadActivity]);

  async function handleToggleRecording() {
    setLocalError('');
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    const started = await recorderRef.current.start({
      onError: (errObj) => {
        setRecording(false);
        setLocalError(errObj?.message || 'Microphone unavailable. You can type your response below.');
      },
      onComplete: async ({ blob, mimeType, durationMs }) => {
        setRecording(false);
        setTranscribing(true);
        try {
          const stt = await transcribeAudioBlob({ blob, mimeType, durationMs, language });
          if (stt?.transcript) {
            setResponseText((prev) => (prev ? `${prev} ${stt.transcript}` : stt.transcript));
          }
        } catch (err) {
          setLocalError(err?.message || 'Speech transcription failed. Please type your reply below.');
        } finally {
          setTranscribing(false);
        }
      },
    });
    if (started) setRecording(true);
  }

  async function handleAnalyze() {
    const trimmed = responseText.trim();
    if (trimmed.length < 6) {
      setLocalError('Speak or type at least one short sentence before requesting feedback.');
      return;
    }
    setLocalError('');
    setEvaluating(true);
    try {
      const result = await sendVoiceConversationTurn({
        message: trimmed,
        history: activity ? [{ role: 'assistant', content: `[${activeMode}] ${activity.prompt}` }] : [],
        language,
        level: skillProfile.speakingLevel,
        topic: `${activeMode}: ${activity?.title || 'Fluency'}`,
        explainInMyLanguage: explainNative,
        inputMode: 'voice',
      });
      setFeedback(result);

      const estimatedScore = result?.hasMistake ? 76 : 90;
      await saveLsrwActivityCompletion({
        user,
        skillProfile,
        skill: 'speaking',
        title: `Speaking (${activeMode}): ${activity?.title || 'Practice'}`,
        score: estimatedScore,
        minutes: 8,
        onSkillProfileUpdated: applySkillProfile,
      });

      if (user?.emailVerified || isGuestUser(user)) {
        saveAiConversationLog(user, {
          mode: 'tutor',
          title: `[Speaking Studio] ${activeMode}`.slice(0, 140),
          language: explainNative ? language : 'English',
          summary: String(result.reply || '').slice(0, 400),
        }).catch(() => {});

        if (result.hasMistake && result.correctedSentence) {
          recordMistakeEntry(user, {
            category: result.mistakeCategory || 'Speaking Grammar',
            original: trimmed,
            corrected: result.correctedSentence,
            explanation: result.explanation || '',
          }).catch(() => {});
        }
      }
    } catch (err) {
      setLocalError(err?.message || 'Could not analyze your speaking response right now.');
    } finally {
      setEvaluating(false);
    }
  }

  return (
    <AppShell title="Speaking Module">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Speaking Studio &amp; Voice Coaching</h1>
          <p className="page-subtitle">
            Speaking level: <strong>{skillProfile.speakingLevel}</strong> ({skillProfile.speakingScore}%) · Mode-specific speaking, pronunciation &amp; role-play exercises
          </p>
        </div>
        <Link to="/ai/live-voice" className="btn btn-primary btn-sm">
          <AudioLines size={15} aria-hidden="true" />
          <span>Open Live Voice Avatar (Maya)</span>
        </Link>
      </div>

      <div className="p4-mode-pills" role="tablist" aria-label="Speaking practice modes">
        {SPEAKING_MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={activeMode === m}
            className={`p4-mode-btn ${activeMode === m ? 'is-active' : ''}`}
            disabled={loading}
            onClick={() => {
              setActiveMode(m);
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
          <span>{loading ? 'Generating...' : 'Generate Fresh Prompt'}</span>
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
          message={`Generating a fresh ${activeMode} exercise for your class and level...`}
          subtitle="Includes scenario, target phrases, and pronunciation tips."
        />
      )}

      {!loading && activity && (
        <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }}>
            <div className="dq-meta-tags">
              <span className="dq-tag">{activity.mode}</span>
              <span className={`dq-tag diff-${activity.difficulty}`}>{activity.difficulty}</span>
              <span className="dq-tag">{activity.stageLabel}</span>
              {genMeta && <span className="meta-row">{genMeta}</span>}
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => playerRef.current?.play(activity.prompt, { mode: 'gemini', geminiVoice: 'Kore' })}
            >
              <Volume2 size={14} aria-hidden="true" />
              <span>Hear Prompt</span>
            </button>
          </div>

          <h2 style={{ fontSize: '1.25rem' }}>{activity.title}</h2>
          {activity.scenario && <div className="dq-context-box">{activity.scenario}</div>}
          <p style={{ fontSize: '1.08rem', lineHeight: 1.55 }}>{activity.prompt}</p>

          {Array.isArray(activity.instructions) && activity.instructions.length > 0 && (
            <ul className="track-list">
              {activity.instructions.map((ins, i) => <li key={i}>{ins}</li>)}
            </ul>
          )}

          {Array.isArray(activity.targetPhrases) && activity.targetPhrases.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {activity.targetPhrases.map((p, i) => (
                <span key={i} className="dq-tag" style={{ background: 'rgba(109,40,217,0.07)' }}>{p}</span>
              ))}
            </div>
          )}

          {Array.isArray(activity.pronunciationFocus) && activity.pronunciationFocus.length > 0 && (
            <div className="feedback-grid">
              {activity.pronunciationFocus.map((pf, i) => (
                <div key={`${pf.word}-${i}`} className="feedback-item">
                  <div className="feedback-label">Pronunciation Tip</div>
                  <strong>{pf.word}</strong> — {pf.tip}
                </div>
              ))}
            </div>
          )}

          <div className="audio-controls-bar" style={{ flexWrap: 'wrap', gap: 10 }}>
            <button
              type="button"
              className={`btn btn-sm ${recording ? 'btn-indigo' : 'btn-primary'}`}
              onClick={handleToggleRecording}
              disabled={transcribing || evaluating}
            >
              {recording ? (
                <>
                  <Square size={14} aria-hidden="true" />
                  <span>Stop Recording</span>
                </>
              ) : (
                <>
                  <Mic size={15} aria-hidden="true" />
                  <span>{transcribing ? 'Transcribing...' : 'Record with Microphone'}</span>
                </>
              )}
            </button>

            {activity.sampleResponse && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowSample((v) => !v)}
              >
                {showSample ? 'Hide Sample Answer' : 'Show Sample Answer'}
              </button>
            )}
          </div>

          {showSample && activity.sampleResponse && (
            <div className="dq-guidance-box">
              <strong>Sample Response:</strong>
              <p>{activity.sampleResponse}</p>
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="speak-transcript">Your spoken transcript</label>
            <textarea
              id="speak-transcript"
              className="field-textarea"
              value={responseText}
              onChange={(e) => setResponseText(e.target.value)}
              placeholder="Speak into your microphone or type your response here..."
            />
          </div>

          {localError && <div className="alert alert-error" role="alert">{localError}</div>}

          <div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAnalyze}
              disabled={evaluating || recording || transcribing}
            >
              {evaluating ? 'Analyzing your speech...' : 'Get AI Speaking Feedback'}
            </button>
          </div>

          {feedback && (
            <div className="voice-feedback-card">
              <div className="feedback-grid">
                <div className="feedback-item">
                  <div className="feedback-label">Original Transcript</div>
                  <div>{feedback.originalTranscript || responseText}</div>
                </div>
                {feedback.correctedSentence && (
                  <div className="feedback-item">
                    <div className="feedback-label">Corrected Sentence</div>
                    <div><strong>{feedback.correctedSentence}</strong></div>
                  </div>
                )}
                {feedback.naturalAlternative && (
                  <div className="feedback-item">
                    <div className="feedback-label">Better Alternative</div>
                    <div>{feedback.naturalAlternative}</div>
                  </div>
                )}
              </div>

              {feedback.reply && <p><strong>Coach reply:</strong> {feedback.reply}</p>}

              {feedback.explanation && (
                <p>
                  <strong>{explainNative ? `${language} Grammar Explanation:` : 'Grammar Explanation:'}</strong>{' '}
                  {feedback.explanation}
                </p>
              )}

              {Array.isArray(feedback.vocabularySuggestions) && feedback.vocabularySuggestions.length > 0 && (
                <div>
                  <strong>Vocabulary Suggestions:</strong>
                  <div className="feedback-vocab-list">
                    {feedback.vocabularySuggestions.map((v, i) => (
                      <div key={i}><strong>{v.word}</strong> — {v.meaning}</div>
                    ))}
                  </div>
                </div>
              )}

              {feedback.pronunciationNote && (
                <div className="feedback-pronunciation-note">
                  <strong>Pronunciation note:</strong> {feedback.pronunciationNote}
                </div>
              )}

              {feedback.followUpQuestion && (
                <div><strong>Next question:</strong> {feedback.followUpQuestion}</div>
              )}
            </div>
          )}
        </section>
      )}
    </AppShell>
  );
}
