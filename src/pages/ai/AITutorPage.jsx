import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { History, Languages, Mic, Send, Square, Volume2 } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { SUPPORTED_LANGUAGES } from '../../lib/lsrwEngine.js';
import { isGuestUser } from '../../lib/guestSession.js';
import { callAiEndpoint } from '../../lib/apiClient.js';
import { buildStudentContextSnapshot, formatShortDate } from '../../lib/learningLabs.js';
import { createAudioRecorder } from '../../services/speechRecognitionService.js';
import { transcribeAudioBlob } from '../../services/aiConversationService.js';
import { createVoicePlayer } from '../../services/textToSpeechService.js';
import {
  loadRecentAiConversations,
  loadStudentMistakes,
  recordMistakeEntry,
  saveAiConversationLog,
} from '../../services/learningLabService.js';

function getScaffoldingHint(level, language) {
  if (level === 'Beginner' || level === 'Elementary') {
    return `Rich ${language} explanations are active to help build confidence step by step.`;
  }
  if (level === 'Intermediate') {
    return `Balanced mode: concise English coaching paired with brief ${language} grammar notes.`;
  }
  return `English-first coaching is active, with light ${language} hints only when useful.`;
}

export function AITutorPage() {
  const { user, profile, skillProfile } = useAuth();
  const location = useLocation();
  const preseeded = location.state?.practiceMistake;

  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainInMyLanguage, setExplainInMyLanguage] = useState(true);
  const [topic, setTopic] = useState('Grammar & Sentence Correction');
  const [input, setInput] = useState(
    preseeded
      ? `Please help me practise avoiding this mistake: "${preseeded.original}" (should be "${preseeded.corrected}"). Give me 2 new sentences to try.`
      : ''
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [savedHistory, setSavedHistory] = useState([]);
  const [studentMistakes, setStudentMistakes] = useState([]);
  const [activeProvider, setActiveProvider] = useState('');

  const captureRef = useRef(null);
  const playerRef = useRef(null);

  const [messages, setMessages] = useState([
    {
      role: 'assistant',
      reply: preseeded
        ? `Let us focus on your ${preseeded.category} weak area. Send the prompt below and I will coach you with simple examples.`
        : 'Welcome! Share any English sentence by text or voice. I will explain corrections, share natural alternatives, and ask follow-up questions tailored to your profile.',
      nativeExplanation: '',
      correction: '',
      vocabularyTip: 'Try asking: "Yesterday I go to the railway station for buy ticket."',
      naturalAlternatives: [],
      nextPrompt: '',
    },
  ]);

  useEffect(() => {
    let active = true;
    setSavedHistory([]);
    setStudentMistakes([]);
    async function hydrate() {
      if (!user?.uid) return;
      const [convos, mistakes] = await Promise.all([
        loadRecentAiConversations(user, 'tutor', 15),
        loadStudentMistakes(user, 20),
      ]);
      if (!active) return;
      setSavedHistory(convos);
      setStudentMistakes(mistakes);
    }
    hydrate();
    return () => {
      active = false;
      playerRef.current?.stop();
      captureRef.current?.cancel?.();
    };
  }, [user]);

  async function handleSpeakReply(text) {
    if (!text) return;
    playerRef.current?.stop();
    const player = createVoicePlayer();
    playerRef.current = player;
    try {
      await player.play(text, { geminiVoice: 'Kore', rate: 0.98 });
    } catch {
      setError('Audio playback could not start right now.');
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
        setError(err?.message || 'Microphone is unavailable. You can type your message anytime.');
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
            setError('No speech detected. Please speak again or type your message.');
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

    const nextHistory = messages.map((m) => ({
      role: m.role,
      content: m.role === 'user' ? m.text : m.reply,
    }));
    setMessages((prev) => [...prev, { role: 'user', text: trimmed }]);
    setInput('');
    setLoading(true);

    const studentContext = buildStudentContextSnapshot({
      profile,
      skillProfile,
      mistakes: studentMistakes,
    });

    try {
      const data = await callAiEndpoint('/api/ai/tutor', {
        message: trimmed,
        language,
        explainInMyLanguage,
        topic,
        level: skillProfile.writingLevel,
        history: nextHistory,
        studentContext,
      });
      if (data?.provider) {
        setActiveProvider(`Gemini (${data.model || 'configured'})`);
      }
      setMessages((prev) => [...prev, { role: 'assistant', ...data }]);

      if (user?.emailVerified || isGuestUser(user)) {
        await saveAiConversationLog(user, {
          mode: 'tutor',
          title: trimmed.slice(0, 80),
          language: explainInMyLanguage ? language : 'English',
          summary: String(data.reply || '').slice(0, 400),
        });
        setSavedHistory((prev) => [
          { id: `local_${Date.now()}`, title: trimmed.slice(0, 80), summary: data.reply, createdAt: new Date().toISOString() },
          ...prev,
        ]);

        if (data.correction && data.correction.toLowerCase() !== 'none' && data.correction.length > 3) {
          await recordMistakeEntry(user, {
            category: data.mistakeCategory || 'Grammar',
            original: trimmed,
            corrected: data.correction,
            explanation: data.nativeExplanation || data.reply || '',
          });
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell title="AI English Tutor">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI English Tutor</h1>
          <p className="page-subtitle">
            Text and voice coaching synced to your class, learning goals, and mistake history across 7 explanation languages.
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowHistory((v) => !v)}
          >
            <History size={15} aria-hidden="true" />
            <span>{showHistory ? 'Hide History' : `History (${savedHistory.length})`}</span>
          </button>
          <Link to="/ai/live-voice" className="btn btn-primary btn-sm">
            <Mic size={15} aria-hidden="true" />
            <span>Open Live Voice Tutor</span>
          </Link>
        </div>
      </div>

      {showHistory && (
        <section className="surface-card" style={{ marginBottom: 16 }}>
          <h2 className="card-title" style={{ marginBottom: 10 }}>Recent Tutor Conversation History</h2>
          {savedHistory.length === 0 ? (
            <div className="empty-state">Your saved tutoring exchanges will appear here automatically.</div>
          ) : (
            <div className="lab-history-list">
              {savedHistory.map((item) => (
                <div key={item.id} className="lab-history-item">
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                    <strong>{item.title}</strong>
                    <span style={{ fontSize: '0.78rem' }}>{formatShortDate(item.createdAt)}</span>
                  </div>
                  <span>{item.summary}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <div className="chat-panel">
        <div className="chat-toolbar">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className={`toggle-control ${explainInMyLanguage ? 'is-on' : ''}`}
              aria-pressed={explainInMyLanguage}
              onClick={() => setExplainInMyLanguage((v) => !v)}
            >
              <Languages size={15} aria-hidden="true" />
              <span>Explain in My Language: {explainInMyLanguage ? 'On' : 'English only'}</span>
            </button>

            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 600 }}>
              <span>Language</span>
              <select
                className="field-select"
                style={{ width: 'auto', padding: '5px 10px', fontSize: '0.84rem' }}
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                disabled={!explainInMyLanguage}
              >
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <option key={lang} value={lang}>{lang}</option>
                ))}
              </select>
            </label>

            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 600 }}>
              <span>Topic</span>
              <select
                className="field-select"
                style={{ width: 'auto', padding: '5px 10px', fontSize: '0.84rem' }}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              >
                <option>Grammar &amp; Sentence Correction</option>
                <option>Daily Conversation</option>
                <option>Job Interview Prep</option>
                <option>Vocabulary &amp; Idioms</option>
                <option>School Exam Writing</option>
              </select>
            </label>
          </div>
          <span className="meta-row">
            {profile?.educationStage || 'Learner'} · {skillProfile.writingLevel}
            {activeProvider ? ` · ${activeProvider}` : ''}
          </span>
        </div>

        <div style={{ padding: '8px 18px', borderBottom: '1px solid var(--border-subtle)', fontSize: '0.82rem', color: 'var(--text-secondary)', background: 'var(--bg-surface)' }}>
          {explainInMyLanguage
            ? getScaffoldingHint(skillProfile.writingLevel, language)
            : 'English-only immersion mode is enabled.'}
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
                  <p>{msg.reply}</p>
                  <div style={{ marginTop: 6 }}>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleSpeakReply(msg.reply)}
                    >
                      <Volume2 size={13} aria-hidden="true" />
                      <span>Listen</span>
                    </button>
                  </div>
                  {msg.correction && msg.correction.toLowerCase() !== 'none' && (
                    <div className="chat-note-row">
                      <strong>Improved sentence:</strong> {msg.correction}
                    </div>
                  )}
                  {Array.isArray(msg.naturalAlternatives) && msg.naturalAlternatives.length > 0 && (
                    <div className="chat-note-row">
                      <strong>Natural alternatives:</strong>
                      <ul className="track-list" style={{ marginTop: 4 }}>
                        {msg.naturalAlternatives.map((alt, i) => <li key={i}>{alt}</li>)}
                      </ul>
                    </div>
                  )}
                  {msg.nativeExplanation && (
                    <div className="chat-note-row">
                      <strong>{explainInMyLanguage ? `${language} explanation:` : 'Explanation:'}</strong> {msg.nativeExplanation}
                    </div>
                  )}
                  {msg.vocabularyTip && (
                    <div className="chat-note-row">
                      <strong>Vocabulary tip:</strong> {msg.vocabularyTip}
                    </div>
                  )}
                  {msg.nextPrompt && (
                    <div className="chat-note-row">
                      <strong>Try next:</strong> {msg.nextPrompt}
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
          {loading && (
            <div className="chat-bubble chat-bubble-ai">Thinking through your sentence...</div>
          )}
        </div>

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
            aria-label={recording ? 'Stop recording and transcribe' : 'Record voice message'}
          >
            {recording ? <Square size={14} /> : <Mic size={15} />}
          </button>
          <input
            type="text"
            className="field-input"
            aria-label="Message AI English Tutor"
            placeholder={transcribing ? 'Transcribing your voice...' : 'Ask a grammar question or speak a sentence...'}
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
