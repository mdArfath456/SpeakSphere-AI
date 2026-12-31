import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Mic,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import { QUESTION_TYPES } from '../lib/questionEngine.js';
import { evaluateDynamicQuestionAnswer } from '../services/aiEvaluationService.js';
import { createAudioRecorder } from '../services/speechRecognitionService.js';
import { transcribeAudioBlob } from '../services/aiConversationService.js';
import { createVoicePlayer } from '../services/textToSpeechService.js';

function getTypeLabel(typeId) {
  return QUESTION_TYPES.find((t) => t.id === typeId)?.label || typeId;
}

export function DynamicQuestionCard({
  question,
  index,
  language = 'English',
  explainInMyLanguage = false,
  skillLevel = 'Intermediate',
  onCompleted,
}) {
  const [answer, setAnswer] = useState(question.userAnswer || '');
  const [selectedOptionIdx, setSelectedOptionIdx] = useState(-1);
  const [showTranscript, setShowTranscript] = useState(question.type !== 'listening_comprehension');
  const [showGuidance, setShowGuidance] = useState(false);

  const [evaluating, setEvaluating] = useState(false);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingAudio, setSpeakingAudio] = useState(false);

  // Follow-up conversation loop inside the card
  const [followUpAnswer, setFollowUpAnswer] = useState('');
  const [followUpEval, setFollowUpEval] = useState(null);
  const [evaluatingFollowUp, setEvaluatingFollowUp] = useState(false);

  const recorderRef = useRef(null);
  const playerRef = useRef(null);

  useEffect(() => {
    setAnswer(question.userAnswer || '');
    setSelectedOptionIdx(-1);
    setShowTranscript(question.type !== 'listening_comprehension');
    setError('');
    setFollowUpAnswer('');
    setFollowUpEval(null);
  }, [question.id, question.userAnswer, question.type]);

  useEffect(() => {
    recorderRef.current = createAudioRecorder();
    playerRef.current = createVoicePlayer({
      onStateChange: (state) => setSpeakingAudio(state === 'speaking' || state === 'loading'),
    });
    return () => {
      recorderRef.current?.cancel();
      playerRef.current?.destroy();
    };
  }, []);

  const isCompleted = question.status === 'completed' && Boolean(question.aiFeedback);
  const isMcq = question.type === 'mcq' && Array.isArray(question.options) && question.options.length > 0;
  const feedback = question.aiFeedback;

  function handleSelectOption(optIdx) {
    if (isCompleted) return;
    setSelectedOptionIdx(optIdx);
    setAnswer(question.options[optIdx] || '');
  }

  async function handlePlayAudioPrompt() {
    const script = question.context || question.question;
    if (!script || !playerRef.current) return;
    if (speakingAudio) {
      playerRef.current.stop();
      return;
    }
    await playerRef.current.play(script, { mode: 'gemini', geminiVoice: 'Kore', lang: 'en-IN' });
  }

  async function handleToggleMic() {
    setError('');
    if (recording) {
      recorderRef.current?.stop();
      return;
    }
    const started = await recorderRef.current.start({
      onError: (errObj) => {
        setRecording(false);
        setError(errObj?.message || 'Microphone unavailable. You can type your answer below.');
      },
      onComplete: async ({ blob, mimeType, durationMs }) => {
        setRecording(false);
        setTranscribing(true);
        try {
          const stt = await transcribeAudioBlob({ blob, mimeType, durationMs, language });
          if (stt?.transcript) {
            setAnswer((prev) => (prev ? `${prev} ${stt.transcript}` : stt.transcript));
          }
        } catch (err) {
          setError(err?.message || 'Could not transcribe audio. Please type your response below.');
        } finally {
          setTranscribing(false);
        }
      },
    });
    if (started) setRecording(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    const trimmed = String(answer || '').trim();
    if (!trimmed) {
      setError('Please select an option, speak, or type your answer before submitting.');
      return;
    }
    setError('');
    setEvaluating(true);
    try {
      const evaluation = await evaluateDynamicQuestionAnswer({
        question,
        userAnswer: trimmed,
        language,
        explainInMyLanguage,
        skillLevel,
        stageLabel: question.classLabel,
      });
      if (typeof onCompleted === 'function') {
        await onCompleted({ questionId: question.id, userAnswer: trimmed, evaluation });
      }
    } catch (err) {
      setError(err?.message || 'Could not evaluate your answer right now. Please try again.');
    } finally {
      setEvaluating(false);
    }
  }

  async function handleFollowUpSubmit(e) {
    e.preventDefault();
    const trimmed = followUpAnswer.trim();
    if (!trimmed || !feedback?.followUpQuestion) return;
    setError('');
    setEvaluatingFollowUp(true);
    try {
      const result = await evaluateDynamicQuestionAnswer({
        question: {
          ...question,
          question: feedback.followUpQuestion,
          type: 'short_answer',
          options: [],
          learningObjective: `Respond naturally to follow-up: ${feedback.followUpQuestion}`,
        },
        userAnswer: trimmed,
        language,
        explainInMyLanguage,
        skillLevel,
        stageLabel: question.classLabel,
      });
      setFollowUpEval(result);
    } catch (err) {
      setError(err?.message || 'Could not evaluate follow-up reply.');
    } finally {
      setEvaluatingFollowUp(false);
    }
  }

  const evalStateClass = !feedback
    ? ''
    : feedback.verdict === 'Strong'
      ? 'is-strong'
      : feedback.verdict === 'Needs Practice'
        ? 'is-needs-practice'
        : '';

  return (
    <article className={`dq-card ${isCompleted ? 'is-completed' : ''}`} id={`question-${question.id}`}>
      <header className="dq-card-head">
        <div className="dq-meta-tags">
          <span className="dq-tag">Q{index + 1} · {question.skill}</span>
          <span className="dq-tag">{getTypeLabel(question.type)}</span>
          <span className={`dq-tag diff-${question.difficulty}`}>{question.difficulty}</span>
          <span className="dq-tag">{question.classLabel}</span>
          {isCompleted && (
            <span className="dq-tag status-done">
              <CheckCircle2 size={12} aria-hidden="true" />
              Done · {question.score}%
            </span>
          )}
        </div>
        <span className="meta-row" style={{ gap: 5, display: 'inline-flex', alignItems: 'center' }}>
          <Clock size={13} aria-hidden="true" />
          ~{question.estimatedMinutes} min
        </span>
      </header>

      <div className="dq-topic">{question.topic}</div>

      {question.context && (
        <div className="dq-context-box">
          {question.type === 'listening_comprehension' && (
            <div className="dq-audio-row">
              <button type="button" className="btn btn-primary btn-sm" onClick={handlePlayAudioPrompt}>
                <Volume2 size={15} aria-hidden="true" />
                <span>{speakingAudio ? 'Stop Audio' : 'Play Listening Audio'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowTranscript((v) => !v)}
              >
                {showTranscript ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
                <span>{showTranscript ? 'Hide Transcript' : 'Show Transcript'}</span>
              </button>
            </div>
          )}
          {showTranscript ? (
            <p>{question.context}</p>
          ) : (
            <p style={{ fontStyle: 'italic', color: 'var(--text-muted)' }}>
              Tap Play Listening Audio above to hear this clip before answering (or reveal the transcript if needed).
            </p>
          )}
        </div>
      )}

      <p className="dq-question-text">{question.question}</p>

      <form className="dq-answer-area" onSubmit={handleSubmit}>
        {isMcq ? (
          <div className="dq-options-grid" role="radiogroup" aria-label="Answer choices">
            {question.options.map((opt, optIdx) => {
              const selected = isCompleted ? question.userAnswer === opt : selectedOptionIdx === optIdx;
              return (
                <button
                  key={optIdx}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={isCompleted || evaluating}
                  className={`dq-option-btn ${selected ? 'is-selected' : ''}`}
                  onClick={() => handleSelectOption(optIdx)}
                >
                  <span className="dq-option-letter">{String.fromCharCode(65 + optIdx)}</span>
                  <span>{opt}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <textarea
            className="dq-answer-textarea"
            aria-label={`Your answer for question ${index + 1}`}
            placeholder={
              question.skill === 'speaking'
                ? 'Tap Speak Answer to record your voice, or type your response here...'
                : 'Write your answer in clear English (different correct phrasings are accepted)...'
            }
            value={answer}
            onChange={(e) => setAnswer(e.target.value)}
            disabled={isCompleted || evaluating || transcribing}
          />
        )}

        {error && <div className="alert alert-error" role="alert">{error}</div>}

        <div className="dq-action-row">
          <div className="dq-action-left">
            {!isMcq && !isCompleted && (
              <button
                type="button"
                className={`btn btn-sm ${recording ? 'btn-primary' : 'btn-secondary'}`}
                onClick={handleToggleMic}
                disabled={evaluating || transcribing}
              >
                {recording ? (
                  <>
                    <Square size={14} aria-hidden="true" />
                    <span>Stop Recording</span>
                  </>
                ) : (
                  <>
                    <Mic size={14} aria-hidden="true" />
                    <span>{transcribing ? 'Transcribing...' : 'Speak Answer'}</span>
                  </>
                )}
              </button>
            )}

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowGuidance((v) => !v)}
            >
              {showGuidance ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
              <span>{showGuidance ? 'Hide Learning Objective' : 'Learning Objective & Criteria'}</span>
            </button>
          </div>

          {!isCompleted && (
            <button
              type="submit"
              className="btn btn-primary btn-sm"
              disabled={evaluating || recording || transcribing || !String(answer || '').trim()}
            >
              <Send size={14} aria-hidden="true" />
              <span>{evaluating ? 'Evaluating...' : 'Check Answer'}</span>
            </button>
          )}
        </div>
      </form>

      {showGuidance && (
        <div className="dq-guidance-box">
          <div>
            <strong>Learning Objective:</strong>
            <p>{question.learningObjective}</p>
          </div>
          <div>
            <strong>Evaluation Criteria:</strong>
            <p>{question.evaluationCriteria}</p>
          </div>
          <div>
            <strong>Answer Guidance:</strong>
            <p>{question.expectedAnswerGuidance}</p>
          </div>
        </div>
      )}

      {isCompleted && feedback && (
        <div className={`dq-eval-panel ${evalStateClass}`} role="status">
          <div className="dq-eval-head">
            <strong>{feedback.verdict} — AI Evaluation</strong>
            <span className="dq-score-pill">{feedback.score}%</span>
          </div>

          <p>{feedback.feedback}</p>

          {feedback.strengthNote && (
            <div><strong>What went well:</strong> {feedback.strengthNote}</div>
          )}

          {feedback.correctedAnswer && (
            <div><strong>Improved phrasing:</strong> {feedback.correctedAnswer}</div>
          )}

          {feedback.nativeExplanation && feedback.nativeExplanation !== feedback.feedback && (
            <div>
              <strong>{explainInMyLanguage ? `${language} explanation:` : 'Key takeaway:'}</strong>{' '}
              {feedback.nativeExplanation}
            </div>
          )}

          {Array.isArray(feedback.alternativeValidAnswers) && feedback.alternativeValidAnswers.length > 0 && (
            <div>
              <strong>Other accepted ways to answer:</strong>{' '}
              {feedback.alternativeValidAnswers.join(' · ')}
            </div>
          )}

          {feedback.followUpQuestion && (
            <div className="dq-followup-box">
              <strong>Follow-up question:</strong>
              <p>{feedback.followUpQuestion}</p>
              {!followUpEval ? (
                <form onSubmit={handleFollowUpSubmit} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    className="field-input"
                    style={{ flex: '1 1 220px' }}
                    aria-label="Reply to follow-up question"
                    placeholder="Try answering the follow-up..."
                    value={followUpAnswer}
                    onChange={(e) => setFollowUpAnswer(e.target.value)}
                    disabled={evaluatingFollowUp}
                  />
                  <button
                    type="submit"
                    className="btn btn-primary btn-sm"
                    disabled={evaluatingFollowUp || !followUpAnswer.trim()}
                  >
                    {evaluatingFollowUp ? 'Checking...' : 'Reply'}
                  </button>
                </form>
              ) : (
                <div style={{ fontSize: '0.86rem', color: 'var(--indigo-950)' }}>
                  <strong>Follow-up score: {followUpEval.score}% ({followUpEval.verdict})</strong> — {followUpEval.feedback}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </article>
  );
}
