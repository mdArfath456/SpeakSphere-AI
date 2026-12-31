import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Check,
  Copy,
  Download,
  Languages,
  Mic,
  MicOff,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Send,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { LiveVoiceOrb } from '../../components/LiveVoiceOrb.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useLiveVoice } from '../../contexts/LiveVoiceContext.jsx';
import { SUPPORTED_LANGUAGES } from '../../lib/lsrwEngine.js';
import { formatConversationTimer } from '../../lib/audioUtils.js';
import {
  LIVE_VOICE_OPTIONS,
  LIVE_VOICE_STATES,
} from '../../services/liveVoiceSessionService.js';

const CONVERSATION_TOPICS = [
  'Everyday Conversation',
  'My Day & Routines',
  'College & Campus Life',
  'Job Interview Practice',
  'Travel & Directions',
  'Workplace Communication',
  'General Knowledge & AI',
];

const STATUS_LABEL_MAP = {
  [LIVE_VOICE_STATES.CONNECTING]: 'Connecting to AI Tutor',
  [LIVE_VOICE_STATES.CONNECTED]: 'Connected',
  [LIVE_VOICE_STATES.LISTENING]: 'Listening',
  [LIVE_VOICE_STATES.PROCESSING]: 'Thinking',
  [LIVE_VOICE_STATES.SPEAKING]: 'AI Speaking',
  [LIVE_VOICE_STATES.INTERRUPTED]: 'Listening',
  [LIVE_VOICE_STATES.RECONNECTING]: 'Reconnecting',
  [LIVE_VOICE_STATES.SESSION_EXPIRED]: 'Session Expired',
  [LIVE_VOICE_STATES.AUTH_FAILED]: 'Authentication Failed',
  [LIVE_VOICE_STATES.QUOTA_EXCEEDED]: 'Quota Exceeded',
  [LIVE_VOICE_STATES.CONNECTION_LOST]: 'Connection Lost',
  [LIVE_VOICE_STATES.ERROR]: 'Connection Error',
};

const WARNING_STATES = new Set([
  LIVE_VOICE_STATES.RECONNECTING,
  LIVE_VOICE_STATES.SESSION_EXPIRED,
  LIVE_VOICE_STATES.CONNECTION_LOST,
]);

const ERROR_STATES = new Set([
  LIVE_VOICE_STATES.AUTH_FAILED,
  LIVE_VOICE_STATES.QUOTA_EXCEEDED,
  LIVE_VOICE_STATES.ERROR,
]);

export function LiveVoiceTutorPage() {
  const { user } = useAuth();
  const {
    language,
    setLanguage,
    explainInMyLanguage,
    setExplainInMyLanguage,
    topic,
    setTopic,
    voiceName,
    setVoiceName,
    sessionState,
    isSessionActive,
    activeModel,
    transport,
    healthStatus,
    micPermission,
    micMuted,
    speakerMuted,
    volume,
    micLevel,
    aiLevel,
    elapsedSeconds,
    error,
    notice,
    checkingConnection,
    transcript,
    liveUserDraft,
    liveAiDraft,
    startConversation,
    retryConnection,
    endConversation,
    clearConversation,
    sendTypedMessage,
    toggleMicMute,
    toggleSpeakerMute,
    changeVolume,
    testLiveConnection,
  } = useLiveVoice();

  const [textDraft, setTextDraft] = useState('');
  const [copiedTranscript, setCopiedTranscript] = useState(false);
  const transcriptListRef = useRef(null);

  // Scroll only inside the transcript container so the outer page never jumps unexpectedly
  useEffect(() => {
    const el = transcriptListRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [transcript, liveUserDraft, liveAiDraft]);

  function handleSendTypedMessage(e) {
    e.preventDefault();
    const clean = textDraft.trim();
    if (!clean) return;
    setTextDraft('');
    sendTypedMessage(clean);
  }

  function buildTranscriptText() {
    const lines = [
      `SpeakSphere AI — Live Voice Tutor Transcript`,
      `Topic: ${topic}`,
      `Date: ${new Date().toLocaleString()}`,
      '',
    ];
    for (const item of transcript) {
      const speaker = item.role === 'user' ? 'You' : 'Maya';
      lines.push(`${speaker}: ${item.text}`);
    }
    return lines.join('\n');
  }

  async function handleCopyTranscript() {
    if (transcript.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildTranscriptText());
      setCopiedTranscript(true);
      window.setTimeout(() => setCopiedTranscript(false), 2000);
    } catch {
      setCopiedTranscript(false);
    }
  }

  function handleDownloadTranscript() {
    if (transcript.length === 0) return;
    const blob = new Blob([buildTranscriptText()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `speaksphere-live-transcript-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  const isBusyConnecting =
    sessionState === LIVE_VOICE_STATES.CONNECTING
    || sessionState === LIVE_VOICE_STATES.RECONNECTING;

  const canRetry =
    !isSessionActive
    && !isBusyConnecting
    && (
      Boolean(error)
      || sessionState === LIVE_VOICE_STATES.SESSION_EXPIRED
      || sessionState === LIVE_VOICE_STATES.CONNECTION_LOST
      || sessionState === LIVE_VOICE_STATES.AUTH_FAILED
      || sessionState === LIVE_VOICE_STATES.QUOTA_EXCEEDED
      || sessionState === LIVE_VOICE_STATES.ERROR
    );

  const statusLabel = STATUS_LABEL_MAP[sessionState]
    || (healthStatus === 'online'
      ? 'Live API Ready'
      : healthStatus === 'offline'
        ? 'Live API Unavailable'
        : 'Checking status...');

  const dotClass = isSessionActive
    ? 'is-live'
    : WARNING_STATES.has(sessionState)
      ? 'is-warning'
      : ERROR_STATES.has(sessionState) || healthStatus === 'offline'
        ? 'is-error'
        : healthStatus === 'online'
          ? 'is-online'
          : '';

  const transportLabel = transport === 'websocket'
    ? 'WebSocket'
    : transport === 'http-stream'
      ? 'HTTP Live Stream'
      : '';

  return (
    <AppShell title="Live Voice Tutor">
      <div className="page-header">
        <div>
          <h1 className="page-title">Real-Time AI Voice Tutor</h1>
          <p className="page-subtitle">
            Natural, continuous two-way voice conversation powered directly by Google Gemini Live API — interrupt anytime, switch languages smoothly, and keep full context even while browsing other sections.
          </p>
        </div>
      </div>

      <div className="live-studio-grid">
        {/* Left: Audio-Reactive Voice Orb & Minimal Controls */}
        <section className="live-stage-card" aria-label="Real-time voice controls">
          <div className="live-stage-top">
            <span className="live-status-pill" aria-live="polite">
              <span className={`live-status-dot ${dotClass}`} aria-hidden="true" />
              <span>{statusLabel}</span>
            </span>
            <span className="live-timer" aria-label="Live call timer">
              {formatConversationTimer(elapsedSeconds)}
            </span>
          </div>

          <LiveVoiceOrb
            state={sessionState}
            micLevel={micMuted ? 0 : micLevel}
            aiLevel={speakerMuted ? 0 : aiLevel}
          />

          <div className="live-primary-controls">
            {!isSessionActive && !isBusyConnecting ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
                {canRetry ? (
                  <button
                    type="button"
                    className="btn-live-start"
                    onClick={retryConnection}
                    disabled={healthStatus === 'offline'}
                  >
                    <RefreshCw size={17} aria-hidden="true" />
                    <span>Retry Connection</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-live-start"
                    onClick={startConversation}
                    disabled={healthStatus === 'offline'}
                  >
                    <PhoneCall size={18} aria-hidden="true" />
                    <span>Start Conversation</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                <button
                  type="button"
                  className={`btn-live-icon ${micMuted ? 'is-muted' : ''}`}
                  onClick={toggleMicMute}
                  aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                  aria-pressed={micMuted}
                >
                  {micMuted ? <MicOff size={20} aria-hidden="true" /> : <Mic size={20} aria-hidden="true" />}
                </button>
                <button
                  type="button"
                  className="btn-live-end"
                  onClick={endConversation}
                >
                  <PhoneOff size={18} aria-hidden="true" />
                  <span>End Conversation</span>
                </button>
              </>
            )}
          </div>

          <div className="live-audio-settings">
            <div className="live-slider-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={toggleSpeakerMute}
                aria-label={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
                aria-pressed={speakerMuted}
              >
                {speakerMuted ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
              </button>
              <input
                type="range"
                min="0"
                max="1"
                step="0.05"
                value={speakerMuted ? 0 : volume}
                aria-label="Tutor speaker volume"
                onChange={(e) => changeVolume(e.target.value)}
              />
              <span className="mono" style={{ minWidth: 36, textAlign: 'right' }}>
                {speakerMuted ? '0%' : `${Math.round(volume * 100)}%`}
              </span>
            </div>

            <label className="field-group" style={{ gap: 6 }}>
              <span className="field-label" style={{ fontSize: '0.8rem' }}>Maya&apos;s Live Voice</span>
              <select
                className="field-select"
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                disabled={isSessionActive || isBusyConnecting}
              >
                {LIVE_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id}>{v.label}</option>
                ))}
              </select>
            </label>

            <div className="live-meta-note">
              Microphone: <strong>{micPermission === 'granted' ? 'Allowed' : micPermission === 'denied' ? 'Blocked' : 'Prompt on start'}</strong>
              {activeModel ? ` · ${activeModel}` : ''}
              {transportLabel ? ` · ${transportLabel}` : ''}
              <br />
              16 kHz PCM / 24 kHz native audio
            </div>
          </div>
        </section>

        {/* Right: Optional Live Transcript Companion & Mid-Session Context Switchers */}
        <section className="live-transcript-card" aria-label="Live conversation transcript">
          <div className="live-transcript-head">
            <div className="live-transcript-controls">
              <select
                className="field-select"
                style={{ width: 'auto', padding: '5px 10px', fontSize: '0.82rem' }}
                aria-label="Conversation topic"
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
              >
                {CONVERSATION_TOPICS.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>

              <button
                type="button"
                className={`toggle-control ${explainInMyLanguage ? 'is-on' : ''}`}
                aria-pressed={explainInMyLanguage}
                onClick={() => setExplainInMyLanguage((v) => !v)}
              >
                <Languages size={14} aria-hidden="true" />
                <span>{explainInMyLanguage ? language : 'English'}</span>
              </button>

              {explainInMyLanguage && (
                <select
                  className="field-select"
                  style={{ width: 'auto', padding: '5px 10px', fontSize: '0.82rem' }}
                  aria-label="Support language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {SUPPORTED_LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>{lang}</option>
                  ))}
                </select>
              )}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              {transcript.length > 0 && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleCopyTranscript}
                    aria-label="Copy transcript"
                  >
                    {copiedTranscript ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    <span>{copiedTranscript ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleDownloadTranscript}
                    aria-label="Download transcript as text file"
                  >
                    <Download size={14} aria-hidden="true" />
                    <span>Save</span>
                  </button>
                </>
              )}
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={clearConversation}
                disabled={transcript.length === 0 && !liveUserDraft && !liveAiDraft}
              >
                <Trash2 size={14} aria-hidden="true" />
                <span>Clear</span>
              </button>
            </div>
          </div>

          <div className="live-transcript-list" ref={transcriptListRef}>
            {transcript.length === 0 && !liveUserDraft && !liveAiDraft && (
              <div className="live-empty-transcript">
                <strong>Continuous voice conversation</strong>
                <span>
                  Click <strong>Start Conversation</strong> once. Maya will greet you out loud, listen continuously, handle interruptions naturally, and remember follow-up questions throughout the session.
                </span>
                <div className="chip-row" style={{ justifyContent: 'center', marginTop: 8 }} aria-label="Quick topic starters">
                  {CONVERSATION_TOPICS.slice(0, 5).map((starter) => {
                    const isActive = topic === starter;
                    return (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => setTopic(starter)}
                        aria-pressed={isActive}
                        style={{
                          cursor: 'pointer',
                          padding: '6px 12px',
                          borderRadius: 999,
                          fontSize: '0.8rem',
                          fontWeight: 600,
                          border: isActive ? '1px solid var(--primary, #635bff)' : '1px solid var(--border-subtle, #e2e8f0)',
                          background: isActive ? 'rgba(99, 91, 255, 0.1)' : 'var(--bg-surface, #ffffff)',
                          color: isActive ? 'var(--primary, #635bff)' : 'var(--text-secondary, #475569)',
                          transition: 'all 140ms ease',
                        }}
                      >
                        {starter}
                      </button>
                    );
                  })}
                </div>
                <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  You can switch between English, Hindi, Telugu, and other supported languages mid-call without restarting.
                </span>
              </div>
            )}

            {transcript.map((item) => (
              <div key={item.id} className={`live-bubble-wrap ${item.role === 'user' ? 'is-user' : 'is-assistant'}`}>
                <span className="live-bubble-meta">{item.role === 'user' ? 'You' : 'Maya'}</span>
                <div className="live-bubble">{item.text}</div>
              </div>
            ))}

            {liveUserDraft && (
              <div className="live-bubble-wrap is-user">
                <span className="live-bubble-meta">You (speaking...)</span>
                <div className="live-bubble is-streaming">{liveUserDraft}</div>
              </div>
            )}

            {liveAiDraft && (
              <div className="live-bubble-wrap is-assistant">
                <span className="live-bubble-meta">Maya (speaking...)</span>
                <div className="live-bubble is-streaming">{liveAiDraft}</div>
              </div>
            )}
          </div>

          {error && (
            <div style={{ padding: '0 16px 10px' }}>
              <div className="alert alert-error" role="alert" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <span>{error}</span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={retryConnection}
                    disabled={isBusyConnecting || healthStatus === 'offline'}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>Retry Connection</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={testLiveConnection}
                    disabled={checkingConnection || !user}
                  >
                    {checkingConnection ? 'Checking...' : 'Test Live Connection'}
                  </button>
                  <Link to="/ai/tutor" style={{ fontSize: '0.84rem', fontWeight: 600, color: 'inherit', textDecoration: 'underline' }}>
                    Open AI Text Tutor
                  </Link>
                </div>
              </div>
            </div>
          )}

          {notice && !error && (
            <div style={{ padding: '0 16px 10px' }}>
              <div className="alert alert-info" role="status">{notice}</div>
            </div>
          )}

          <form className="live-text-row" onSubmit={handleSendTypedMessage}>
            <input
              type="text"
              className="field-input"
              aria-label="Optional text message during live voice session"
              placeholder="Optional: type a quick follow-up inside the live call..."
              value={textDraft}
              onChange={(e) => setTextDraft(e.target.value)}
              disabled={!isSessionActive}
            />
            <button
              type="submit"
              className="btn btn-secondary"
              disabled={!isSessionActive || !textDraft.trim()}
            >
              <Send size={15} aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
        </section>
      </div>
    </AppShell>
  );
}
