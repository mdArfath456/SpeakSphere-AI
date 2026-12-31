import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { useAuth } from './AuthContext.jsx';
import { getMicrophonePermissionState } from '../services/speechRecognitionService.js';
import {
  LIVE_VOICE_STATES,
  createLiveVoiceSessionController,
} from '../services/liveVoiceSessionService.js';
import { loadStudentMistakes } from '../services/learningLabService.js';
import { mapLiveErrorCodeToState } from '../lib/liveAudioPipeline.js';
import { getActiveAuthToken } from '../lib/apiClient.js';
import { buildApiUrl } from '../lib/apiConfig.js';
import { isGuestUser } from '../lib/guestSession.js';
import {
  ERROR_CATEGORIES,
  classifyAppError,
  fetchWithTimeout,
  logAppError,
} from '../lib/errorHandler.js';

const LiveVoiceContext = createContext(null);

const INACTIVE_TERMINAL_STATES = new Set([
  LIVE_VOICE_STATES.IDLE,
  LIVE_VOICE_STATES.ERROR,
  LIVE_VOICE_STATES.SESSION_EXPIRED,
  LIVE_VOICE_STATES.AUTH_FAILED,
  LIVE_VOICE_STATES.QUOTA_EXCEEDED,
  LIVE_VOICE_STATES.CONNECTION_LOST,
]);

/**
 * Holds a single app-wide Gemini Live Voice controller so navigating across
 * workspace routes never tears down an active call or loses conversation state.
 * Cleans up automatically when the user signs out or switches accounts.
 */
export function LiveVoiceProvider({ children }) {
  const { user, profile, skillProfile } = useAuth();
  const userId = user?.uid || '';

  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');
  const [explainInMyLanguage, setExplainInMyLanguage] = useState(
    Boolean(profile?.preferredLanguage && profile.preferredLanguage !== 'English'),
  );
  const [topic, setTopic] = useState('Everyday Conversation');
  const [voiceName, setVoiceName] = useState('Zephyr');

  const [sessionState, setSessionState] = useState(LIVE_VOICE_STATES.IDLE);
  const [isSessionActive, setIsSessionActive] = useState(false);
  const [activeModel, setActiveModel] = useState('');
  const [transport, setTransport] = useState('');
  const [healthStatus, setHealthStatus] = useState('checking'); // checking | online | offline
  const [micPermission, setMicPermission] = useState('unknown');
  const [micMuted, setMicMuted] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [micLevel, setMicLevel] = useState(0);
  const [aiLevel, setAiLevel] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [notice, setNotice] = useState('');
  const [checkingConnection, setCheckingConnection] = useState(false);

  const [transcript, setTranscript] = useState([]);
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [liveAiDraft, setLiveAiDraft] = useState('');
  const [recentMistakes, setRecentMistakes] = useState([]);

  const controllerRef = useRef(null);
  const userBufferRef = useRef('');
  const aiBufferRef = useRef('');
  const transcriptRef = useRef([]);
  const noticeTimerRef = useRef(null);
  const prevUserIdRef = useRef('');
  const profileLangInitRef = useRef(false);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  // Seed default feedback language once profile loads (only when no call is active)
  useEffect(() => {
    if (profileLangInitRef.current || isSessionActive || !profile?.preferredLanguage) return;
    profileLangInitRef.current = true;
    setLanguage(profile.preferredLanguage);
    setExplainInMyLanguage(profile.preferredLanguage !== 'English');
  }, [profile?.preferredLanguage, isSessionActive]);

  const showTransientNotice = useCallback((message, durationMs = 3800) => {
    if (noticeTimerRef.current) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNotice(message);
    if (durationMs > 0) {
      noticeTimerRef.current = window.setTimeout(() => {
        noticeTimerRef.current = null;
        setNotice((prev) => (prev === message ? '' : prev));
      }, durationMs);
    }
  }, []);

  const flushUserBuffer = useCallback(() => {
    const clean = userBufferRef.current.trim();
    if (!clean) return;
    userBufferRef.current = '';
    setLiveUserDraft('');
    setTranscript((prev) => [
      ...prev,
      { id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'user', text: clean },
    ]);
  }, []);

  const flushAiBuffer = useCallback(() => {
    const clean = aiBufferRef.current.trim();
    if (!clean) return;
    aiBufferRef.current = '';
    setLiveAiDraft('');
    setTranscript((prev) => [
      ...prev,
      { id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, role: 'assistant', text: clean },
    ]);
  }, []);

  const checkHealth = useCallback(async () => {
    try {
      const res = await fetchWithTimeout(buildApiUrl('/api/health'), { method: 'GET', cache: 'no-store' }, 8000);
      if (!res.ok) throw new Error('offline');
      const data = await res.json();
      setHealthStatus(data?.geminiLiveConfigured ? 'online' : 'offline');
      if (data?.geminiLiveModel) setActiveModel(data.geminiLiveModel);
    } catch (err) {
      logAppError({ error: err, category: ERROR_CATEGORIES.VOICE, feature: 'live-voice-health', level: 'warn' });
      setHealthStatus('offline');
    }
  }, []);

  // Create controller once for the lifetime of the app
  useEffect(() => {
    getMicrophonePermissionState().then(setMicPermission);
    checkHealth();

    let mounted = true;
    controllerRef.current = createLiveVoiceSessionController({
      onStateChange: (nextState) => {
        if (!mounted) return;
        setSessionState(nextState);
        if (INACTIVE_TERMINAL_STATES.has(nextState)) {
          setIsSessionActive(false);
          setMicLevel(0);
          setAiLevel(0);
        } else if (nextState === LIVE_VOICE_STATES.RECONNECTING) {
          showTransientNotice('Reconnecting your live voice session...', 0);
        }
      },
      onMicLevel: (level) => {
        if (mounted) setMicLevel(level);
      },
      onAiLevel: (level) => {
        if (mounted) setAiLevel(level);
      },
      onMicPermissionChange: (perm) => {
        if (mounted) setMicPermission(perm);
      },
      onReady: (info) => {
        if (!mounted) return;
        setIsSessionActive(true);
        setError('');
        setErrorCode('');
        setActiveModel(info?.model || 'gemini-4-live');
        setTransport(controllerRef.current?.getTransport?.() || '');
        if (info?.resumed) {
          showTransientNotice('Reconnected seamlessly — continuing right where you left off!');
        } else {
          showTransientNotice('Connected! Just start speaking — Maya listens continuously.');
        }
      },
      onInputTranscript: (chunk) => {
        if (!mounted || !chunk) return;
        if (aiBufferRef.current.trim()) {
          flushAiBuffer();
        }
        userBufferRef.current += chunk;
        setLiveUserDraft(userBufferRef.current);
      },
      onOutputTranscript: (chunk) => {
        if (!mounted || !chunk) return;
        if (userBufferRef.current.trim()) {
          flushUserBuffer();
        }
        aiBufferRef.current += chunk;
        setLiveAiDraft(aiBufferRef.current);
      },
      onInterrupted: () => {
        if (!mounted) return;
        flushAiBuffer();
      },
      onTurnComplete: () => {
        if (!mounted) return;
        flushUserBuffer();
        flushAiBuffer();
      },
      onError: (msg, code) => {
        if (!mounted) return;
        flushUserBuffer();
        flushAiBuffer();
        if (noticeTimerRef.current) {
          window.clearTimeout(noticeTimerRef.current);
          noticeTimerRef.current = null;
        }
        setNotice('');
        const classified = classifyAppError(
          { message: msg, code: code || '' },
          { category: ERROR_CATEGORIES.VOICE, fallback: 'Live voice connection encountered an error. Please retry.' },
        );
        logAppError({
          error: { message: msg, code: code || classified.code },
          category: classified.category,
          feature: 'live-voice-session',
          level: 'warn',
        });
        setErrorCode(code || classified.code || '');
        setError(classified.message);
      },
      onClosed: (reason, code) => {
        if (!mounted) return;
        flushUserBuffer();
        flushAiBuffer();
        setIsSessionActive(false);
        setTransport('');
        if (code && code !== 1000) {
          const mapped = mapLiveErrorCodeToState(code === 1001 ? 'LIVE_SESSION_EXPIRED' : 'LIVE_CONNECTION_ERROR');
          setSessionState(mapped);
          if (reason) {
            setError((prev) => prev || reason);
          }
        } else {
          setSessionState(LIVE_VOICE_STATES.IDLE);
        }
      },
    });

    return () => {
      mounted = false;
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
      }
      controllerRef.current?.destroy();
    };
  }, [checkHealth, flushAiBuffer, flushUserBuffer, showTransientNotice]);

  // Safely stop an active live voice session if internet drops; never auto-restart mic
  useEffect(() => {
    const handleOffline = () => {
      if (!controllerRef.current?.isActive()) return;
      flushUserBuffer();
      flushAiBuffer();
      controllerRef.current?.end();
      if (noticeTimerRef.current) {
        window.clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      setNotice('');
      setIsSessionActive(false);
      setTransport('');
      setMicLevel(0);
      setAiLevel(0);
      setSessionState(LIVE_VOICE_STATES.CONNECTION_LOST);
      setErrorCode('OFFLINE');
      setError(
        'Your live voice session was interrupted because the internet connection was lost. Please reconnect manually when you are back online.',
      );
    };

    window.addEventListener('offline', handleOffline);
    return () => window.removeEventListener('offline', handleOffline);
  }, [flushAiBuffer, flushUserBuffer]);

  // Cleanly tear down if user signs out or changes account
  useEffect(() => {
    const prev = prevUserIdRef.current;
    prevUserIdRef.current = userId;
    if (prev && prev !== userId) {
      controllerRef.current?.end();
      setIsSessionActive(false);
      setSessionState(LIVE_VOICE_STATES.IDLE);
      setTransport('');
      setElapsedSeconds(0);
      setMicLevel(0);
      setAiLevel(0);
      setError('');
      setErrorCode('');
      setNotice('');
      userBufferRef.current = '';
      aiBufferRef.current = '';
      setLiveUserDraft('');
      setLiveAiDraft('');
      setTranscript([]);
      profileLangInitRef.current = false;
    }
  }, [userId]);

  // Load recent student mistakes when user ID changes (without touching active call)
  useEffect(() => {
    let mounted = true;
    if (!userId || !user) {
      setRecentMistakes([]);
      return undefined;
    }
    loadStudentMistakes(user, 6)
      .then((items) => {
        if (mounted) {
          setRecentMistakes(
            items.map((m) => `${m.category}: "${m.original}" -> "${m.corrected}"`),
          );
        }
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  // Active conversation timer keeps counting across navigation
  useEffect(() => {
    if (!isSessionActive) return undefined;
    const id = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [isSessionActive]);

  // Push topic or language updates live mid-session without restarting the call
  useEffect(() => {
    if (!isSessionActive || !controllerRef.current?.isActive()) return;
    controllerRef.current.updateContext({
      topic,
      language,
      explainInMyLanguage,
    });
  }, [topic, language, explainInMyLanguage, isSessionActive]);

  const buildSessionConfig = useCallback(() => ({
    displayName: profile?.displayName || user?.displayName || '',
    educationStage: profile?.educationStage || 'Learner',
    ageGroup: profile?.ageGroup || '',
    programme: profile?.programme || 'General English',
    level: skillProfile?.speakingLevel || 'Intermediate',
    topic,
    language,
    explainInMyLanguage,
    voiceName,
    recentMistakes,
  }), [
    explainInMyLanguage,
    language,
    profile?.ageGroup,
    profile?.displayName,
    profile?.educationStage,
    profile?.programme,
    recentMistakes,
    skillProfile?.speakingLevel,
    topic,
    user?.displayName,
    voiceName,
  ]);

  const persistTranscriptSummary = useCallback(async () => {
    if (!user?.emailVerified || isGuestUser(user)) return;
    const items = transcriptRef.current;
    const userTurns = items.filter((t) => t.role === 'user');
    if (userTurns.length === 0) return;
    const firstTopic = userTurns[0].text.slice(0, 70);
    const lastAi = [...items].reverse().find((t) => t.role === 'assistant');
    try {
      await addDoc(collection(db, 'aiConversations'), {
        ownerId: user.uid,
        mode: 'live-voice',
        title: `[Live Call] ${firstTopic}`,
        language: explainInMyLanguage ? language : 'English',
        summary: String(lastAi?.text || `Live voice session (${userTurns.length} turns)`).slice(0, 400),
        createdAt: serverTimestamp(),
      });
    } catch {
      // Non-blocking history save
    }
  }, [explainInMyLanguage, language, user]);

  const startConversation = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorCode('OFFLINE');
      setError('Unable to connect. Please check your internet connection.');
      return;
    }
    setError('');
    setErrorCode('');
    setNotice('');
    setElapsedSeconds(0);
    setMicMuted(false);
    controllerRef.current?.setMicMuted(false);
    controllerRef.current?.setVolume(volume);
    controllerRef.current?.setSpeakerMuted(speakerMuted);

    try {
      await controllerRef.current?.start(buildSessionConfig());
    } catch (err) {
      const classified = classifyAppError(err, {
        category: ERROR_CATEGORIES.VOICE,
        fallback: 'Could not start live voice conversation. Please try again.',
      });
      logAppError({ error: err, category: classified.category, feature: 'live-voice-start', level: 'warn' });
      setErrorCode(err?.code || classified.code || '');
      setError(classified.message);
    }
  }, [buildSessionConfig, speakerMuted, volume]);

  const retryConnection = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setErrorCode('OFFLINE');
      setError('Unable to connect. Please check your internet connection.');
      return;
    }
    setError('');
    setErrorCode('');
    showTransientNotice('Refreshing credentials and reconnecting...', 0);
    controllerRef.current?.setVolume(volume);
    controllerRef.current?.setSpeakerMuted(speakerMuted);
    controllerRef.current?.setMicMuted(micMuted);

    try {
      await controllerRef.current?.reconnect(buildSessionConfig());
    } catch (err) {
      setNotice('');
      const classified = classifyAppError(err, {
        category: ERROR_CATEGORIES.VOICE,
        fallback: 'Could not reconnect live voice session. Please try again.',
      });
      logAppError({ error: err, category: classified.category, feature: 'live-voice-reconnect', level: 'warn' });
      setErrorCode(err?.code || classified.code || '');
      setError(classified.message);
    }
  }, [buildSessionConfig, micMuted, showTransientNotice, speakerMuted, volume]);

  const endConversation = useCallback(async () => {
    flushUserBuffer();
    flushAiBuffer();
    controllerRef.current?.end();
    setIsSessionActive(false);
    setTransport('');
    setMicLevel(0);
    setAiLevel(0);
    await persistTranscriptSummary();
  }, [flushAiBuffer, flushUserBuffer, persistTranscriptSummary]);

  const clearConversation = useCallback(() => {
    userBufferRef.current = '';
    aiBufferRef.current = '';
    setLiveUserDraft('');
    setLiveAiDraft('');
    setTranscript([]);
    setNotice('');
    setError('');
    setErrorCode('');
  }, []);

  const toggleMicMute = useCallback(() => {
    setMicMuted((prev) => {
      const next = !prev;
      controllerRef.current?.setMicMuted(next);
      return next;
    });
  }, []);

  const toggleSpeakerMute = useCallback(() => {
    setSpeakerMuted((prev) => {
      const next = !prev;
      controllerRef.current?.setSpeakerMuted(next);
      return next;
    });
  }, []);

  const changeVolume = useCallback((val) => {
    const num = Number(val);
    setVolume(num);
    controllerRef.current?.setVolume(num);
    if (num > 0) {
      setSpeakerMuted((prev) => {
        if (prev) controllerRef.current?.setSpeakerMuted(false);
        return false;
      });
    }
  }, []);

  const sendTypedMessage = useCallback(async (rawText) => {
    const clean = String(rawText || '').trim();
    if (!clean) return false;
    if (!isSessionActive || !controllerRef.current?.isActive()) {
      setError('Start the live conversation first to send messages inside this session.');
      return false;
    }
    setTranscript((prev) => [
      ...prev,
      { id: `ut-${Date.now()}`, role: 'user', text: clean },
    ]);
    return controllerRef.current.sendTextMessage(clean);
  }, [isSessionActive]);

  const testLiveConnection = useCallback(async () => {
    if (!user) return;
    setCheckingConnection(true);
    setError('');
    setErrorCode('');
    setNotice('');
    try {
      const idToken = await getActiveAuthToken(true);
      if (!idToken) throw new Error('Your session has expired. Please sign in again.');
      const resp = await fetchWithTimeout(
        buildApiUrl('/api/live-voice/check'),
        { headers: { Authorization: `Bearer ${idToken}` } },
        15_000,
      );
      const data = await resp.json().catch(() => ({}));
      if (resp.ok && data?.ok) {
        setHealthStatus('online');
        if (data.model) setActiveModel(data.model);
        showTransientNotice(
          `Live Voice API verified (${data.model || 'gemini-4-live'} via ${data.keySource || 'server'} key). Click Start Conversation to talk!`,
          6000,
        );
      } else {
        const classified = classifyAppError(
          { message: data?.error, code: data?.code, status: resp.status },
          { category: ERROR_CATEGORIES.VOICE, status: resp.status, fallback: 'Live Voice API check failed.' },
        );
        logAppError({ error: { message: data?.error || classified.message, code: data?.code }, category: classified.category, feature: 'live-voice-check', status: resp.status, level: 'warn' });
        setErrorCode(data?.code || classified.code || '');
        setError(classified.message);
      }
    } catch (err) {
      const classified = classifyAppError(err, {
        category: ERROR_CATEGORIES.VOICE,
        fallback: 'Could not reach the Live Voice diagnostic service. Please try again.',
      });
      logAppError({ error: err, category: classified.category, feature: 'live-voice-check', level: 'warn' });
      setErrorCode(classified.code || '');
      setError(classified.message);
    } finally {
      setCheckingConnection(false);
    }
  }, [showTransientNotice, user]);

  const value = useMemo(() => ({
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
    errorCode,
    notice,
    checkingConnection,
    transcript,
    liveUserDraft,
    liveAiDraft,
    recentMistakes,
    startConversation,
    retryConnection,
    endConversation,
    clearConversation,
    sendTypedMessage,
    toggleMicMute,
    toggleSpeakerMute,
    changeVolume,
    testLiveConnection,
    checkHealth,
  }), [
    activeModel,
    aiLevel,
    changeVolume,
    checkHealth,
    checkingConnection,
    clearConversation,
    elapsedSeconds,
    endConversation,
    error,
    errorCode,
    explainInMyLanguage,
    healthStatus,
    isSessionActive,
    language,
    liveAiDraft,
    liveUserDraft,
    micLevel,
    micMuted,
    micPermission,
    notice,
    recentMistakes,
    retryConnection,
    sendTypedMessage,
    sessionState,
    speakerMuted,
    startConversation,
    testLiveConnection,
    toggleMicMute,
    toggleSpeakerMute,
    topic,
    transcript,
    transport,
    voiceName,
    volume,
  ]);

  return (
    <LiveVoiceContext.Provider value={value}>
      {children}
    </LiveVoiceContext.Provider>
  );
}

export function useLiveVoice() {
  const ctx = useContext(LiveVoiceContext);
  if (!ctx) {
    throw new Error('useLiveVoice must be used inside a LiveVoiceProvider.');
  }
  return ctx;
}
