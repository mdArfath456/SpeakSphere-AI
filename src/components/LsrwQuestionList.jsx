import React, { useState } from 'react';
import { CheckCircle2, Send } from 'lucide-react';
import { evaluateLsrwActivityAnswer } from '../services/lsrwActivityService.js';

function getTypeBadge(type) {
  if (type === 'mcq') return 'Multiple Choice';
  if (type === 'true_false') return 'True / False';
  return 'Short Answer';
}

export function LsrwQuestionList({
  questions = [],
  passage = '',
  skill = 'reading',
  language = 'English',
  explainInMyLanguage = false,
  skillLevel = 'Intermediate',
  stageLabel = 'Learner',
  onQuestionGraded,
}) {
  const [drafts, setDrafts] = useState({});
  const [busyId, setBusyId] = useState('');
  const [errors, setErrors] = useState({});

  async function handleSubmit(q) {
    const answer = String(drafts[q.id] ?? q.userAnswer ?? '').trim();
    if (!answer) {
      setErrors((prev) => ({ ...prev, [q.id]: 'Please select or enter an answer first.' }));
      return;
    }
    setErrors((prev) => ({ ...prev, [q.id]: '' }));
    setBusyId(q.id);
    try {
      const evaluation = await evaluateLsrwActivityAnswer({
        question: q,
        passage,
        userAnswer: answer,
        language,
        explainInMyLanguage,
        level: skillLevel,
        stageLabel,
      });
      onQuestionGraded?.(q.id, answer, evaluation);
    } catch (err) {
      setErrors((prev) => ({ ...prev, [q.id]: err?.message || 'Could not grade answer right now.' }));
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="dq-list">
      {questions.map((q, idx) => {
        const isDone = q.status === 'completed' && Boolean(q.aiFeedback);
        const isObjective = q.type === 'mcq' || q.type === 'true_false';
        const selected = isDone ? q.userAnswer : (drafts[q.id] ?? '');
        const fb = q.aiFeedback;
        const evalClass = !fb
          ? ''
          : fb.verdict === 'Strong'
            ? 'is-strong'
            : fb.verdict === 'Needs Practice'
              ? 'is-needs-practice'
              : '';

        return (
          <article key={q.id} className={`dq-card ${isDone ? 'is-completed' : ''}`}>
            <header className="dq-card-head">
              <div className="dq-meta-tags">
                <span className="dq-tag">Q{idx + 1} · {skill}</span>
                <span className="dq-tag">{getTypeBadge(q.type)}</span>
                {isDone && (
                  <span className="dq-tag status-done">
                    <CheckCircle2 size={12} aria-hidden="true" />
                    Done · {q.score}%
                  </span>
                )}
              </div>
            </header>

            <p className="dq-question-text">{q.question}</p>

            {isObjective && Array.isArray(q.options) && q.options.length > 0 ? (
              <div className="dq-options-grid" role="radiogroup" aria-label={`Choices for question ${idx + 1}`}>
                {q.options.map((opt, optIdx) => {
                  const isPicked = selected === opt;
                  return (
                    <button
                      key={`${q.id}-opt-${optIdx}`}
                      type="button"
                      role="radio"
                      aria-checked={isPicked}
                      disabled={isDone || busyId === q.id}
                      className={`dq-option-btn ${isPicked ? 'is-selected' : ''}`}
                      onClick={() => {
                        setDrafts((prev) => ({ ...prev, [q.id]: opt }));
                        setErrors((prev) => ({ ...prev, [q.id]: '' }));
                      }}
                    >
                      <span className="dq-option-letter">
                        {q.type === 'true_false' ? (optIdx === 0 ? 'T' : 'F') : String.fromCharCode(65 + optIdx)}
                      </span>
                      <span>{opt}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <textarea
                className="dq-answer-textarea"
                aria-label={`Answer for question ${idx + 1}`}
                placeholder="Write a clear short answer based on what you heard or read..."
                value={selected}
                onChange={(e) => setDrafts((prev) => ({ ...prev, [q.id]: e.target.value }))}
                disabled={isDone || busyId === q.id}
              />
            )}

            {errors[q.id] && <div className="alert alert-error" role="alert">{errors[q.id]}</div>}

            {!isDone && (
              <div className="dq-action-row" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => handleSubmit(q)}
                  disabled={busyId === q.id || !String(selected || '').trim()}
                >
                  <Send size={14} aria-hidden="true" />
                  <span>{busyId === q.id ? 'Checking...' : 'Check Answer'}</span>
                </button>
              </div>
            )}

            {isDone && fb && (
              <div className={`dq-eval-panel ${evalClass}`} role="status">
                <div className="dq-eval-head">
                  <strong>{fb.verdict} {fb.instantGraded ? '— Instant Check' : '— AI Evaluation'}</strong>
                  <span className="dq-score-pill">{fb.score}%</span>
                </div>
                <p>{fb.feedback}</p>
                {fb.correctedAnswer && (
                  <div><strong>Suggested answer:</strong> {fb.correctedAnswer}</div>
                )}
                {fb.nativeExplanation && fb.nativeExplanation !== fb.feedback && (
                  <div>
                    <strong>{explainInMyLanguage ? `${language} explanation:` : 'Explanation:'}</strong>{' '}
                    {fb.nativeExplanation}
                  </div>
                )}
                {Array.isArray(fb.alternativeValidAnswers) && fb.alternativeValidAnswers.length > 0 && (
                  <div><strong>Other valid answers:</strong> {fb.alternativeValidAnswers.join(' · ')}</div>
                )}
                {fb.followUpQuestion && (
                  <div className="dq-followup-box">
                    <strong>Think further:</strong>
                    <p>{fb.followUpQuestion}</p>
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}
