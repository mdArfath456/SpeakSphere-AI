import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import { formatShortDate } from '../../lib/learningLabs.js';
import { resolveEducationStage } from '../../lib/questionEngine.js';
import { callAiEndpoint } from '../../lib/apiClient.js';
import { isGuestUser, updateGuestMistake } from '../../lib/guestSession.js';
import { loadStudentMistakes, recordMistakeEntry } from '../../services/learningLabService.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../../lib/errorHandler.js';

export function MistakeMemoryPage() {
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const stage = resolveEducationStage(profile?.educationStage, profile?.educationalCategory);

  const [mistakes, setMistakes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [original, setOriginal] = useState('');
  const [corrected, setCorrected] = useState('');
  const [category, setCategory] = useState('Grammar');

  // Targeted exercise state
  const [exercises, setExercises] = useState([]);
  const [revealedIdx, setRevealedIdx] = useState({});
  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      const list = await loadStudentMistakes(user, 60);
      if (!active) return;
      setMistakes(list);
      setLoading(false);
    }
    load();
    return () => {
      active = false;
    };
  }, [user]);

  async function toggleResolved(item) {
    const nextResolved = !item.resolved;
    setMistakes((prev) => prev.map((m) => (m.id === item.id ? { ...m, resolved: nextResolved } : m)));
    if (isGuestUser(user)) {
      updateGuestMistake(item.id, { resolved: nextResolved });
    } else if (user?.emailVerified && item.id) {
      try {
        await updateDoc(doc(db, 'mistakeHistory', item.id), { resolved: nextResolved });
      } catch (err) {
        setMistakes((prev) => prev.map((m) => (m.id === item.id ? { ...m, resolved: item.resolved } : m)));
        logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'mistake-toggle-resolved', level: 'warn' });
        setError(toUserFriendlyError(err, 'Could not update this mistake right now.', { category: ERROR_CATEGORIES.DATABASE }));
      }
    }
  }

  async function incrementOccurrence(item) {
    const nextCount = Math.min(1000, (item.occurrences || 1) + 1);
    const nowIso = new Date().toISOString();
    setMistakes((prev) =>
      prev.map((m) =>
        m.id === item.id ? { ...m, occurrences: nextCount, lastSeenAt: nowIso } : m
      )
    );
    if (isGuestUser(user)) {
      updateGuestMistake(item.id, { occurrences: nextCount, lastSeenAt: nowIso });
    } else if (user?.emailVerified && item.id) {
      try {
        await updateDoc(doc(db, 'mistakeHistory', item.id), {
          occurrences: nextCount,
          lastSeenAt: serverTimestamp(),
        });
      } catch (err) {
        setMistakes((prev) =>
          prev.map((m) =>
            m.id === item.id ? { ...m, occurrences: item.occurrences, lastSeenAt: item.lastSeenAt } : m
          )
        );
        logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'mistake-increment', level: 'warn' });
        setError(toUserFriendlyError(err, 'Could not update occurrence count right now.', { category: ERROR_CATEGORIES.DATABASE }));
      }
    }
  }

  async function handleAdd(e) {
    e.preventDefault();
    if (!original.trim() || !corrected.trim()) return;
    setError('');
    setStatus('');

    const saved = await recordMistakeEntry(user, {
      category,
      original: original.trim(),
      corrected: corrected.trim(),
      explanation: 'Logged manually for targeted revision.',
    });

    const refreshed = await loadStudentMistakes(user, 60);
    setMistakes(refreshed);
    setStatus(
      saved?.deduplicated
        ? `Updated existing mistake frequency (${saved.occurrences}× seen).`
        : 'Saved mistake to your learning profile.'
    );
    setOriginal('');
    setCorrected('');
  }

  async function handleGenerateTargetedExercises() {
    const open = mistakes
      .filter((m) => !m.resolved)
      .sort((a, b) => (Number(b.occurrences) || 1) - (Number(a.occurrences) || 1))
      .slice(0, 5);
    if (open.length === 0) {
      setError('No open mistakes found yet. Complete activities or log a correction first.');
      return;
    }
    setError('');
    setGenerating(true);
    setRevealedIdx({});
    try {
      const res = await callAiEndpoint('/api/ai/mistakes/exercise', {
        mistakes: open,
        stageLabel: stage.label,
        language: profile?.preferredLanguage || 'English',
      });
      setExercises(Array.isArray(res.exercises) ? res.exercises : []);
    } catch (err) {
      setError(err?.message || 'Could not generate targeted exercises right now.');
    } finally {
      setGenerating(false);
    }
  }

  const openMistakes = mistakes
    .filter((m) => !m.resolved)
    .sort((a, b) => (b.occurrences || 1) - (a.occurrences || 1));

  const visible = mistakes.filter((m) =>
    filter === 'all' ? true : filter === 'open' ? !m.resolved : m.resolved
  );

  return (
    <AppShell title="AI Mistake Memory">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Mistake Memory</h1>
          <p className="page-subtitle">
            Genuine mistakes auto-captured from Daily Missions, LSRW modules, Tutor, and Roleplay — deduplicated with frequency and improvement tracking.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleGenerateTargetedExercises}
            disabled={generating || openMistakes.length === 0}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>{generating ? 'Generating...' : 'Generate Targeted Drills'}</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              const topMistake = openMistakes[0] || mistakes[0];
              navigate('/ai/tutor', { state: topMistake ? { practiceMistake: topMistake } : undefined });
            }}
            disabled={mistakes.length === 0}
          >
            Coach with AI Tutor
          </button>
        </div>
      </div>

      {status && <div className="alert alert-success" style={{ marginBottom: 12 }}>{status}</div>}
      {error && <div className="alert alert-error" style={{ marginBottom: 12 }}>{error}</div>}

      {exercises.length > 0 && (
        <section className="lab-exercise-panel" style={{ marginBottom: 18 }}>
          <div className="card-title-row">
            <h2 className="card-title">Targeted Practice from Your Repeated Mistakes</h2>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setExercises([])}>
              Close
            </button>
          </div>
          {exercises.map((ex, i) => (
            <div key={i} className="surface-card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div className="meta-row">
                <span>Drill {i + 1}</span>
                <span className="meta-sep">·</span>
                <span>{ex.category}</span>
              </div>
              <p style={{ fontWeight: 600, color: 'var(--indigo-950)' }}>{ex.prompt}</p>
              <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                <strong>Hint:</strong> {ex.answerHint}
              </p>
              {revealedIdx[i] ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.9rem' }}>
                  <p style={{ color: 'var(--state-success)', fontWeight: 600 }}>
                    Correct answer: {ex.correctedAnswer}
                  </p>
                  <p>{ex.ruleExplanation}</p>
                </div>
              ) : (
                <div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setRevealedIdx((prev) => ({ ...prev, [i]: true }))}
                  >
                    Reveal Answer &amp; Rule
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      <div style={{ marginBottom: 14 }}>
        <div className="segmented-tabs" role="tablist" aria-label="Filter mistakes">
          {['all', 'open', 'resolved'].map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              className={`segmented-tab ${filter === key ? 'is-active' : ''}`}
              onClick={() => setFilter(key)}
            >
              {key === 'all' ? `All (${mistakes.length})` : key === 'open' ? `Needs practice (${openMistakes.length})` : 'Mastered'}
            </button>
          ))}
        </div>
      </div>

      <div className="dashboard-two-col">
        <section className="surface-card">
          <h2 className="card-title" style={{ marginBottom: 10 }}>Tracked entries ({visible.length})</h2>
          {loading ? (
            <div className="empty-state">
              <SpeakSphereLoader variant="inline" message="Loading your mistake history..." />
            </div>
          ) : visible.length === 0 ? (
            <div className="empty-state">
              {mistakes.length === 0
                ? 'No mistakes recorded yet. As you complete Daily Missions, LSRW modules, AI Tutor, or Roleplay, real corrections will save here automatically.'
                : 'No entries match this filter yet.'}
            </div>
          ) : (
            <div className="list-stack">
              {visible.map((item) => (
                <div className="list-row" key={item.id} style={{ alignItems: 'flex-start' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div className="meta-row">
                      <span>{item.category}</span>
                      <span className="meta-sep">·</span>
                      <span>Seen {item.occurrences || 1}×</span>
                      <span className="meta-sep">·</span>
                      <span>Last: {formatShortDate(item.lastSeenAt || item.createdAt)}</span>
                      <span className="meta-sep">·</span>
                      <span>{item.resolved ? 'Mastered' : 'Needs practice'}</span>
                    </div>
                    <div style={{ color: 'var(--state-danger)', fontSize: '0.9rem' }}>
                      Original: {item.original}
                    </div>
                    <div style={{ color: 'var(--indigo-900)', fontWeight: 600, fontSize: '0.92rem' }}>
                      Corrected: {item.corrected}
                    </div>
                    {item.explanation && <div className="list-row-sub">{item.explanation}</div>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flexShrink: 0 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => toggleResolved(item)}>
                      {item.resolved ? 'Reopen' : 'Mark mastered'}
                    </button>
                    {!item.resolved && (
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => incrementOccurrence(item)}>
                        +1 seen again
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} onSubmit={handleAdd}>
          <h2 className="card-title">Log a correction manually</h2>
          <div className="field-group">
            <label className="field-label" htmlFor="mk-cat">Category</label>
            <select id="mk-cat" className="field-select" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option>Grammar</option>
              <option>Verb Tense</option>
              <option>Preposition</option>
              <option>Vocabulary</option>
              <option>Tone &amp; Clarity</option>
            </select>
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="mk-orig">Original sentence</label>
            <input id="mk-orig" className="field-input" value={original} onChange={(e) => setOriginal(e.target.value)} />
          </div>
          <div className="field-group">
            <label className="field-label" htmlFor="mk-corr">Better sentence</label>
            <input id="mk-corr" className="field-input" value={corrected} onChange={(e) => setCorrected(e.target.value)} />
          </div>
          <button type="submit" className="btn btn-primary">Save to Mistake Memory</button>
        </form>
      </div>
    </AppShell>
  );
}
