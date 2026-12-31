import React, { useEffect, useState } from 'react';
import { ShieldCheck, Sparkles, Swords } from 'lucide-react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { db } from '../../firebase/config.js';
import { DEBATE_TOPICS } from '../../data/curriculum.js';
import { isGuestUser } from '../../lib/guestSession.js';
import { callAiEndpoint } from '../../lib/apiClient.js';
import { resolveEducationStage } from '../../lib/questionEngine.js';
import {
  loadDebateGroupActivities,
  logVerifiedActivity,
  saveAiConversationLog,
} from '../../services/learningLabService.js';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../../lib/errorHandler.js';

export function DebateArenaPage() {
  const { user, profile } = useAuth();
  const stage = resolveEducationStage(profile?.educationStage, profile?.educationalCategory);
  const canModerate = profile?.role === 'super_admin';

  const [topics, setTopics] = useState(DEBATE_TOPICS);
  const [topic, setTopic] = useState(DEBATE_TOPICS[0]);
  const [moderatorPrompt, setModeratorPrompt] = useState('');
  const [starterPhrases, setStarterPhrases] = useState([]);
  const [stance, setStance] = useState('For');
  const [argument, setArgument] = useState('');
  const [turns, setTurns] = useState([]);
  const [loading, setLoading] = useState(false);
  const [topicLoading, setTopicLoading] = useState(false);
  const [error, setError] = useState('');

  // Teacher moderation queue
  const [moderatedTopics, setModeratedTopics] = useState([]);
  const [newModTopic, setNewModTopic] = useState('');
  const [modStatus, setModStatus] = useState('');

  useEffect(() => {
    let active = true;
    async function loadModeration() {
      const items = await loadDebateGroupActivities(12);
      if (!active) return;
      setModeratedTopics(items);
    }
    loadModeration();
    return () => {
      active = false;
    };
  }, []);

  async function handleGenerateDynamicTopic() {
    setError('');
    setTopicLoading(true);
    try {
      const data = await callAiEndpoint('/api/ai/debate/topic', {
        stageLabel: stage.label,
        ageGroup: stage.ageGroup,
      });
      if (data.topic) {
        setTopics((prev) => (prev.includes(data.topic) ? prev : [data.topic, ...prev]));
        setTopic(data.topic);
        setModeratorPrompt(data.moderatorPrompt || '');
        setStarterPhrases(Array.isArray(data.starterPhrases) ? data.starterPhrases : []);
        setTurns([]);
      }
    } catch (err) {
      setError(err?.message || 'Could not generate a debate topic right now.');
    } finally {
      setTopicLoading(false);
    }
  }

  async function handleCreateModeratedTopic(e) {
    e.preventDefault();
    if (!canModerate || !newModTopic.trim() || !user?.emailVerified) return;
    setModStatus('');
    try {
      const payload = {
        title: newModTopic.trim().slice(0, 140),
        mode: 'debate',
        createdBy: user.uid,
        stageLabel: stage.label,
        createdAt: serverTimestamp(),
      };
      const ref = await addDoc(collection(db, 'groupActivities'), payload);
      setModeratedTopics((prev) => [{ id: ref.id, ...payload }, ...prev]);
      setTopics((prev) => [payload.title, ...prev]);
      setTopic(payload.title);
      setNewModTopic('');
      setModStatus('Published teacher-moderated debate topic.');
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'debate-publish-topic' });
      setError(toUserFriendlyError(err, 'Could not publish moderated topic right now.', { category: ERROR_CATEGORIES.DATABASE }));
    }
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (argument.trim().length < 15) {
      setError('Share at least one full sentence presenting your viewpoint.');
      return;
    }
    setError('');
    setLoading(true);
    const history = turns.flatMap((t) => [
      { role: 'user', content: t.userArgument },
      { role: 'assistant', content: t.ai.panelCounterpoint },
    ]);

    try {
      const data = await callAiEndpoint('/api/ai/debate', {
        topic,
        stance,
        argument: argument.trim(),
        language: profile?.preferredLanguage || 'English',
        stageLabel: stage.label,
        history,
      });
      setTurns((prev) => [...prev, { userArgument: argument.trim(), stance, ai: data }]);
      setArgument('');

      if (user?.emailVerified || isGuestUser(user)) {
        await saveAiConversationLog(user, {
          mode: 'debate',
          title: `${topic} (${stance})`.slice(0, 150),
          language: profile?.preferredLanguage || 'English',
          summary: String(data.moderatorSummary || data.panelCounterpoint || '').slice(0, 400),
        });
        await logVerifiedActivity(user, {
          skill: 'speaking',
          title: `Debate: ${topic}`.slice(0, 140),
          minutes: 5,
          score: data.clarityScore ?? 75,
        });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell title="Debate Arena">
      <div className="page-header">
        <div>
          <h1 className="page-title">Group Discussion &amp; Debate Arena</h1>
          <p className="page-subtitle">
            Dynamic topics, AI debate partner, AI moderator scoring, vocabulary upgrades, and teacher-moderated sessions.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleGenerateDynamicTopic}
          disabled={topicLoading}
        >
          <Sparkles size={15} aria-hidden="true" />
          <span>{topicLoading ? 'Generating topic...' : 'Generate Fresh Topic'}</span>
        </button>
      </div>

      {moderatorPrompt && (
        <div className="lab-moderator-card" style={{ marginBottom: 16 }}>
          <strong>AI Moderator Opening:</strong>
          <p>{moderatorPrompt}</p>
          {starterPhrases.length > 0 && (
            <div className="chip-row" style={{ marginTop: 4 }}>
              {starterPhrases.map((p, i) => (
                <button
                  key={i}
                  type="button"
                  className="chip-item"
                  style={{ cursor: 'pointer', border: '1px solid var(--border-strong)' }}
                  onClick={() => setArgument((prev) => (prev ? `${prev} ${p}` : `${p} `))}
                >
                  + {p}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <form className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 16, marginBottom: 18 }} onSubmit={handleSubmit}>
        <div className="field-group">
          <label className="field-label" htmlFor="deb-topic">Discussion topic</label>
          <select
            id="deb-topic"
            className="field-select"
            value={topic}
            onChange={(e) => {
              setTopic(e.target.value);
              setTurns([]);
            }}
          >
            {topics.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
        </div>

        <div className="segmented-tabs" role="tablist" aria-label="Select stance">
          {['For', 'Against', 'Balanced'].map((opt) => (
            <button
              key={opt}
              type="button"
              role="tab"
              aria-selected={stance === opt}
              className={`segmented-tab ${stance === opt ? 'is-active' : ''}`}
              onClick={() => setStance(opt)}
            >
              {opt}
            </button>
          ))}
        </div>

        <div className="field-group">
          <label className="field-label" htmlFor="deb-arg">Your argument</label>
          <textarea
            id="deb-arg"
            className="field-textarea"
            value={argument}
            onChange={(e) => setArgument(e.target.value)}
            placeholder="State your main point clearly with a reason or real-life example..."
          />
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        <div>
          <button type="submit" className="btn btn-primary" disabled={loading}>
            <Swords size={15} aria-hidden="true" />
            <span>{loading ? 'Moderating round...' : turns.length > 0 ? 'Submit Rebuttal' : 'Submit to Debate Panel'}</span>
          </button>
        </div>
      </form>

      {turns.length > 0 && (
        <div className="lab-debate-thread" style={{ marginBottom: 20 }}>
          {turns.map((turn, idx) => (
            <section key={idx} className="surface-card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="card-title-row">
                <h2 className="card-title">Round {idx + 1} · Your stance: {turn.stance}</h2>
                <span className="mono" style={{ fontWeight: 700, color: 'var(--indigo-900)' }}>
                  Argument {turn.ai.clarityScore}%
                </span>
              </div>
              <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                <strong>You argued:</strong> {turn.userArgument}
              </p>
              <p><strong>AI Debate Partner:</strong> {turn.ai.panelCounterpoint}</p>
              {turn.ai.moderatorSummary && (
                <div className="lab-moderator-card">
                  <strong>AI Moderator Evaluation</strong>
                  <p>{turn.ai.moderatorSummary}</p>
                </div>
              )}
              <p style={{ fontSize: '0.9rem' }}><strong>Strength:</strong> {turn.ai.strengthNote}</p>
              {turn.ai.communicationFeedback && (
                <p style={{ fontSize: '0.9rem' }}><strong>Communication feedback:</strong> {turn.ai.communicationFeedback}</p>
              )}
              <p style={{ fontSize: '0.9rem' }}><strong>Upgrade transition:</strong> {turn.ai.upgradePhrase}</p>
              {Array.isArray(turn.ai.vocabularyUpgrades) && turn.ai.vocabularyUpgrades.length > 0 && (
                <div className="chip-row">
                  {turn.ai.vocabularyUpgrades.map((v) => (
                    <span key={v} className="chip-item">{v}</span>
                  ))}
                </div>
              )}
              <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                <strong>{profile?.preferredLanguage || 'English'} tip:</strong> {turn.ai.nativeTip}
              </p>
            </section>
          ))}
        </div>
      )}

      {/* Teacher Moderation Section */}
      <section className="surface-card">
        <div className="card-title-row" style={{ marginBottom: 10 }}>
          <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={16} aria-hidden="true" />
            Teacher-Moderated Topics
          </h2>
          <span className="meta-row">{canModerate ? 'Moderation access enabled' : 'Approved classroom prompts'}</span>
        </div>

        {modStatus && <div className="alert alert-success" style={{ marginBottom: 10 }}>{modStatus}</div>}

        {canModerate && (
          <form style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }} onSubmit={handleCreateModeratedTopic}>
            <input
              type="text"
              className="field-input"
              style={{ flex: 1, minWidth: 220 }}
              value={newModTopic}
              onChange={(e) => setNewModTopic(e.target.value)}
              placeholder="Publish a moderated class debate topic..."
            />
            <button type="submit" className="btn btn-secondary btn-sm">Publish Topic</button>
          </form>
        )}

        {moderatedTopics.length === 0 ? (
          <div className="empty-state">No teacher-published debate prompts yet. Use Generate Fresh Topic above anytime!</div>
        ) : (
          <div className="chip-row">
            {moderatedTopics.map((mt) => (
              <button
                key={mt.id}
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const title = mt.title || mt.topic;
                  if (title) {
                    setTopics((prev) => (prev.includes(title) ? prev : [title, ...prev]));
                    setTopic(title);
                    setTurns([]);
                  }
                }}
              >
                {mt.title || mt.topic}
              </button>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
