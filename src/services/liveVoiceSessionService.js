import { getActiveAuthToken } from '../lib/apiClient.js';
import { buildApiUrl, buildWebSocketUrl } from '../lib/apiConfig.js';
import {
  computeReconnectDelayMs,
  createLiveAudioPlayer,
  createLiveMicStream,
  isNonRetryableLiveCode,
  mapLiveErrorCodeToState,
  mapLiveErrorMessage,
} from '../lib/liveAudioPipeline.js';

export const LIVE_VOICE_STATES = {
  IDLE: 'idle',
  CONNECTING: 'connecting',
  CONNECTED: 'connected',
  LISTENING: 'listening',
  PROCESSING: 'processing',
  SPEAKING: 'speaking',
  INTERRUPTED: 'interrupted',
  RECONNECTING: 'reconnecting',
  SESSION_EXPIRED: 'session_expired',
  AUTH_FAILED: 'auth_failed',
  QUOTA_EXCEEDED: 'quota_exceeded',
  CONNECTION_LOST: 'connection_lost',
  ERROR: 'error',
};

export const LIVE_VOICE_OPTIONS = [
  { id: 'Zephyr', label: 'Zephyr (Bright & Natural)' },
  { id: 'Kore', label: 'Kore (Warm Tutor)' },
  { id: 'Puck', label: 'Puck (Friendly & Energetic)' },
  { id: 'Charon', label: 'Charon (Calm & Clear)' },
  { id: 'Fenrir', label: 'Fenrir (Steady & Confident)' },
];

const MAX_RECONNECT_ATTEMPTS = 4;
const WS_CONNECT_TIMEOUT_MS = 4500;
const HTTP_FLUSH_INTERVAL_MS = 100;
const TOKEN_REFRESH_INTERVAL_MS = 40 * 60 * 1000; // Refresh Firebase ID token before 1h expiry
const MAX_PCM_OUTBOX = 16;

// Remember across attempts in this tab when a reverse proxy / preview iframe blocks WS upgrades
let preferHttpStream = false;

function buildLiveWsUrl() {
  return buildWebSocketUrl('/api/live-voice');
}

/**
 * Manages a real-time bidirectional Gemini Live API voice conversation session
 * with continuous 16kHz PCM mic streaming, gapless 24kHz audio playback,
 * automatic barge-in interruption, server-side session resumption,
 * proactive Firebase ID token refresh, exponential backoff reconnection,
 * and automatic HTTP streaming fallback when a proxy blocks WebSocket upgrades.
 */
export function createLiveVoiceSessionController({
  onStateChange,
  onMicLevel,
  onAiLevel,
  onInputTranscript,
  onOutputTranscript,
  onTurnComplete,
  onInterrupted,
  onReady,
  onError,
  onClosed,
  onMicPermissionChange,
} = {}) {
  let ws = null;
  let httpSessionId = '';
  let httpToken = '';
  let httpAbort = null;
  let httpFlushTimer = null;
  let httpFlushInFlight = false;
  let pcmOutbox = [];
  let activeTransport = ''; // 'websocket' | 'http-stream' | ''

  let micStream = null;
  let player = null;
  let pingTimer = null;
  let tokenRefreshTimer = null;
  let reconnectTimer = null;
  let proactiveRenewInFlight = false;
  let active = false;
  let manualClose = false;
  let reconnectAttempts = 0;
  let resumeKey = '';
  let lastSessionConfig = null;
  let aiIsSpeaking = false;
  let micMuted = false;
  let currentState = LIVE_VOICE_STATES.IDLE;
  let authRefreshRetried = false;

  function setState(next) {
    if (currentState === next) return;
    currentState = next;
    onStateChange?.(next);
  }

  function clearReconnectTimer() {
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function clearPing() {
    if (pingTimer) {
      window.clearInterval(pingTimer);
      pingTimer = null;
    }
  }

  function clearTokenRefreshTimer() {
    if (tokenRefreshTimer) {
      window.clearInterval(tokenRefreshTimer);
      tokenRefreshTimer = null;
    }
  }

  function clearHttpFlush() {
    if (httpFlushTimer) {
      window.clearInterval(httpFlushTimer);
      httpFlushTimer = null;
    }
    pcmOutbox = [];
    httpFlushInFlight = false;
  }

  async function getFreshFirebaseToken(forceRefresh = false) {
    try {
      const token = await getActiveAuthToken(forceRefresh);
      if (!token) {
        const err = new Error('Please sign in or continue as guest to start a live voice conversation.');
        err.code = 'AUTH_REQUIRED';
        err.retryable = false;
        throw err;
      }
      httpToken = token;
      return token;
    } catch (e) {
      if (e?.code === 'AUTH_REQUIRED') throw e;
      const err = new Error('Your session expired. Please retry or sign in again to continue.');
      err.code = 'FIREBASE_AUTH_EXPIRED';
      err.retryable = false;
      throw err;
    }
  }

  function startTokenRefreshLoop() {
    clearTokenRefreshTimer();
    tokenRefreshTimer = window.setInterval(() => {
      if (!active || manualClose) return;
      getFreshFirebaseToken(true).catch(() => {
        // Handled lazily on next request/reconnect
      });
    }, TOKEN_REFRESH_INTERVAL_MS);
  }

  function teardownTransport({ preserveResumeKey = true } = {}) {
    clearPing();
    clearHttpFlush();
    clearTokenRefreshTimer();

    if (ws) {
      try {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'close' }));
        }
        ws.close(1000, 'Session ended');
      } catch {
        // Ignore close errors
      }
      ws = null;
    }

    if (httpSessionId) {
      const closingId = httpSessionId;
      const closingToken = httpToken;
      httpSessionId = '';
      fetch(buildApiUrl(`/api/live-voice/session/${encodeURIComponent(closingId)}/close`), {
        method: 'POST',
        headers: closingToken ? { Authorization: `Bearer ${closingToken}` } : {},
        keepalive: true,
      }).catch(() => {});
    }

    if (httpAbort) {
      try { httpAbort.abort(); } catch { /* ignore */ }
      httpAbort = null;
    }

    httpToken = '';
    activeTransport = '';
    if (!preserveResumeKey) {
      resumeKey = '';
    }
  }

  function stopAllResources({ preserveResumeKey = false } = {}) {
    active = false;
    proactiveRenewInFlight = false;
    clearReconnectTimer();
    teardownTransport({ preserveResumeKey });
    if (micStream) {
      micStream.stop();
      micStream = null;
    }
    if (player) {
      player.destroy();
      player = null;
    }
    aiIsSpeaking = false;
  }

  function failWithoutRetry(message, code) {
    const targetState = mapLiveErrorCodeToState(code);
    manualClose = true;
    onError?.(message, code || 'LIVE_ERROR');
    stopAllResources({ preserveResumeKey: code === 'LIVE_SESSION_EXPIRED' || code === 'LIVE_IDLE_TIMEOUT' });
    setState(targetState);
  }

  function scheduleReconnect({ reason = '', code = 'LIVE_CONNECTION_ERROR', forceTokenRefresh = false, immediate = false } = {}) {
    if (manualClose || !active || !lastSessionConfig) return;
    if (isNonRetryableLiveCode(code)) {
      failWithoutRetry(reason || 'Live voice connection could not continue.', code);
      return;
    }
    if (reconnectTimer) return; // Prevent duplicate simultaneous reconnect attempts

    if (reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      const finalState = code === 'LIVE_SESSION_EXPIRED'
        ? LIVE_VOICE_STATES.SESSION_EXPIRED
        : LIVE_VOICE_STATES.CONNECTION_LOST;
      const msg = reason || (
        finalState === LIVE_VOICE_STATES.SESSION_EXPIRED
          ? 'Your live voice session expired. Click Retry Connection to resume right where you left off.'
          : 'Live voice connection was lost. Click Retry Connection to resume.'
      );
      onError?.(msg, code);
      stopAllResources({ preserveResumeKey: true });
      setState(finalState);
      return;
    }

    reconnectAttempts += 1;
    const delay = immediate
      ? 250
      : computeReconnectDelayMs(reconnectAttempts);
    setState(
      code === 'LIVE_SESSION_EXPIRED'
        ? LIVE_VOICE_STATES.RECONNECTING
        : LIVE_VOICE_STATES.RECONNECTING,
    );

    reconnectTimer = window.setTimeout(async () => {
      reconnectTimer = null;
      if (!active || manualClose) return;
      try {
        teardownTransport({ preserveResumeKey: true });
        await openTransport({
          config: lastSessionConfig,
          isReconnect: true,
          forceTokenRefresh: forceTokenRefresh || code === 'FIREBASE_AUTH_EXPIRED',
        });
      } catch (err) {
        const errCode = err?.code || code || 'LIVE_RECONNECT_FAILED';
        if (errCode === 'FIREBASE_AUTH_EXPIRED' && !authRefreshRetried) {
          authRefreshRetried = true;
          scheduleReconnect({ reason: err?.message, code: errCode, forceTokenRefresh: true });
          return;
        }
        if (isNonRetryableLiveCode(errCode)) {
          failWithoutRetry(err?.message || 'Reconnection failed.', errCode);
          return;
        }
        scheduleReconnect({
          reason: err?.message || 'Reconnection failed. Please click Retry Connection.',
          code: errCode,
          forceTokenRefresh: false,
        });
      }
    }, delay);
  }

  function handleIncomingEvent(msg, { onReadyCallback, onErrorCallback, onClosedCallback }) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'session_resume_ready' && msg.resumeKey) {
      resumeKey = msg.resumeKey;
      return;
    }

    if (msg.type === 'session_expiring') {
      if (msg.resumeKey) resumeKey = msg.resumeKey;
      if (!proactiveRenewInFlight && active && !manualClose) {
        proactiveRenewInFlight = true;
        scheduleReconnect({
          reason: 'Refreshing your live voice session...',
          code: 'LIVE_SESSION_EXPIRED',
          forceTokenRefresh: true,
          immediate: true,
        });
      }
      return;
    }

    if (msg.type === 'ready') {
      reconnectAttempts = 0;
      authRefreshRetried = false;
      proactiveRenewInFlight = false;
      if (msg.resumeKey) resumeKey = msg.resumeKey;
      startTokenRefreshLoop();
      setState(LIVE_VOICE_STATES.CONNECTED);
      window.setTimeout(() => {
        if (active && !aiIsSpeaking && currentState === LIVE_VOICE_STATES.CONNECTED) {
          setState(LIVE_VOICE_STATES.LISTENING);
        }
      }, 450);
      onReadyCallback?.(msg);
      onReady?.(msg);
      return;
    }

    if (msg.type === 'audio' && msg.data) {
      player?.enqueueBase64Pcm(msg.data);
      return;
    }

    if (msg.type === 'input_transcript' && msg.text) {
      onInputTranscript?.(msg.text);
      if (!aiIsSpeaking) {
        setState(LIVE_VOICE_STATES.PROCESSING);
      }
      return;
    }

    if (msg.type === 'output_transcript' && msg.text) {
      onOutputTranscript?.(msg.text);
      return;
    }

    if (msg.type === 'interrupted') {
      player?.interruptAndClear();
      setState(LIVE_VOICE_STATES.INTERRUPTED);
      onInterrupted?.();
      window.setTimeout(() => {
        if (active && !aiIsSpeaking && currentState === LIVE_VOICE_STATES.INTERRUPTED) {
          setState(LIVE_VOICE_STATES.LISTENING);
        }
      }, 320);
      return;
    }

    if (msg.type === 'turn_complete') {
      onTurnComplete?.();
      if (active && !aiIsSpeaking) {
        setState(LIVE_VOICE_STATES.LISTENING);
      }
      return;
    }

    if (msg.type === 'error') {
      onErrorCallback?.(msg);
      return;
    }

    if (msg.type === 'closed' && !manualClose) {
      onClosedCallback?.(msg);
    }
  }

  async function flushHttpAudioOutbox() {
    if (httpFlushInFlight || !httpSessionId || !httpToken || pcmOutbox.length === 0) return;
    const chunks = pcmOutbox.splice(0, pcmOutbox.length);
    httpFlushInFlight = true;
    const sid = httpSessionId;
    const tok = httpToken;
    try {
      const resp = await fetch(buildApiUrl(`/api/live-voice/session/${encodeURIComponent(sid)}/audio`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tok}`,
        },
        body: JSON.stringify({ chunks }),
      });
      if (resp.status === 401 && active && !manualClose) {
        // Firebase ID token expired mid-session — force refresh and continue cleanly
        try {
          await getFreshFirebaseToken(true);
        } catch (tokErr) {
          failWithoutRetry(tokErr.message, 'FIREBASE_AUTH_EXPIRED');
        }
      } else if (resp.status === 404 && active && !manualClose && activeTransport === 'http-stream') {
        clearHttpFlush();
        scheduleReconnect({
          code: 'LIVE_SESSION_EXPIRED',
          reason: 'Live session refreshed after expiring.',
        });
      }
    } catch {
      // Transient chunk drop; keep continuous streaming alive
    } finally {
      httpFlushInFlight = false;
      if (pcmOutbox.length >= 2 && active && httpSessionId === sid) {
        flushHttpAudioOutbox();
      }
    }
  }

  function enqueueHttpAudioChunk(base64Pcm) {
    if (!httpSessionId) return;
    if (pcmOutbox.length >= MAX_PCM_OUTBOX) {
      pcmOutbox.shift();
    }
    pcmOutbox.push(base64Pcm);
    if (pcmOutbox.length >= 3 && !httpFlushInFlight) {
      flushHttpAudioOutbox();
    }
  }

  async function openHttpStream({ config, isReconnect = false, forceTokenRefresh = false }) {
    const idToken = await getFreshFirebaseToken(forceTokenRefresh);
    const abort = new AbortController();
    httpAbort = abort;

    const resp = await fetch(buildApiUrl('/api/live-voice/session'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({
        autoGreet: !isReconnect,
        resumeKey: isReconnect ? resumeKey : '',
        config,
      }),
      signal: abort.signal,
    });

    if (!resp.ok || !resp.body) {
      const errBody = await resp.json().catch(() => ({}));
      const err = new Error(errBody?.error || 'Could not start live voice stream.');
      err.code = errBody?.code || (resp.status === 401 ? 'FIREBASE_AUTH_EXPIRED' : 'LIVE_HTTP_FAILED');
      err.retryable = resp.status >= 500 || err.code === 'FIREBASE_AUTH_EXPIRED';
      throw err;
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let settled = false;
    let fatalReceived = false;
    let lastErrCode = '';
    let lastErrMessage = '';
    let serverCloseInfo = null;

    return new Promise((resolve, reject) => {
      const readyTimeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try { abort.abort(); } catch { /* ignore */ }
          const timeoutErr = new Error('Live voice stream timed out while connecting to Gemini Live API.');
          timeoutErr.code = 'LIVE_TIMEOUT';
          timeoutErr.retryable = true;
          reject(timeoutErr);
        }
      }, 15000);

      const processSseFrame = (frame) => {
        const lines = frame.split('\n');
        for (const line of lines) {
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          let msg = null;
          try {
            msg = JSON.parse(jsonStr);
          } catch {
            continue;
          }
          if (msg.type === 'connecting' && msg.sessionId) {
            httpSessionId = msg.sessionId;
            continue;
          }
          handleIncomingEvent(msg, {
            onReadyCallback: (readyMsg) => {
              window.clearTimeout(readyTimeout);
              httpSessionId = readyMsg.sessionId || httpSessionId;
              activeTransport = 'http-stream';
              clearHttpFlush();
              httpFlushTimer = window.setInterval(flushHttpAudioOutbox, HTTP_FLUSH_INTERVAL_MS);
              if (!settled) {
                settled = true;
                resolve(readyMsg);
              }
            },
            onErrorCallback: (errMsg) => {
              const message = errMsg.message || 'Live voice error occurred.';
              const code = errMsg.code || 'LIVE_ERROR';
              lastErrCode = code;
              lastErrMessage = message;
              const nonRetryable = isNonRetryableLiveCode(code) || errMsg.retryable === false;
              if (nonRetryable) fatalReceived = true;

              if (!settled) {
                window.clearTimeout(readyTimeout);
                settled = true;
                const err = new Error(message);
                err.code = code;
                err.retryable = !nonRetryable;
                reject(err);
              } else if (nonRetryable) {
                failWithoutRetry(message, code);
              } else {
                onError?.(message, code);
              }
            },
            onClosedCallback: (closeMsg) => {
              serverCloseInfo = {
                code: Number(closeMsg.code) || 1000,
                fatal: Boolean(closeMsg.fatal),
                reason: closeMsg.reason || 'Live voice session ended.',
              };
              if (!settled && serverCloseInfo.fatal) {
                window.clearTimeout(readyTimeout);
                settled = true;
                const err = new Error(lastErrMessage || serverCloseInfo.reason);
                err.code = lastErrCode || (serverCloseInfo.code === 1001 ? 'LIVE_SESSION_EXPIRED' : 'LIVE_CONNECTION_ERROR');
                err.retryable = !isNonRetryableLiveCode(err.code);
                reject(err);
                return;
              }
              if (fatalReceived) {
                onClosed?.(serverCloseInfo.reason, serverCloseInfo.code);
              }
            },
          });
        }
      };

      (async () => {
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split('\n\n');
            buffer = frames.pop() || '';
            for (const frame of frames) {
              processSseFrame(frame);
            }
          }
          if (buffer.trim()) {
            processSseFrame(buffer);
          }
        } catch (readErr) {
          if (readErr?.name !== 'AbortError' && !settled) {
            window.clearTimeout(readyTimeout);
            settled = true;
            const err = new Error(readErr?.message || 'Live voice stream disconnected unexpectedly.');
            err.code = 'LIVE_CONNECTION_ERROR';
            err.retryable = true;
            reject(err);
            return;
          }
        } finally {
          window.clearTimeout(readyTimeout);
          clearHttpFlush();
        }

        if (!settled) {
          settled = true;
          const err = new Error(lastErrMessage || serverCloseInfo?.reason || 'Live voice stream closed before starting.');
          err.code = lastErrCode || 'LIVE_CONNECTION_ERROR';
          err.retryable = !isNonRetryableLiveCode(err.code);
          reject(err);
          return;
        }
        if (manualClose || !active || fatalReceived || proactiveRenewInFlight) return;
        const reconnectCode = lastErrCode
          || (serverCloseInfo?.code === 1001 ? 'LIVE_SESSION_EXPIRED' : 'LIVE_CONNECTION_ERROR');
        scheduleReconnect({
          code: reconnectCode,
          reason: lastErrMessage || serverCloseInfo?.reason || '',
        });
      })();
    });
  }

  async function openSocket({ config, isReconnect = false, forceTokenRefresh = false }) {
    const idToken = await getFreshFirebaseToken(forceTokenRefresh);

    return new Promise((resolve, reject) => {
      let settled = false;
      let opened = false;
      let receivedReady = false;
      let fatalReceived = false;
      let lastErrCode = '';
      let lastErrMessage = '';
      let serverCloseInfo = null;
      const socket = new WebSocket(buildLiveWsUrl());
      ws = socket;

      let connectTimeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try { socket.close(); } catch { /* ignore */ }
          const err = new Error('WebSocket handshake timed out.');
          err.isWsTransportError = true;
          reject(err);
        }
      }, WS_CONNECT_TIMEOUT_MS);

      socket.onopen = () => {
        opened = true;
        window.clearTimeout(connectTimeout);
        connectTimeout = window.setTimeout(() => {
          if (!settled) {
            settled = true;
            try { socket.close(); } catch { /* ignore */ }
            const err = new Error('Gemini Live session setup timed out. Please try again.');
            err.code = 'LIVE_TIMEOUT';
            err.retryable = true;
            reject(err);
          }
        }, 12000);
        socket.send(JSON.stringify({
          type: 'auth',
          idToken,
          autoGreet: !isReconnect,
          resumeKey: isReconnect ? resumeKey : '',
          config,
        }));
      };

      socket.onmessage = (event) => {
        let msg = null;
        try {
          msg = JSON.parse(event.data);
        } catch {
          return;
        }
        handleIncomingEvent(msg, {
          onReadyCallback: (readyMsg) => {
            receivedReady = true;
            window.clearTimeout(connectTimeout);
            activeTransport = 'websocket';
            clearPing();
            pingTimer = window.setInterval(() => {
              if (ws && ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ type: 'ping' }));
              }
            }, 25000);
            if (!settled) {
              settled = true;
              resolve(readyMsg);
            }
          },
          onErrorCallback: (errMsg) => {
            const message = errMsg.message || 'Live voice error occurred.';
            const code = errMsg.code || 'LIVE_ERROR';
            lastErrCode = code;
            lastErrMessage = message;
            const nonRetryable = isNonRetryableLiveCode(code) || errMsg.retryable === false;
            if (nonRetryable) fatalReceived = true;

            if (!settled) {
              window.clearTimeout(connectTimeout);
              settled = true;
              const err = new Error(message);
              err.code = code;
              err.retryable = !nonRetryable;
              reject(err);
            } else if (nonRetryable) {
              failWithoutRetry(message, code);
            } else {
              onError?.(message, code);
            }
          },
          onClosedCallback: (closeMsg) => {
            serverCloseInfo = {
              code: Number(closeMsg.code) || 1000,
              fatal: Boolean(closeMsg.fatal),
              reason: closeMsg.reason || 'Live voice session closed.',
            };
            if (!settled && serverCloseInfo.fatal) {
              window.clearTimeout(connectTimeout);
              settled = true;
              const err = new Error(lastErrMessage || serverCloseInfo.reason);
              err.code = lastErrCode || (serverCloseInfo.code === 1001 ? 'LIVE_SESSION_EXPIRED' : 'LIVE_CONNECTION_ERROR');
              err.retryable = !isNonRetryableLiveCode(err.code);
              reject(err);
              return;
            }
            if (fatalReceived) {
              onClosed?.(serverCloseInfo.reason, serverCloseInfo.code);
            }
          },
        });
      };

      socket.onerror = () => {
        if (!settled) {
          window.clearTimeout(connectTimeout);
          settled = true;
          const err = new Error('Could not establish a WebSocket connection to the live voice server.');
          err.isWsTransportError = !receivedReady && !lastErrCode;
          reject(err);
        }
      };

      socket.onclose = (event) => {
        window.clearTimeout(connectTimeout);
        clearPing();
        if (!settled) {
          settled = true;
          const err = new Error(
            lastErrMessage
            || serverCloseInfo?.reason
            || event?.reason
            || 'Live voice connection closed before starting.',
          );
          err.isWsTransportError = !receivedReady && !lastErrCode && event?.code !== 4001 && event?.code !== 4029 && (!opened || event?.code === 1006);
          err.code = lastErrCode || (event?.code === 1001 ? 'LIVE_SESSION_EXPIRED' : 'LIVE_CONNECTION_ERROR');
          reject(err);
          return;
        }
        if (manualClose || !active || fatalReceived || proactiveRenewInFlight || event?.code === 4029) {
          return;
        }
        if (event?.code === 4001) {
          scheduleReconnect({
            code: 'FIREBASE_AUTH_EXPIRED',
            reason: 'Refreshing your sign-in session...',
            forceTokenRefresh: true,
          });
          return;
        }
        const reconnectCode = lastErrCode
          || (event?.code === 1001 || serverCloseInfo?.code === 1001 ? 'LIVE_SESSION_EXPIRED' : 'LIVE_CONNECTION_ERROR');
        scheduleReconnect({
          code: reconnectCode,
          reason: lastErrMessage || serverCloseInfo?.reason || '',
        });
      };
    });
  }

  async function openTransport({ config, isReconnect = false, forceTokenRefresh = false }) {
    if (preferHttpStream) {
      return openHttpStream({ config, isReconnect, forceTokenRefresh });
    }
    try {
      return await openSocket({ config, isReconnect, forceTokenRefresh });
    } catch (err) {
      // Automatically fall back to real-time HTTP streaming (SSE + POST) when a proxy or iframe
      // blocks WebSocket upgrades before the socket even opens.
      if (err?.isWsTransportError) {
        preferHttpStream = true;
        teardownTransport({ preserveResumeKey: true });
        return openHttpStream({ config, isReconnect, forceTokenRefresh });
      }
      throw err;
    }
  }

  async function acquireAudioResources() {
    if (!player) {
      player = createLiveAudioPlayer({
        onLevel: (level) => onAiLevel?.(level),
        onPlayingChange: (isPlaying) => {
          aiIsSpeaking = isPlaying;
          if (!active) return;
          if (isPlaying) {
            setState(LIVE_VOICE_STATES.SPEAKING);
          } else if (currentState === LIVE_VOICE_STATES.SPEAKING) {
            setState(LIVE_VOICE_STATES.LISTENING);
          }
        },
      });
    }
    player.unlock();

    if (!micStream) {
      try {
        micStream = await createLiveMicStream({
          onLevel: (level) => onMicLevel?.(level),
          onPcmChunk: (base64Pcm) => {
            if (!active || micMuted) return;
            if (activeTransport === 'websocket' && ws && ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'audio', data: base64Pcm }));
            } else if (activeTransport === 'http-stream' && httpSessionId) {
              enqueueHttpAudioChunk(base64Pcm);
            }
          },
        });
        micStream.setMuted(micMuted);
        onMicPermissionChange?.('granted');
      } catch (err) {
        const msg = mapLiveErrorMessage(err);
        if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
          onMicPermissionChange?.('denied');
        }
        stopAllResources({ preserveResumeKey: true });
        setState(LIVE_VOICE_STATES.IDLE);
        throw new Error(msg);
      }
    }
  }

  return {
    async start(config = {}) {
      if (active) {
        stopAllResources({ preserveResumeKey: false });
      }
      manualClose = false;
      reconnectAttempts = 0;
      authRefreshRetried = false;
      resumeKey = '';
      lastSessionConfig = { ...config };
      setState(LIVE_VOICE_STATES.CONNECTING);

      await acquireAudioResources();

      active = true;
      try {
        await openTransport({ config: lastSessionConfig, isReconnect: false, forceTokenRefresh: false });
      } catch (err) {
        const code = err?.code || 'LIVE_ERROR';
        stopAllResources({ preserveResumeKey: false });
        setState(mapLiveErrorCodeToState(code));
        throw err;
      }
    },

    /**
     * Retries/resumes the previous conversation preserving context & mic settings,
     * forcing a fresh Firebase ID token.
     */
    async reconnect(configOverride = null) {
      const targetConfig = configOverride ? { ...configOverride } : lastSessionConfig;
      if (!targetConfig) {
        throw new Error('No previous voice session to resume. Click Start Conversation.');
      }
      clearReconnectTimer();
      teardownTransport({ preserveResumeKey: true });
      manualClose = false;
      reconnectAttempts = 0;
      authRefreshRetried = false;
      proactiveRenewInFlight = false;
      lastSessionConfig = { ...targetConfig };
      setState(LIVE_VOICE_STATES.RECONNECTING);

      await acquireAudioResources();
      active = true;
      try {
        await openTransport({
          config: lastSessionConfig,
          isReconnect: Boolean(resumeKey),
          forceTokenRefresh: true,
        });
      } catch (err) {
        const code = err?.code || 'LIVE_ERROR';
        stopAllResources({ preserveResumeKey: true });
        setState(mapLiveErrorCodeToState(code));
        throw err;
      }
    },

    end() {
      manualClose = true;
      stopAllResources({ preserveResumeKey: false });
      setState(LIVE_VOICE_STATES.IDLE);
    },

    setMicMuted(nextMuted) {
      micMuted = Boolean(nextMuted);
      micStream?.setMuted(micMuted);
    },

    isMicMuted() {
      return micMuted;
    },

    setVolume(vol) {
      player?.setVolume(vol);
    },

    setSpeakerMuted(muted) {
      player?.setMuted(muted);
    },

    async sendTextMessage(text) {
      const clean = String(text || '').trim();
      if (!clean) return false;
      player?.interruptAndClear();
      if (activeTransport === 'websocket' && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'text', text: clean }));
        setState(LIVE_VOICE_STATES.PROCESSING);
        return true;
      }
      if (activeTransport === 'http-stream' && httpSessionId) {
        try {
          const tok = httpToken || await getFreshFirebaseToken(false);
          let resp = await fetch(buildApiUrl(`/api/live-voice/session/${encodeURIComponent(httpSessionId)}/text`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${tok}`,
            },
            body: JSON.stringify({ text: clean }),
          });
          if (resp.status === 401) {
            const refreshed = await getFreshFirebaseToken(true);
            resp = await fetch(buildApiUrl(`/api/live-voice/session/${encodeURIComponent(httpSessionId)}/text`), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${refreshed}`,
              },
              body: JSON.stringify({ text: clean }),
            });
          }
          if (resp.ok) {
            setState(LIVE_VOICE_STATES.PROCESSING);
            return true;
          }
        } catch {
          return false;
        }
      }
      return false;
    },

    updateContext(partialConfig = {}) {
      lastSessionConfig = { ...(lastSessionConfig || {}), ...partialConfig };
      if (activeTransport === 'websocket' && ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'context_update', config: partialConfig }));
      } else if (activeTransport === 'http-stream' && httpSessionId && httpToken) {
        fetch(buildApiUrl(`/api/live-voice/session/${encodeURIComponent(httpSessionId)}/context`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${httpToken}`,
          },
          body: JSON.stringify({ config: partialConfig }),
        }).catch(() => {});
      }
    },

    isActive() {
      return active;
    },

    getState() {
      return currentState;
    },

    getTransport() {
      return activeTransport;
    },

    destroy() {
      manualClose = true;
      stopAllResources({ preserveResumeKey: false });
    },
  };
}
