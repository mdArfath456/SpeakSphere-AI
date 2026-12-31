import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookMarked, Sparkles, Volume2 } from 'lucide-react';
import { addDoc, collection, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import { calculateNextReview } from '../../lib/lsrwEngine.js';
import { generateVocabQuizQuestions } from '../../lib/learningLabs.js';
import { resolveEducationStage } from '../../lib/questionEngine.js';
import { callAiEndpoint } from '../../lib/apiClient.js';
import { isGuestUser, updateGuestVocabularyReview } from '../../lib/guestSession.js';
import { createVoicePlayer } from '../../services/textToSpeechService.js';
import {
  loadStudentMistakes,
  loadStudentVocabulary,
  saveVocabularyWord,
} from '../../services/learningLabService.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../../lib/errorHandler.js';

export function VocabularyPage() {
  const { user, profile, skillProfile } = useAuth();
  const stage = resolveEducationStage(profile?.educationStage, profile?.educationalCategory);

  const [mode, setMode] = useState('flashcards'); // flashcards | quiz
  const [deck, setDeck] = useState([]);
  const [loadingDeck, setLoadingDeck] = useState(true);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);

  // Quiz state
  const [quizIndex, setQuizIndex] = useState(0);
  const [quizChoice, setQuizChoice] = useState(null);
  const [quizScore, setQuizScore] = useState(0);
  const [quizAnswered, setQuizAnswered] = useState(0);

  // Add / AI generate state
  const [theme, setTheme] = useState('Everyday Academic & Career Communication');
  const [generating, setGenerating] = useState(false);
  const [newWord, setNewWord] = useState('');
  const [newMeaning, setNewMeaning] = useState('');
  const [newExample, setNewExample] = useState('');
  const [newSynonyms, setNewSynonyms] = useState('');
  const [newAntonyms, setNewAntonyms] = useState('');
  const [newPronunciation, setNewPronunciation] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  const playerRef = useRef(null);

  useEffect(() => {
    let active = true;
    setDeck([]);
    setReviewIndex(0);
    setRevealed(false);
    setQuizIndex(0);
    setQuizChoice(null);
    setQuizScore(0);
    setQuizAnswered(0);
    setStatus('');
    setError('');
    async function load() {
      if (!user?.uid) {
        setLoadingDeck(false);
        return;
      }
      setLoadingDeck(true);
      const saved = await loadStudentVocabulary(user, 80);
      if (!active) return;
      setDeck(saved);
      setLoadingDeck(false);
    }
    load();
    return () => {
      active = false;
      playerRef.current?.stop();
    };
  }, [user]);

  const current = deck[reviewIndex % Math.max(1, deck.length)];
  const quizQuestions = useMemo(() => generateVocabQuizQuestions(deck, 5), [deck]);
  const activeQuiz = quizQuestions[quizIndex] || null;

  async function handlePronounce(word) {
    if (!word) return;
    playerRef.current?.stop();
    const player = createVoicePlayer();
    playerRef.current = player;
    try {
      await player.play(word, { geminiVoice: 'Kore', rate: 0.9 });
    } catch {
      setError('Could not play word pronunciation right now.');
    }
  }

  async function handleGenerateAiWords() {
    setError('');
    setStatus('');
    setGenerating(true);
    try {
      const mistakes = await loadStudentMistakes(user, 10);
      const res = await callAiEndpoint('/api/ai/vocabulary/generate', {
        stageLabel: stage.label,
        level: skillProfile?.readingLevel || 'Intermediate',
        theme: theme.trim() || 'Everyday Communication',
        existingWords: deck.map((d) => d.word).slice(0, 40),
        recentMistakes: mistakes.filter((m) => !m.resolved).slice(0, 4).map((m) => `${m.category}: ${m.original}`),
      });

      const words = Array.isArray(res.words) ? res.words : [];
      if (words.length === 0) {
        setError('AI did not return new vocabulary cards. Please retry.');
        return;
      }

      const added = [];
      for (const w of words) {
        if (user?.emailVerified || isGuestUser(user)) {
          try {
            const saved = await saveVocabularyWord(user, w);
            if (saved) added.push(saved);
          } catch {
            // keep local if Firestore fails
            added.push({ id: `local_${Date.now()}_${added.length}`, ...w, intervalDays: 1, repetitions: 0, easeFactor: 2.5 });
          }
        } else {
          added.push({ id: `local_${Date.now()}_${added.length}`, ...w, intervalDays: 1, repetitions: 0, easeFactor: 2.5 });
        }
      }
      setDeck((prev) => [...added, ...prev]);
      setReviewIndex(0);
      setRevealed(false);
      setStatus(`Added ${added.length} personalized words for ${stage.label}!`);
    } catch (err) {
      setError(err?.message || 'Could not generate vocabulary right now.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleRate(quality) {
    if (!current) return;
    const next = calculateNextReview(current, quality);
    setDeck((prev) => prev.map((item) => (item.id === current.id ? { ...item, ...next } : item)));
    setStatus(`Scheduled "${current.word}" again in ${next.intervalDays} day(s).`);
    setRevealed(false);
    setReviewIndex((i) => (i + 1) % Math.max(1, deck.length));

    if (isGuestUser(user)) {
      updateGuestVocabularyReview(current.id, {
        intervalDays: next.intervalDays,
        repetitions: next.repetitions,
        easeFactor: next.easeFactor,
        nextReviewAt: next.nextReviewAt,
      });
    } else if (user?.emailVerified && current.id && !current.id.startsWith('local_')) {
      try {
        await updateDoc(doc(db, 'vocabulary', current.id), {
          intervalDays: next.intervalDays,
          repetitions: next.repetitions,
          easeFactor: next.easeFactor,
          nextReviewAt: next.nextReviewAt,
        });
        await addDoc(collection(db, 'vocabularyReviews'), {
          ownerId: user.uid,
          wordId: current.id,
          quality,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'vocabulary-review-sync', level: 'warn' });
      }
    }
  }

  async function handleAddWord(e) {
    e.preventDefault();
    if (!newWord.trim() || !newMeaning.trim()) return;
    setError('');
    const entry = {
      word: newWord.trim().slice(0, 80),
      meaning: newMeaning.trim().slice(0, 300),
      example: newExample.trim().slice(0, 300),
      pronunciation: newPronunciation.trim().slice(0, 80),
      synonyms: newSynonyms.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5),
      antonyms: newAntonyms.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 5),
    };

    try {
      if (user?.emailVerified || isGuestUser(user)) {
        const saved = await saveVocabularyWord(user, entry);
        if (saved) setDeck((prev) => [saved, ...prev]);
      } else {
        setDeck((prev) => [{ id: `local_${Date.now()}`, ...entry, intervalDays: 1, repetitions: 0, easeFactor: 2.5 }, ...prev]);
      }
      setStatus(`Added "${entry.word}" to your spaced-repetition deck.`);
      setNewWord('');
      setNewMeaning('');
      setNewExample('');
      setNewSynonyms('');
      setNewAntonyms('');
      setNewPronunciation('');
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'vocabulary-save-word' });
      setError(toUserFriendlyError(err, 'Could not save word right now. Please try again.', { category: ERROR_CATEGORIES.DATABASE }));
    }
  }

  function handleSelectQuizOption(optionIdx) {
    if (!activeQuiz || quizChoice !== null) return;
    setQuizChoice(optionIdx);
    setQuizAnswered((n) => n + 1);
    if (optionIdx === activeQuiz.correctIndex) {
      setQuizScore((s) => s + 1);
    }
  }

  function handleNextQuiz() {
    setQuizChoice(null);
    if (quizIndex + 1 >= quizQuestions.length) {
      setQuizIndex(0);
      setQuizScore(0);
      setQuizAnswered(0);
    } else {
      setQuizIndex((i) => i + 1);
    }
  }

  return (
    <AppShell title="Smart Vocabulary Deck">
      <div className="page-header">
        <div>
          <h1 className="page-title">Smart Vocabulary Deck</h1>
          <p className="page-subtitle">
            Personalized words with pronunciation audio, synonyms, antonyms, interactive quizzes, and SM-2 spaced repetition.
          </p>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Vocabulary study mode">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'flashcards'}
            className={`segmented-tab ${mode === 'flashcards' ? 'is-active' : ''}`}
            onClick={() => setMode('flashcards')}
          >
            Flashcards
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'quiz'}
            className={`segmented-tab ${mode === 'quiz' ? 'is-active' : ''}`}
            onClick={() => {
              setMode('quiz');
              setQuizIndex(0);
              setQuizChoice(null);
              setQuizScore(0);
              setQuizAnswered(0);
            }}
          >
            Quiz Mode
          </button>
        </div>
      </div>

      {/* AI Personalized Word Generator Bar */}
      <section className="dq-controls-bar" style={{ marginBottom: 16 }}>
        <label className="dq-field" style={{ flex: 1, minWidth: 220 }}>
          <span>Generate personalized words for {stage.label}</span>
          <input
            type="text"
            className="field-input"
            value={theme}
            onChange={(e) => setTheme(e.target.value)}
            placeholder="e.g., Campus Presentations, Interviews, Science..."
          />
        </label>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleGenerateAiWords}
          disabled={generating}
        >
          <Sparkles size={15} aria-hidden="true" />
          <span>{generating ? 'Generating 4 words...' : 'Generate 4 Personalized Words'}</span>
        </button>
      </section>

      {status && <div className="alert alert-success" style={{ marginBottom: 12 }}>{status}</div>}
      {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>{error}</div>}

      <div className="dashboard-two-col" style={{ marginBottom: 18 }}>
        <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {mode === 'flashcards' ? (
            <>
              <div className="card-title-row">
                <h2 className="card-title">Spaced-repetition revision</h2>
                <span className="meta-row">
                  {deck.length > 0 ? `${(reviewIndex % deck.length) + 1} of ${deck.length}` : '0 cards'}
                </span>
              </div>

              {loadingDeck ? (
                <div className="empty-state">
                  <SpeakSphereLoader variant="inline" message="Loading your vocabulary deck..." />
                </div>
              ) : current ? (
                <div className="flashcard-stage">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
                    <div className="flashcard-word">{current.word}</div>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label={`Pronounce ${current.word}`}
                      onClick={() => handlePronounce(current.word)}
                    >
                      <Volume2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                  {current.pronunciation && (
                    <span className="mono" style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                      /{current.pronunciation}/
                    </span>
                  )}

                  {revealed ? (
                    <>
                      <p style={{ fontSize: '1.02rem', maxWidth: '48ch' }}>{current.meaning}</p>
                      {current.example && (
                        <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)', fontStyle: 'italic' }}>
                          &ldquo;{current.example}&rdquo;
                        </p>
                      )}
                      {(current.synonyms?.length > 0 || current.antonyms?.length > 0) && (
                        <div className="lab-word-meta">
                          <div>
                            <strong>Synonyms</strong>
                            <span>{current.synonyms?.length ? current.synonyms.join(', ') : '—'}</span>
                          </div>
                          <div>
                            <strong>Antonyms</strong>
                            <span>{current.antonyms?.length ? current.antonyms.join(', ') : '—'}</span>
                          </div>
                        </div>
                      )}
                      <div className="review-actions">
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => handleRate(1)}>Forgot (1d)</button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleRate(3)}>Good</button>
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => handleRate(5)}>Easy</button>
                      </div>
                    </>
                  ) : (
                    <button type="button" className="btn btn-primary" onClick={() => setRevealed(true)}>
                      Reveal meaning &amp; details
                    </button>
                  )}
                </div>
              ) : (
                <div className="empty-state">
                  <BookMarked size={22} style={{ marginBottom: 6 }} aria-hidden="true" />
                  <p>No words saved yet. Click <strong>Generate 4 Personalized Words</strong> above or add your own word on the right.</p>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="card-title-row">
                <h2 className="card-title">Vocabulary Quiz</h2>
                <span className="mono" style={{ fontWeight: 600, color: 'var(--indigo-900)' }}>
                  Score {quizScore}/{quizAnswered}
                </span>
              </div>
              {quizQuestions.length < 2 ? (
                <div className="empty-state">Save or generate at least 2 words to unlock interactive vocabulary quizzes.</div>
              ) : activeQuiz ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="meta-row">Question {quizIndex + 1} of {quizQuestions.length}</div>
                  <h3 style={{ fontSize: '1.2rem' }}>{activeQuiz.prompt}</h3>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {activeQuiz.options.map((opt, idx) => {
                      const isPicked = quizChoice === idx;
                      const isCorrect = idx === activeQuiz.correctIndex;
                      let bg = 'var(--bg-surface)';
                      if (quizChoice !== null && isCorrect) bg = 'var(--state-success-bg)';
                      else if (isPicked && !isCorrect) bg = 'var(--state-danger-bg)';
                      return (
                        <button
                          key={idx}
                          type="button"
                          className="quiz-option-btn"
                          style={{ background: bg }}
                          disabled={quizChoice !== null}
                          onClick={() => handleSelectQuizOption(idx)}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                  {quizChoice !== null && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontWeight: 600, color: quizChoice === activeQuiz.correctIndex ? 'var(--state-success)' : 'var(--state-danger)' }}>
                        {quizChoice === activeQuiz.correctIndex ? 'Correct!' : `Answer: ${activeQuiz.correctMeaning}`}
                      </span>
                      <button type="button" className="btn btn-primary btn-sm" onClick={handleNextQuiz}>
                        {quizIndex + 1 >= quizQuestions.length ? 'Restart Quiz' : 'Next Word'}
                      </button>
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </section>

        <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={handleAddWord}>
          <h2 className="card-title">Add custom word</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="vocab-word">Word</label>
            <input id="vocab-word" className="field-input" maxLength={80} value={newWord} onChange={(e) => setNewWord(e.target.value)} placeholder="e.g., articulate" />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="vocab-meaning">Meaning</label>
            <input id="vocab-meaning" className="field-input" maxLength={300} value={newMeaning} onChange={(e) => setNewMeaning(e.target.value)} placeholder="Short, clear definition" />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="vocab-pron">Pronunciation (optional)</label>
            <input id="vocab-pron" className="field-input" maxLength={80} value={newPronunciation} onChange={(e) => setNewPronunciation(e.target.value)} placeholder="e.g., ar-TIK-yoo-layt" />
          </div>
          <div className="dashboard-equal-col">
            <div className="field-group">
              <label className="field-label" htmlFor="vocab-syn">Synonyms (comma-separated)</label>
              <input id="vocab-syn" className="field-input" value={newSynonyms} onChange={(e) => setNewSynonyms(e.target.value)} placeholder="clear, fluent" />
            </div>
            <div className="field-group">
              <label className="field-label" htmlFor="vocab-ant">Antonyms</label>
              <input id="vocab-ant" className="field-input" value={newAntonyms} onChange={(e) => setNewAntonyms(e.target.value)} placeholder="unclear, vague" />
            </div>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="vocab-example">Example sentence</label>
            <input id="vocab-example" className="field-input" maxLength={300} value={newExample} onChange={(e) => setNewExample(e.target.value)} placeholder="Use the word in a real sentence" />
          </div>
          <button type="submit" className="btn btn-primary">Add to Deck</button>
        </form>
      </div>

      <section className="surface-card">
        <h2 className="card-title" style={{ marginBottom: 12 }}>Your deck ({deck.length} words)</h2>
        {deck.length === 0 ? (
          <div className="empty-state">Words you generate or save from Reading &amp; StoryWorld appear here automatically.</div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Word</th>
                  <th>Meaning</th>
                  <th>Synonyms / Antonyms</th>
                  <th className="num">Interval (d)</th>
                  <th className="num">Reviews</th>
                </tr>
              </thead>
              <tbody>
                {deck.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>
                      {item.word}
                      {item.pronunciation && <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 400 }}>{item.pronunciation}</div>}
                    </td>
                    <td>{item.meaning}</td>
                    <td style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      {item.synonyms?.length ? `Syn: ${item.synonyms.join(', ')}` : ''}
                      {item.synonyms?.length && item.antonyms?.length ? ' · ' : ''}
                      {item.antonyms?.length ? `Ant: ${item.antonyms.join(', ')}` : ''}
                      {!item.synonyms?.length && !item.antonyms?.length ? '—' : ''}
                    </td>
                    <td className="num">{item.intervalDays ?? 1}</td>
                    <td className="num">{item.repetitions ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}
