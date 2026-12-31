import React, { useEffect, useRef, useState } from 'react';
import { Award, Mic, Send, Shuffle, Sparkles, Square, Volume2 } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { CONVERSATION_PERSONALITIES, SIMULATOR_SCENARIOS_FULL } from '../../data/curriculumEngine.js';
import { PROFICIENCY_LEVELS } from '../../lib/lsrwEngine.js';
import { isGuestUser } from '../../lib/guestSession.js';
import { callAiEndpoint } from '../../lib/apiClient.js';
import { createAudioRecorder } from '../../services/speechRecognitionService.js';
import { transcribeAudioBlob } from '../../services/aiConversationService.js';
import { createVoicePlayer } from '../../services/textToSpeechService.js';
import {
  awardVerifiedXp,
  logVerifiedActivity,
  recordMistakeEntry,
  saveAiConversationLog,
} from '../../services/learningLabService.js';
import { recordSkillPracticeScore } from '../../services/studentLearningProfileService.js';

const FOCUS_TYPES = [
  'real-life situation',
  'job interview simulation',
  'customer conversation',
  'workplace meeting',
];

export function SimulatorPage() {
  const { user, profile, skillProfile, updateUserProfile, applySkillProfile } = useAuth();
  const [scenarios, setScenarios] = useState(SIMULATOR_SCENARIOS_FULL);
  const [scenarioId, setScenarioId] = useState(SIMULATOR_SCENARIOS_FULL[0].id);
  const [personality, setPersonality] = useState(CONVERSATION_PERSONALITIES[0]);
  const [difficulty, setDifficulty] = useState(skillProfile.speakingLevel || 'Intermediate');
  const [focusType, setFocusType] = useState(FOCUS_TYPES[0]);
  const [unexpectedMode, setUnexpectedMode] = useState(false);
  const [generatingScenario, setGeneratingScenario] = useState(false);
  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      characterReply: SIMULATOR_SCENARIOS_FULL[0].opener,
      feedback: '',
      betterPhrase: '',
      nativeTip: '',
      unexpectedTwist: '',
    },
  ]);
  const [evaluation, setEvaluation] = useState(null);
  const [evalLoading, setEvalLoading] = useState(false);
  const [input, setInput] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const captureRef = useRef(null);
  const playerRef = useRef(null);

  useEffect(() => {
    return () => {
      captureRef.current?.cancel?.();
      playerRef.current?.stop();
    };
  }, []);

  const scenario = scenarios.find((s) => s.id === scenarioId) || scenarios[0];

  function selectScenario(next) {
    setScenarioId(next.id);
    if (next.personality) setPersonality(next.personality);
    setMessages([
      {
        role: 'assistant',
        characterReply: next.opener,
        feedback: '',
        betterPhrase: '',
        nativeTip: '',
        unexpectedTwist: '',
      },
    ]);
    setEvaluation(null);
    setInput('');
    setError('');
  }

  async function handleGenerateDynamicScenario() {
    setError('');
    setGeneratingScenario(true);
    try {
      const next = await callAiEndpoint('/api/ai/simulator/scenario', {
        stageLabel: profile?.educationStage || 'Undergraduate',
        level: difficulty,
        focusType,
        learningGoals: profile?.learningGoals || [],
      });
      const scenarioObj = {
        id: `dyn_${Date.now()}`,
        label: next.label || 'Custom Scenario',
        role: next.role || 'AI Partner',
        setting: next.setting || '',
        objective: next.objective || '',
        personality: next.personality || personality,
        opener: next.opener || 'Hello! How can I help you today?',
      };
      setScenarios((prev) => [scenarioObj, ...prev]);
      selectScenario(scenarioObj);
    } catch (err) {
      setError(err?.message || 'Could not generate a new roleplay scenario.');
    } finally {
      setGeneratingScenario(false);
    }
  }

  async function handlePlayLastReply() {
    const lastAi = [...messages].reverse().find((m) => m.role === 'assistant');
    if (!lastAi?.characterReply) return;
    playerRef.current?.stop();
    const player = createVoicePlayer();
    playerRef.current = player;
    try {
      await player.play(lastAi.characterReply, { geminiVoice: 'Zephyr', rate: 0.96 });
    } catch {
      setError('Voice playback could not start right now.');
    }
  }

  async function handleVoiceToggle() {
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
        setError(err?.message || 'Microphone is unavailable. You can type your reply anytime.');
        setRecording(false);
        setTranscribing(false);
      },
      onComplete: async (audio) => {
        setRecording(false);
        setTranscribing(true);
        try {
          const stt = await transcribeAudioBlob({
            blob: audio.blob,
            mimeType: audio.mimeType,
            durationMs: audio.durationMs,
            language: 'English',
          });
          if (stt?.transcript) {
            setInput((prev) => (prev ? `${prev} ${stt.transcript}` : stt.transcript));
          } else {
            setError('No clear speech detected. Please try again or type your reply.');
          }
        } catch (err) {
          setError(err?.message || 'Could not transcribe voice input right now.');
        } finally {
          setTranscribing(false);
        }
      },
    });
    if (started) setRecording(true);
  }

  async function handleSend(e) {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed) return;
    setError('');
    setEvaluation(null);

    const history = messages.map((m) => ({
      role: m.role,
      content: m.role === 'user' ? m.text : m.characterReply,
    }));
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);

    try {
      const data = await callAiEndpoint('/api/ai/simulator', {
        scenario: scenario.label,
        roleLabel: scenario.role,
        personality,
        message: trimmed,
        level: difficulty,
        language: profile?.preferredLanguage || 'English',
        unexpectedMode,
        history,
      });
      setMessages((prev) => [...prev, { role: 'assistant', ...data }]);

      if (user?.emailVerified || isGuestUser(user)) {
        await saveAiConversationLog(user, {
          mode: 'simulator',
          title: `${scenario.label} (${personality})`,
          language: profile?.preferredLanguage || 'English',
          summary: String(data.characterReply || '').slice(0, 400),
        });
        if (data.betterPhrase && data.fluencyScore && data.fluencyScore < 78) {
          await recordMistakeEntry(user, {
            category: 'Conversation Phrasing',
            original: trimmed,
            corrected: data.betterPhrase,
            explanation: data.feedback || '',
          });
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleEvaluateSession() {
    const userTurns = messages.filter((m) => m.role === 'user').length;
    if (userTurns === 0) {
      setError('Send at least one reply before evaluating the session.');
      return;
    }
    setError('');
    setEvalLoading(true);
    try {
      const history = messages.map((m) => ({
        role: m.role,
        content: m.role === 'user' ? m.text : m.characterReply,
      }));
      const result = await callAiEndpoint('/api/ai/simulator-eval', {
        scenario: scenario.label,
        level: difficulty,
        language: profile?.preferredLanguage || 'English',
        history,
      });
      setEvaluation(result);

      if ((user?.emailVerified || isGuestUser(user)) && typeof result.overallScore === 'number') {
        await logVerifiedActivity(user, {
          skill: 'speaking',
          title: `Roleplay: ${scenario.label}`,
          minutes: Math.max(4, userTurns * 2),
          score: result.overallScore,
        });
        await recordSkillPracticeScore({
          user,
          currentProfile: skillProfile,
          skill: 'speaking',
          activityScore: result.overallScore,
          weight: 0.2,
          onUpdated: applySkillProfile,
        });
        await awardVerifiedXp({
          currentXp: profile?.xp ?? 0,
          deltaXp: result.overallScore >= 70 ? 45 : 25,
          updateUserProfile,
        });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setEvalLoading(false);
    }
  }

  return (
    <AppShell title="Roleplay Simulator">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Roleplay Simulator</h1>
          <p className="page-subtitle">
            Dynamic AI scenarios for interviews, customer conversations, workplace meetings, and daily life with real voice input.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <select
            className="field-select"
            style={{ width: 'auto', padding: '6px 10px', fontSize: '0.84rem' }}
            aria-label="Dynamic scenario type"
            value={focusType}
            onChange={(e) => setFocusType(e.target.value)}
          >
            {FOCUS_TYPES.map((ft) => (
              <option key={ft} value={ft}>{ft}</option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleGenerateDynamicScenario}
            disabled={generatingScenario}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>{generatingScenario ? 'Generating...' : 'Generate Fresh Scenario'}</span>
          </button>
        </div>
      </div>

      {scenario.objective && (
        <div className="dq-session-banner" style={{ marginBottom: 14 }}>
          <span><strong>Active scenario goal:</strong> {scenario.objective}</span>
          {scenario.setting && <span className="meta-row">{scenario.setting}</span>}
        </div>
      )}

      <div className="scenario-grid" role="tablist" aria-label="Conversation scenarios" style={{ marginBottom: 18 }}>
        {scenarios.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={item.id === scenarioId}
            className={`scenario-btn ${item.id === scenarioId ? 'is-active' : ''}`}
            onClick={() => selectScenario(item)}
          >
            <strong style={{ fontSize: '0.9rem', color: 'var(--indigo-950)' }}>{item.label}</strong>
            <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{item.role}</span>
          </button>
        ))}
      </div>

      <div className="chat-panel">
        <div className="chat-toolbar">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', fontWeight: 600 }}>
              <span>Personality</span>
              <select
                className="field-select"
                style={{ width: 'auto', padding: '5px 10px', fontSize: '0.82rem' }}
                value={personality}
                onChange={(e) => setPersonality(e.target.value)}
              >
                {CONVERSATION_PERSONALITIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', fontWeight: 600 }}>
              <span>Difficulty</span>
              <select
                className="field-select"
                style={{ width: 'auto', padding: '5px 10px', fontSize: '0.82rem' }}
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value)}
              >
                {PROFICIENCY_LEVELS.map((lvl) => (
                  <option key={lvl} value={lvl}>{lvl}</option>
                ))}
              </select>
            </label>

            <button
              type="button"
              className={`toggle-control ${unexpectedMode ? 'is-on' : ''}`}
              aria-pressed={unexpectedMode}
              onClick={() => setUnexpectedMode((v) => !v)}
            >
              <Shuffle size={14} aria-hidden="true" />
              <span>Unexpected Situation: {unexpectedMode ? 'On' : 'Off'}</span>
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handlePlayLastReply}>
              <Volume2 size={15} aria-hidden="true" />
              <span>Listen</span>
            </button>
            <button
              type="button"
              className="btn btn-indigo btn-sm"
              onClick={handleEvaluateSession}
              disabled={evalLoading}
            >
              <Award size={15} aria-hidden="true" />
              <span>{evalLoading ? 'Evaluating...' : 'End & Evaluate'}</span>
            </button>
          </div>
        </div>

        <div className="chat-messages">
          {messages.map((msg, idx) => (
            <div
              key={idx}
              className={`chat-bubble ${msg.role === 'user' ? 'chat-bubble-user' : 'chat-bubble-ai'}`}
            >
              {msg.role === 'user' ? (
                <span>{msg.text}</span>
              ) : (
                <>
                  <p>{msg.characterReply}</p>
                  {msg.unexpectedTwist && msg.unexpectedTwist.toLowerCase() !== 'none' && (
                    <div className="twist-callout">
                      <strong>Unexpected twist:</strong> {msg.unexpectedTwist}
                    </div>
                  )}
                  {msg.feedback && (
                    <div className="chat-note-row">
                      <strong>Coach note ({msg.fluencyScore ?? 0}%):</strong> {msg.feedback}
                    </div>
                  )}
                  {msg.betterPhrase && (
                    <div className="chat-note-row">
                      <strong>Natural upgrade:</strong> {msg.betterPhrase}
                    </div>
                  )}
                  {msg.nativeTip && (
                    <div className="chat-note-row">
                      <strong>{profile?.preferredLanguage || 'English'} tip:</strong> {msg.nativeTip}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
          {loading && <div className="chat-bubble chat-bubble-ai">{scenario.role} is replying...</div>}
        </div>

        {evaluation && (
          <div style={{ padding: '0 18px 14px' }}>
            <div className="eval-summary-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <h2 className="card-title">Session evaluation</h2>
                <span className="kpi-value" style={{ fontSize: '1.35rem' }}>{evaluation.overallScore ?? 0}%</span>
              </div>
              <p style={{ fontSize: '0.9rem', color: 'var(--text-primary)' }}>{evaluation.summary}</p>
              {evaluation.nativeSummary && (
                <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
                  <strong>{profile?.preferredLanguage || 'English'} note:</strong> {evaluation.nativeSummary}
                </p>
              )}
              <div className="dashboard-equal-col">
                <div>
                  <div className="kpi-label" style={{ marginBottom: 6 }}>Strengths</div>
                  <ul className="track-list">
                    {(evaluation.strengths || []).map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
                <div>
                  <div className="kpi-label" style={{ marginBottom: 6 }}>Focus next</div>
                  <ul className="track-list">
                    {(evaluation.improvements || []).map((s, i) => <li key={i}>{s}</li>)}
                  </ul>
                </div>
              </div>
              {Array.isArray(evaluation.vocabularyLearned) && evaluation.vocabularyLearned.length > 0 && (
                <div>
                  <div className="kpi-label" style={{ marginBottom: 6 }}>Useful vocabulary from this session</div>
                  <div className="chip-row">
                    {evaluation.vocabularyLearned.map((w) => <span key={w} className="chip-item">{w}</span>)}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {error && (
          <div style={{ padding: '0 18px 12px' }}>
            <div className="alert alert-error">{error}</div>
          </div>
        )}

        <form className="chat-composer" onSubmit={handleSend}>
          <button
            type="button"
            className={`btn btn-sm ${recording ? 'btn-indigo' : 'btn-secondary'}`}
            onClick={handleVoiceToggle}
            disabled={transcribing || loading}
            aria-label={recording ? 'Stop voice recording and transcribe' : 'Start voice recording'}
          >
            {recording ? <Square size={14} /> : <Mic size={15} />}
          </button>
          <input
            type="text"
            className="field-input"
            aria-label="Your scenario reply"
            placeholder={transcribing ? 'Transcribing speech...' : `Reply to the ${scenario.role} (${personality})...`}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={loading || transcribing}
          />
          <button type="submit" className="btn btn-primary" disabled={loading || transcribing || !input.trim()}>
            <Send size={16} aria-hidden="true" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </AppShell>
  );
}
