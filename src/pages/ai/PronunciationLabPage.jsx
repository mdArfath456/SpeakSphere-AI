import React, { useEffect, useRef, useState } from 'react';
import { History, Mic, Play, Square, Volume2 } from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { PRONUNCIATION_DRILLS } from '../../data/curriculum.js';
import { createAudioRecorder } from '../../services/speechRecognitionService.js';
import { callAiEndpoint } from '../../lib/apiClient.js';
import { computeWordMatchReport, formatShortDate } from '../../lib/learningLabs.js';
import { transcribeAudioBlob } from '../../services/aiConversationService.js';
import { createVoicePlayer } from '../../services/textToSpeechService.js';
import { isGuestUser } from '../../lib/guestSession.js';
import { loadPronunciationHistory, logVerifiedActivity } from '../../services/learningLabService.js';

export function PronunciationLabPage() {
  const { user, profile } = useAuth();
  const [selectedId, setSelectedId] = useState(PRONUNCIATION_DRILLS[0].id);
  const [customSentence, setCustomSentence] = useState('');
  const [spokenText, setSpokenText] = useState('');
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [playbackUrl, setPlaybackUrl] = useState('');
  const [result, setResult] = useState(null);
  const [wordReport, setWordReport] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const captureRef = useRef(null);
  const playerRef = useRef(null);
  const lastAudioUrlRef = useRef('');

  const drill = PRONUNCIATION_DRILLS.find((d) => d.id === selectedId) || PRONUNCIATION_DRILLS[0];
  const targetSentence = customSentence.trim() || drill.sentence;

  useEffect(() => {
    let active = true;
    setHistory([]);
    async function load() {
      if (!user?.uid) return;
      const items = await loadPronunciationHistory(user, 12);
      if (active) setHistory(items);
    }
    load();
    return () => {
      active = false;
      captureRef.current?.cancel?.();
      playerRef.current?.stop();
      if (lastAudioUrlRef.current) URL.revokeObjectURL(lastAudioUrlRef.current);
    };
  }, [user]);

  function clearAudioUrl() {
    if (lastAudioUrlRef.current) {
      URL.revokeObjectURL(lastAudioUrlRef.current);
      lastAudioUrlRef.current = '';
    }
    setPlaybackUrl('');
  }

  function selectDrill(id) {
    setSelectedId(id);
    setCustomSentence('');
    setSpokenText('');
    setResult(null);
    setWordReport(null);
    setError('');
    clearAudioUrl();
  }

  async function handleListenModel(rate = 0.92) {
    playerRef.current?.stop();
    const player = createVoicePlayer();
    playerRef.current = player;
    try {
      await player.play(targetSentence, { geminiVoice: 'Kore', rate });
    } catch {
      setError('Could not play model pronunciation right now.');
    }
  }

  async function handleMic() {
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
        setError(err?.message || 'Microphone access failed. Check permissions or use text input.');
        setRecording(false);
        setTranscribing(false);
      },
      onComplete: async (audio) => {
        setRecording(false);
        setTranscribing(true);
        try {
          clearAudioUrl();
          const url = URL.createObjectURL(audio.blob);
          lastAudioUrlRef.current = url;
          setPlaybackUrl(url);

          const stt = await transcribeAudioBlob({
            blob: audio.blob,
            mimeType: audio.mimeType,
            durationMs: audio.durationMs,
            language: 'English',
          });
          if (stt?.transcript) {
            setSpokenText(stt.transcript);
          } else {
            setError('No clear speech was detected. Please record again closer to your microphone.');
          }
        } catch (err) {
          setError(err?.message || 'Could not transcribe recording. You can type what you read instead.');
        } finally {
          setTranscribing(false);
        }
      },
    });
    if (started) setRecording(true);
  }

  async function handleCheck() {
    if (!spokenText.trim()) {
      setError('Record your voice or type the sentence you practised.');
      return;
    }
    setError('');
    setLoading(true);
    const report = computeWordMatchReport(targetSentence, spokenText.trim());
    setWordReport(report);

    try {
      const data = await callAiEndpoint('/api/ai/pronunciation', {
        targetPhrase: targetSentence,
        spokenText: spokenText.trim(),
        language: profile?.preferredLanguage || 'English',
      });
      setResult(data);

      if (user?.emailVerified || isGuestUser(user)) {
        await logVerifiedActivity(user, {
          skill: 'speaking',
          title: `Pronunciation: ${customSentence.trim() ? 'Custom sentence' : drill.focus}`.slice(0, 140),
          minutes: 3,
          score: report.matchPercent,
        });
        setHistory((prev) => [
          {
            id: `local_${Date.now()}`,
            title: `Pronunciation: ${customSentence.trim() ? 'Custom sentence' : drill.focus}`,
            score: report.matchPercent,
            createdAt: new Date().toISOString(),
          },
          ...prev,
        ]);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <AppShell title="Pronunciation & Fluency Lab">
      <div className="page-header">
        <div>
          <h1 className="page-title">AI Pronunciation &amp; Fluency Lab</h1>
          <p className="page-subtitle">
            Record your voice, hear your own playback, compare captured transcripts word-by-word, and receive honest stress &amp; rhythm coaching.
          </p>
        </div>
      </div>

      <div className="lab-honest-note" style={{ marginBottom: 16 }}>
        <strong>Honest measurement note:</strong> SpeakSphere AI compares your real speech-to-text transcript against the target sentence to report exact word matches. It never fabricates phoneme-level or acoustic accent scores from text.
      </div>

      <div className="module-layout">
        <div className="activity-picker" role="list" aria-label="Pronunciation drills">
          {PRONUNCIATION_DRILLS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`activity-picker-item ${item.id === selectedId && !customSentence ? 'is-active' : ''}`}
              onClick={() => selectDrill(item.id)}
            >
              <span className="activity-picker-title">{item.focus}</span>
              <span className="activity-picker-meta">{item.sentence.slice(0, 42)}...</span>
            </button>
          ))}
        </div>

        <section className="surface-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div className="field-group">
            <label className="field-label" htmlFor="pron-custom">Optional: practise your own sentence</label>
            <input
              id="pron-custom"
              type="text"
              className="field-input"
              value={customSentence}
              onChange={(e) => setCustomSentence(e.target.value)}
              placeholder="Leave blank to practise the selected drill below..."
            />
          </div>

          <div>
            <div className="meta-row" style={{ marginBottom: 6 }}>
              <span>{customSentence.trim() ? 'Custom Sentence Practice' : drill.focus}</span>
            </div>
            <h2 style={{ fontSize: '1.35rem', lineHeight: 1.4 }}>{targetSentence}</h2>
          </div>

          <div className="audio-controls-bar">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleListenModel(0.84)}>
              <Play size={15} aria-hidden="true" />
              <span>Listen slow</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleListenModel(1.0)}>
              <Volume2 size={15} aria-hidden="true" />
              <span>Listen normal</span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${recording ? 'btn-indigo' : 'btn-primary'}`}
              onClick={handleMic}
              disabled={transcribing}
            >
              {recording ? <Square size={14} /> : <Mic size={15} />}
              <span>
                {recording ? 'Stop & Transcribe' : transcribing ? 'Transcribing...' : 'Record Speech'}
              </span>
            </button>
          </div>

          {playbackUrl && (
            <div>
              <span className="field-label" style={{ display: 'block', marginBottom: 6 }}>Play back your recording</span>
              <audio controls src={playbackUrl} style={{ width: '100%', maxWidth: 420 }} />
            </div>
          )}

          <div className="field-group">
            <label className="field-label" htmlFor="pron-input">Captured or typed transcript</label>
            <input
              id="pron-input"
              type="text"
              className="field-input"
              value={spokenText}
              onChange={(e) => setSpokenText(e.target.value)}
              placeholder="Your spoken transcript appears here, or type to check..."
            />
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          <div>
            <button type="button" className="btn btn-primary" onClick={handleCheck} disabled={loading || transcribing}>
              {loading ? 'Analyzing transcript...' : 'Analyze Transcript & Stress'}
            </button>
          </div>

          {wordReport && (
            <div className="surface-card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="card-title-row">
                <h3 className="card-title">Word-Level Transcript Match</h3>
                <span className="kpi-value" style={{ fontSize: '1.3rem' }}>
                  {wordReport.matchedCount}/{wordReport.targetCount} ({wordReport.matchPercent}%)
                </span>
              </div>
              <div className="lab-match-tokens">
                {wordReport.matchedWords.map((w, i) => (
                  <span key={`ok-${i}`} className="lab-token lab-token-ok">{w}</span>
                ))}
                {wordReport.missingWords.map((w, i) => (
                  <span key={`miss-${i}`} className="lab-token lab-token-miss">missing: {w}</span>
                ))}
              </div>
              {wordReport.extraWords.length > 0 && (
                <p style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  <strong>Extra captured words:</strong> {wordReport.extraWords.join(', ')}
                </p>
              )}

              {result && (
                <>
                  <p><strong>Coaching feedback:</strong> {result.feedback}</p>
                  {result.fluencyObservation && (
                    <p><strong>Fluency note:</strong> {result.fluencyObservation}</p>
                  )}
                  <p><strong>Stress &amp; intonation tip:</strong> {result.stressTip}</p>
                  <p style={{ fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                    <strong>Tip ({profile?.preferredLanguage || 'English'}):</strong> {result.nativeTip}
                  </p>
                  {Array.isArray(result.wordsToPractice) && result.wordsToPractice.length > 0 && (
                    <div className="meta-row">
                      <strong>Focus words:</strong>
                      <span>{result.wordsToPractice.join(' · ')}</span>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </section>
      </div>

      <section className="surface-card" style={{ marginTop: 18 }}>
        <div className="card-title-row" style={{ marginBottom: 10 }}>
          <h2 className="card-title" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <History size={16} aria-hidden="true" />
            Practice Improvement History
          </h2>
          <span className="meta-row">{history.length} recorded drills</span>
        </div>
        {history.length === 0 ? (
          <div className="empty-state">Complete your first drill above to start tracking word-match progress over time.</div>
        ) : (
          <div className="lab-history-list">
            {history.map((item) => (
              <div key={item.id} className="lab-history-item" style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{item.title}</strong>
                  <span style={{ display: 'block', fontSize: '0.78rem' }}>{formatShortDate(item.createdAt)}</span>
                </div>
                <span className="mono" style={{ fontWeight: 700, color: 'var(--indigo-900)' }}>
                  {item.score}% word match
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </AppShell>
  );
}
