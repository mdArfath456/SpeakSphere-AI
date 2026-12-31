import { WebSocketServer } from 'ws';
import {
  buildLiveTutorSystemInstruction,
  classifyLiveError,
  connectGeminiLiveSession,
  getGeminiLiveConfig,
  getVoiceResumeState,
  sanitizeLiveVoice,
  saveVoiceResumeState,
} from './liveVoiceService.js';
import { sanitizeErrorMessage } from '../agent/geminiGatewayService.js';
import { isOriginAllowed } from '../../src/lib/apiConfig.js';

const AUTH_TIMEOUT_MS = 10_000;
const MAX_AUDIO_BASE64_BYTES = 65_536;
const MAX_TEXT_CHARS = 800;
const MAX_IDLE_SESSION_MS = 15 * 60 * 1000;
const RATE_WINDOW_MS = 60_000;
const MAX_SESSIONS_PER_MIN = 8;
const MAX_GUEST_SESSIONS_PER_MIN = 3;

// Track active session per authenticated user to guarantee clean single-mic isolation
const activeUserSessions = new Map();
const sessionRateBuckets = new Map();

function safeSendJson(ws, payload) {
  if (ws && ws.readyState === ws.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      // Ignore send races on closing sockets
    }
  }
}

function checkSessionRateLimit(uid, isGuest = false) {
  const maxAllowed = isGuest ? MAX_GUEST_SESSIONS_PER_MIN : MAX_SESSIONS_PER_MIN;
  const now = Date.now();
  const bucket = (sessionRateBuckets.get(uid) || []).filter((ts) => now - ts < RATE_WINDOW_MS);
  if (bucket.length >= maxAllowed) {
    sessionRateBuckets.set(uid, bucket);
    return false;
  }
  bucket.push(now);
  sessionRateBuckets.set(uid, bucket);
  return true;
}

/**
 * Attaches an authenticated WebSocket bridge at /api/live-voice that proxies
 * bidirectional PCM16 audio directly between the browser and Google Gemini Live API.
 * Never exposes GEMINI_API_KEY to the browser.
 */
export function attachLiveVoiceWebSocketServer(httpServer, { verifyIdTokenValue, allowedOrigins = [] }) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 128 * 1024 });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/api/live-voice') {
        // Leave all other upgrade paths (e.g. Vite HMR) completely untouched
        return;
      }
      const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
      if (originHeader) {
        let sameOrigin = false;
        try {
          sameOrigin = new URL(originHeader).host.toLowerCase() === String(req.headers.host || '').toLowerCase();
        } catch {
          sameOrigin = false;
        }
        if (!sameOrigin && !isOriginAllowed(originHeader, allowedOrigins)) {
          socket.write('HTTP/1.1 403 Forbidden\r\nContent-Type: text/plain\r\nConnection: close\r\n\r\nOrigin not allowed');
          socket.destroy();
          return;
        }
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs) => {
    let authenticatedUid = '';
    let liveSession = null;
    let sessionPromise = null;
    let sessionReady = false;
    let isClosing = false;
    let currentConfig = {};
    let idleTimer = null;
    let resumeKey = '';
    let rollingUserDraft = '';
    let rollingAiDraft = '';
    const rollingHistory = [];

    let upstreamErrorSent = false;

    const pushRollingLine = (role, text) => {
      const clean = String(text || '').trim().slice(0, 220);
      if (!clean) return;
      rollingHistory.push(`${role}: ${clean}`);
      while (rollingHistory.length > 8) rollingHistory.shift();
      if (authenticatedUid) {
        resumeKey = saveVoiceResumeState({
          uid: authenticatedUid,
          existingKey: resumeKey,
          summary: rollingHistory.join('\n'),
        });
      }
    };

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        safeSendJson(clientWs, {
          type: 'error',
          code: 'LIVE_IDLE_TIMEOUT',
          message: 'Voice session closed after inactivity to save quota. Click Start Conversation to resume anytime.',
          retryable: true,
        });
        cleanup(1000, 'Idle timeout');
      }, MAX_IDLE_SESSION_MS);
    };

    const cleanup = (closeCode = 1000, reason = 'Session closed') => {
      if (isClosing) return;
      isClosing = true;
      sessionReady = false;
      if (authTimer) clearTimeout(authTimer);
      if (idleTimer) clearTimeout(idleTimer);

      if (authenticatedUid && activeUserSessions.get(authenticatedUid) === cleanup) {
        activeUserSessions.delete(authenticatedUid);
      }

      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors
        }
        liveSession = null;
      }

      if (clientWs.readyState === clientWs.OPEN || clientWs.readyState === clientWs.CONNECTING) {
        try {
          clientWs.close(closeCode, String(reason).slice(0, 120));
        } catch {
          // Ignore close errors
        }
      }
    };

    const authTimer = setTimeout(() => {
      if (!authenticatedUid) {
        safeSendJson(clientWs, {
          type: 'error',
          code: 'AUTH_TIMEOUT',
          message: 'Authentication timed out. Please sign in and try again.',
          retryable: false,
        });
        cleanup(4001, 'Auth timeout');
      }
    }, AUTH_TIMEOUT_MS);

    async function handleAuth(msg) {
      if (authenticatedUid || sessionPromise) return;
      const idToken = typeof msg.idToken === 'string' ? msg.idToken.trim() : '';
      if (!idToken || idToken.length > 4096) {
        safeSendJson(clientWs, {
          type: 'error',
          code: 'AUTH_REQUIRED',
          message: 'Please sign in before starting a live voice conversation.',
          retryable: false,
        });
        cleanup(4001, 'Authentication required');
        return;
      }

      const verified = await verifyIdTokenValue(idToken);
      if (!verified.ok) {
        safeSendJson(clientWs, {
          type: 'error',
          code: 'FIREBASE_AUTH_EXPIRED',
          message: verified.error || 'Your sign-in token expired. Refreshing session...',
          retryable: true,
        });
        cleanup(4001, 'Invalid session');
        return;
      }

      if (!checkSessionRateLimit(verified.user.uid, Boolean(verified.user.isGuest))) {
        safeSendJson(clientWs, {
          type: 'error',
          code: 'LIVE_RATE_LIMITED',
          message: 'Too many voice sessions started in a short time. Please wait a minute and try again.',
          retryable: false,
        });
        cleanup(4029, 'Rate limited');
        return;
      }

      clearTimeout(authTimer);
      authenticatedUid = verified.user.uid;

      // Ensure at most ONE active live voice session per user
      const prevCleanup = activeUserSessions.get(authenticatedUid);
      if (prevCleanup && prevCleanup !== cleanup) {
        prevCleanup(1000, 'Replaced by new voice session');
      }
      activeUserSessions.set(authenticatedUid, cleanup);

      const liveCfg = getGeminiLiveConfig();
      if (!liveCfg.isConfigured) {
        safeSendJson(clientWs, {
          type: 'error',
          code: 'LIVE_KEY_MISSING',
          message: 'Gemini Live API is not configured on the server yet.',
          retryable: false,
        });
        cleanup(1011, 'Live API not configured');
        return;
      }

      currentConfig = msg.config && typeof msg.config === 'object' ? { ...msg.config } : {};
      const voiceName = sanitizeLiveVoice(currentConfig.voiceName);
      currentConfig.voiceName = voiceName;

      // Resume prior Gemini Live session handle / context safely if provided
      const incomingResumeKey = typeof msg.resumeKey === 'string' ? msg.resumeKey.trim().slice(0, 80) : '';
      const priorResume = incomingResumeKey ? getVoiceResumeState(authenticatedUid, incomingResumeKey) : null;
      if (priorResume) {
        resumeKey = incomingResumeKey;
        if (priorResume.summary && !currentConfig.recentConversationSummary) {
          currentConfig.recentConversationSummary = priorResume.summary;
        }
      }

      resetIdleTimer();

      try {
        sessionPromise = connectGeminiLiveSession({
          config: currentConfig,
          resumptionHandle: priorResume?.handle || '',
          callbacks: {
            onopen: () => {
              // Wait until promise resolves below so session reference is always valid
            },
            onmessage: (message) => {
              if (isClosing) return;

              // Save opaque Gemini session resumption handle server-side
              const update = message?.sessionResumptionUpdate;
              if (update?.resumable && update?.newHandle) {
                resumeKey = saveVoiceResumeState({
                  uid: authenticatedUid,
                  existingKey: resumeKey,
                  handle: update.newHandle,
                  summary: rollingHistory.join('\n'),
                });
                safeSendJson(clientWs, { type: 'session_resume_ready', resumeKey });
              }

              // Proactively signal client before Gemini closes an aging session
              if (message?.goAway) {
                safeSendJson(clientWs, {
                  type: 'session_expiring',
                  code: 'LIVE_SESSION_EXPIRED',
                  timeLeft: message.goAway.timeLeft || '',
                  resumeKey,
                });
              }

              const serverContent = message?.serverContent;
              if (!serverContent) return;

              // Stream native 24kHz PCM audio chunks directly to the browser
              const parts = serverContent.modelTurn?.parts ?? [];
              for (const part of parts) {
                if (part?.inlineData?.data) {
                  safeSendJson(clientWs, {
                    type: 'audio',
                    data: part.inlineData.data,
                  });
                }
              }

              // Stream optional real-time transcripts (visual companion only)
              if (serverContent.inputTranscription?.text) {
                if (rollingAiDraft.trim()) {
                  pushRollingLine('Maya', rollingAiDraft);
                  rollingAiDraft = '';
                }
                rollingUserDraft += serverContent.inputTranscription.text;
                safeSendJson(clientWs, {
                  type: 'input_transcript',
                  text: serverContent.inputTranscription.text,
                });
              }
              if (serverContent.outputTranscription?.text) {
                if (rollingUserDraft.trim()) {
                  pushRollingLine('Learner', rollingUserDraft);
                  rollingUserDraft = '';
                }
                rollingAiDraft += serverContent.outputTranscription.text;
                safeSendJson(clientWs, {
                  type: 'output_transcript',
                  text: serverContent.outputTranscription.text,
                });
              }

              // Barge-in / interruption signal from Gemini VAD
              if (serverContent.interrupted) {
                if (rollingAiDraft.trim()) {
                  pushRollingLine('Maya', rollingAiDraft);
                  rollingAiDraft = '';
                }
                safeSendJson(clientWs, { type: 'interrupted' });
              }

              if (serverContent.turnComplete) {
                if (rollingUserDraft.trim()) {
                  pushRollingLine('Learner', rollingUserDraft);
                  rollingUserDraft = '';
                }
                if (rollingAiDraft.trim()) {
                  pushRollingLine('Maya', rollingAiDraft);
                  rollingAiDraft = '';
                }
                safeSendJson(clientWs, { type: 'turn_complete' });
              }
            },
            onerror: (err) => {
              if (isClosing) return;
              const info = classifyLiveError(err, { keySource: liveCfg.keySource });
              upstreamErrorSent = true;
              console.error('Gemini Live session error:', info.code, info.keySource, sanitizeErrorMessage(err?.message || ''));
              safeSendJson(clientWs, {
                type: 'error',
                code: info.code,
                message: info.message,
                retryable: info.retryable,
                keySource: info.keySource,
              });
            },
            onclose: (event) => {
              if (isClosing) return;
              const closeCode = Number(event?.code) || 1000;
              const cleanReason = sanitizeErrorMessage(event?.reason || '');
              const abnormal = closeCode !== 1000 || !sessionReady;

              console.info(
                'Gemini Live upstream closed:',
                `code=${closeCode}`,
                `ready=${sessionReady}`,
                `keySource=${liveCfg.keySource}`,
                cleanReason ? `reason=${cleanReason}` : '',
              );

              if (abnormal && !upstreamErrorSent) {
                const info = classifyLiveError(
                  { message: cleanReason || `Upstream Live session closed with code ${closeCode}` },
                  { closeCode, keySource: liveCfg.keySource },
                );
                upstreamErrorSent = true;
                safeSendJson(clientWs, {
                  type: 'error',
                  code: info.code,
                  message: info.message,
                  retryable: info.retryable,
                  keySource: info.keySource,
                });
              }

              safeSendJson(clientWs, {
                type: 'closed',
                code: closeCode,
                fatal: abnormal,
                reason: cleanReason || 'Live voice session ended.',
              });
              cleanup(closeCode === 1000 ? 1000 : 1011, 'Upstream closed');
            },
          },
        });

        const connected = await sessionPromise;
        if (isClosing) {
          try { connected.session.close(); } catch { /* ignore */ }
          return;
        }
        liveSession = connected.session;
        sessionReady = true;

        console.info(
          'Gemini Live session ready:',
          `model=${connected.model}`,
          `voice=${connected.voiceName}`,
          `keySource=${connected.keySource}`,
        );

        safeSendJson(clientWs, {
          type: 'ready',
          transport: 'websocket',
          model: connected.model,
          voiceName: connected.voiceName,
          resumed: Boolean(connected.resumed),
          resumeKey,
          sampleRateIn: liveCfg.sampleRateIn,
          sampleRateOut: liveCfg.sampleRateOut,
        });

        // Warm welcoming greeting spoken natively as soon as the session connects (skip on resume)
        if (msg.autoGreet !== false && !connected.resumed && !priorResume) {
          try {
            const learnerName = typeof currentConfig.displayName === 'string' && currentConfig.displayName.trim()
              ? currentConfig.displayName.trim().slice(0, 40)
              : '';
            const greetPrompt = learnerName
              ? `Greet ${learnerName} warmly in one short natural spoken sentence and invite them to start talking about ${currentConfig.topic || 'everyday English'}.`
              : `Greet the learner warmly in one short natural spoken sentence and invite them to start talking about ${currentConfig.topic || 'everyday English'}.`;
            liveSession.sendRealtimeInput({ text: greetPrompt });
          } catch (greetErr) {
            const info = classifyLiveError(greetErr, { keySource: liveCfg.keySource });
            console.error('Gemini Live greeting send failed:', info.code, sanitizeErrorMessage(greetErr?.message || ''));
          }
        }
      } catch (err) {
        const info = classifyLiveError(err, { keySource: liveCfg.keySource });
        upstreamErrorSent = true;
        console.error('Gemini Live connect failed:', info.code, info.keySource, sanitizeErrorMessage(err?.message || ''));
        safeSendJson(clientWs, {
          type: 'error',
          code: info.code,
          message: info.message,
          retryable: info.retryable,
          keySource: info.keySource,
        });
        cleanup(1011, info.code);
      }
    }

    clientWs.on('message', async (rawData) => {
      if (isClosing) return;
      let msg = null;
      try {
        msg = JSON.parse(rawData.toString());
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'ping') {
        safeSendJson(clientWs, { type: 'pong' });
        return;
      }

      if (msg.type === 'close') {
        cleanup(1000, 'Client ended session');
        return;
      }

      if (msg.type === 'auth') {
        await handleAuth(msg);
        return;
      }

      if (!authenticatedUid || !sessionPromise) {
        safeSendJson(clientWs, {
          type: 'error',
          code: 'AUTH_REQUIRED',
          message: 'Please authenticate before streaming audio.',
          retryable: false,
        });
        return;
      }

      if (msg.type === 'audio' && typeof msg.data === 'string') {
        if (!msg.data || msg.data.length > MAX_AUDIO_BASE64_BYTES) return;
        resetIdleTimer();
        if (sessionReady && liveSession) {
          try {
            liveSession.sendRealtimeInput({
              audio: {
                data: msg.data,
                mimeType: 'audio/pcm;rate=16000',
              },
            });
          } catch (err) {
            const info = classifyLiveError(err);
            safeSendJson(clientWs, { type: 'error', ...info });
          }
        }
        return;
      }

      if (msg.type === 'text' && typeof msg.text === 'string') {
        const cleanText = msg.text.trim().slice(0, MAX_TEXT_CHARS);
        if (!cleanText) return;
        resetIdleTimer();
        sessionPromise
          .then(({ session }) => {
            if (!isClosing) {
              session.sendRealtimeInput({ text: cleanText });
            }
          })
          .catch(() => {});
        return;
      }

      if (msg.type === 'context_update' && msg.config && typeof msg.config === 'object') {
        currentConfig = {
          ...currentConfig,
          topic: typeof msg.config.topic === 'string' ? msg.config.topic.slice(0, 80) : currentConfig.topic,
          language: typeof msg.config.language === 'string' ? msg.config.language.slice(0, 32) : currentConfig.language,
          explainInMyLanguage: typeof msg.config.explainInMyLanguage === 'boolean'
            ? msg.config.explainInMyLanguage
            : currentConfig.explainInMyLanguage,
        };
        const updatedInstruction = buildLiveTutorSystemInstruction(currentConfig);
        sessionPromise
          .then(({ session }) => {
            if (!isClosing && typeof session.sendContextUpdate === 'function') {
              session.sendContextUpdate({ systemInstruction: updatedInstruction });
              safeSendJson(clientWs, {
                type: 'context_updated',
                topic: currentConfig.topic,
                language: currentConfig.language,
              });
            }
          })
          .catch(() => {});
      }
    });

    clientWs.on('close', () => cleanup(1000, 'Client disconnected'));
    clientWs.on('error', () => cleanup(1011, 'Socket error'));
  });

  return wss;
}
