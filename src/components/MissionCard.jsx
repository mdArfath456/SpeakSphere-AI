import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, Headphones, Mic, Play, Square, Volume2 } from 'lucide-react';
import { createVoicePlayer } from '../services/textToSpeechService.js';
import { createAudioRecorder } from '../services/speechRecognitionService.js';
import { transcribeAudioBlob } from '../services/aiConversationService.js';

export function MissionCard({
  mission,
  language = 'English',
  explainNative = false,
  onSubmitMission,
}) {
  const [answer, setAnswer] = useState(mission.userAnswer || '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [audioBusy, setAudioBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const playerRef = useRef(null);
  const captureRef = useRef(null);

  useEffect(() => {
    setAnswer(mission.userAnswer || '');
  }, [mission.id, mission.userAnswer]);

  useEffect(() => {
    return () => {
      playerRef.current?.stop();
      captureRef.current?.cancel?.();
    };
  }, []);

  const isCompleted = mission.status === 'completed' && mission.verified === true;
  const skillLabel = mission.skill ? mission.skill.charAt(0).toUpperCase() + mission.skill.slice(1) : 'Skill';

  async function handlePlayAudio() {
    if (!mission.passage) return;
    if (audioBusy) {
      playerRef.current?.stop();
      setAudioBusy(false);
      return;
    }
    setError('');
    setAudioBusy(true);
    playerRef.current?.stop();
    const player = createVoicePlayer({
      onStateChange: (st) => {
        if (st === 'idle' || st === 'ended' || st === 'error') {
          setAudioBusy(false);
        }
      },
    });
    playerRef.current = player;
    try {
      await player.play(mission.passage, { geminiVoice: 'Kore', rate: 0.96 });
    } catch {
      setAudioBusy(false);
      setError('Could not play listening audio right now. Please try again.');
    }
  }

  async function handleToggleRecording() {
    if (recording) {
      setRecording(false);
      captureRef.current?.stop?.();
      return;
    }

    setError('');
    const recorder = createAudioRecorder();
    captureRef.current = recorder;
    const started = await recorder.start({
      onError: (err) => {
        setError(err?.message || 'Could not access microphone. You can type your answer instead.');
        setRecording(false);
        setTranscribing(false);
      },
      onComplete: async (result) => {
        setRecording(false);
        setTranscribing(true);
        try {
          const stt = await transcribeAudioBlob({
            blob: result.blob,
            mimeType: result.mimeType,
            durationMs: result.durationMs,
            language: 'English',
          });
          if (stt?.transcript) {
            setAnswer((prev) => (prev ? `${prev} ${stt.transcript}` : stt.transcript));
          } else {
            setError('No clear speech detected. Please speak again or type your response.');
          }
        } catch (err) {
          setError(err?.message || 'Could not transcribe audio. You can type your response instead.');
        } finally {
          setTranscribing(false);
        }
      },
    });
    if (started) setRecording(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = answer.trim();
    if (trimmed.length < 5) {
      setError('Please write or record your response (at least 5 characters) before submitting.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      await onSubmitMission({
        mission,
        userAnswer: trimmed,
        language,
        explainNative,
      });
    } catch (err) {
      setError(err?.message || 'Could not evaluate this mission right now. Please retry.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <article className={`mission-card ${isCompleted ? 'is-completed' : ''}`}>
      <div className="mission-card-header">
        <div className="mission-meta-line">
          <span className="mission-skill-tag">{skillLabel}</span>
          <span>{mission.difficulty}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Clock size={12} aria-hidden="true" />
            {mission.estimatedMinutes || 6} min
          </span>
          <span className="mission-xp-tag">+{mission.xpReward || 50} XP</span>
        </div>
        {isCompleted && (
          <span className="mission-status-done" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <CheckCircle2 size={13} aria-hidden="true" />
            Verified +{mission.xpAwarded || 0} XP
          </span>
        )}
      </div>

      <h3 className="mission-title">{mission.title}</h3>
      <p className="mission-desc">{mission.description}</p>
      <div className="mission-instructions">
        <strong>Instructions:</strong> {mission.instructions}
      </div>

      {mission.skill === 'listening' && mission.passage && (
        <div className="lab-audio-row">
          <button
            type="button"
            className={`btn btn-sm ${audioBusy ? 'btn-indigo' : 'btn-secondary'}`}
            onClick={handlePlayAudio}
          >
            {audioBusy ? <Square size={13} aria-hidden="true" /> : <Headphones size={14} aria-hidden="true" />}
            <span>{audioBusy ? 'Stop audio' : 'Play Listening Audio'}</span>
          </button>
          <span className="meta-row" style={{ fontSize: '0.8rem' }}>
            Listen closely before answering below.
          </span>
        </div>
      )}

      {mission.skill === 'reading' && mission.passage && (
        <div className="surface-card-soft" style={{ padding: 14, fontSize: '0.9rem', lineHeight: 1.55 }}>
          {mission.passage}
        </div>
      )}

      <div style={{ fontSize: '0.92rem', color: 'var(--indigo-950)', fontWeight: 600 }}>
        {mission.prompt}
      </div>

      {!isCompleted ? (
        <form className="mission-workspace" onSubmit={handleSubmit}>
          {mission.skill === 'speaking' && (
            <div className="lab-audio-row">
              <button
                type="button"
                className={`btn btn-sm ${recording ? 'btn-indigo' : 'btn-secondary'}`}
                onClick={handleToggleRecording}
                disabled={transcribing || submitting}
              >
                {recording ? <Square size={13} aria-hidden="true" /> : <Mic size={14} aria-hidden="true" />}
                <span>
                  {recording
                    ? 'Stop & Transcribe'
                    : transcribing
                      ? 'Transcribing...'
                      : 'Record Spoken Response'}
                </span>
              </button>
              <span className="meta-row" style={{ fontSize: '0.8rem' }}>
                Or type your spoken response below.
              </span>
            </div>
          )}

          <textarea
            className="field-textarea"
            rows={3}
            aria-label={`Your submission for ${mission.title}`}
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            placeholder={mission.sampleHint || 'Type your response to submit for AI verification...'}
            disabled={submitting}
          />

          {error && <div className="alert alert-error">{error}</div>}

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <span className="meta-row" style={{ fontSize: '0.78rem' }}>
              XP is awarded only after AI evaluates your submission.
            </span>
            <button type="submit" className="btn btn-primary btn-sm" disabled={submitting || transcribing}>
              {submitting ? 'Evaluating...' : 'Submit for AI Verification'}
            </button>
          </div>
        </form>
      ) : (
        <div className="mission-feedback-box">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <strong>AI Verification Score</strong>
            <span className="mono" style={{ fontWeight: 700, color: 'var(--indigo-900)' }}>
              {mission.score ?? 0}% · {mission.aiFeedback?.verdict || 'Verified'}
            </span>
          </div>
          {mission.userAnswer && (
            <p style={{ color: 'var(--text-secondary)' }}>
              <strong>Your work:</strong> {mission.userAnswer}
            </p>
          )}
          {mission.aiFeedback?.feedback && (
            <p><strong>Feedback:</strong> {mission.aiFeedback.feedback}</p>
          )}
          {mission.aiFeedback?.correctedAnswer &&
            mission.aiFeedback.correctedAnswer.toLowerCase() !== 'none' && (
              <p><strong>Improved phrasing:</strong> {mission.aiFeedback.correctedAnswer}</p>
            )}
          {mission.aiFeedback?.nativeExplanation && explainNative && (
            <p style={{ color: 'var(--text-secondary)' }}>
              <strong>{language} note:</strong> {mission.aiFeedback.nativeExplanation}
            </p>
          )}
          {mission.skill === 'speaking' && mission.aiFeedback?.correctedAnswer && (
            <div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  try {
                    const p = createVoicePlayer();
                    await p.play(mission.aiFeedback.correctedAnswer, { geminiVoice: 'Kore' });
                  } catch {
                    // ignore
                  }
                }}
              >
                <Volume2 size={13} aria-hidden="true" />
                <span>Hear model phrasing</span>
              </button>
            </div>
          )}
        </div>
      )}
    </article>
  );
}
