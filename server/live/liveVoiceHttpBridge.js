import crypto from 'crypto';
import express from 'express';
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

const MAX_AUDIO_BASE64_BYTES = 65_536;
const MAX_CHUNKS_PER_POST = 20;
const MAX_TEXT_CHARS = 800;
const MAX_IDLE_SESSION_MS = 15 * 60 * 1000;
const KEEPALIVE_MS = 15_000;
const RATE_WINDOW_MS = 60_000;
const MAX_SESSIONS_PER_MIN = 12;
const MAX_GUEST_SESSIONS_PER_MIN = 3;

const sessionsById = new Map();
const activeSessionByUid = new Map();
const sessionRateBuckets = new Map();

function writeSseEvent(res, payload) {
  if (!res || res.writableEnded || res.destroyed) return;
  try {
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
    if (typeof res.flush === 'function') res.flush();
  } catch {
    // Ignore write race on closing stream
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
 * Express router providing a real-time HTTP streaming bridge (SSE downstream + batched POST upstream)
 * directly to Google Gemini Live API (`gemini-4-live`).
 * Works reliably behind reverse proxies and preview iframes that reject WebSocket upgrades.
 */
export function createLiveVoiceHttpRouter({ verifyIdTokenValue }) {
  const router = express.Router();

  // Lightweight auth check without consuming AI text rate limit on rapid PCM audio chunk POSTs
  async function requireAuth(req, res, next) {
    const header = req.headers.authorization || '';
    if (!header.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Authentication required. Please sign in to use live voice.' });
    }
    const idToken = header.slice(7).trim();
    const verified = await verifyIdTokenValue(idToken);
    if (!verified.ok) {
      return res.status(verified.status).json({
        error: verified.error || 'Session expired. Please sign in again.',
        code: verified.status === 401 ? 'FIREBASE_AUTH_EXPIRED' : 'AUTH_SERVICE_ERROR',
      });
    }
    req.authUser = verified.user;
    return next();
  }

  function getOwnedSession(req, res) {
    const sessionId = String(req.params.sessionId || '').trim();
    const entry = sessionsById.get(sessionId);
    if (!entry || entry.ownerUid !== req.authUser.uid || entry.isClosing) {
      res.status(404).json({ error: 'Live voice session is no longer active.' });
      return null;
    }
    return entry;
  }

  function closeSession(entry, reason = 'Session closed') {
    if (!entry || entry.isClosing) return;
    entry.isClosing = true;
    entry.sessionReady = false;
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    if (entry.keepAliveTimer) clearInterval(entry.keepAliveTimer);

    sessionsById.delete(entry.id);
    if (activeSessionByUid.get(entry.ownerUid) === entry) {
      activeSessionByUid.delete(entry.ownerUid);
    }

    if (entry.liveSession) {
      try {
        entry.liveSession.close();
      } catch {
        // Ignore close errors
      }
      entry.liveSession = null;
    }

    if (entry.res && !entry.res.writableEnded) {
      try {
        entry.res.end();
      } catch {
        // Ignore end race
      }
    }
    console.info('Gemini Live HTTP session closed:', `id=${entry.id.slice(0, 8)}`, `reason=${sanitizeErrorMessage(reason)}`);
  }

  function resetIdleTimer(entry) {
    if (entry.idleTimer) clearTimeout(entry.idleTimer);
    entry.idleTimer = setTimeout(() => {
      writeSseEvent(entry.res, {
        type: 'error',
        code: 'LIVE_IDLE_TIMEOUT',
        message: 'Voice session closed after inactivity to save quota. Click Start Conversation to resume anytime.',
        retryable: true,
      });
      closeSession(entry, 'Idle timeout');
    }, MAX_IDLE_SESSION_MS);
  }

  // Open a bidirectional live session: downstream events stream over SSE on this response
  router.post('/session', requireAuth, async (req, res) => {
    const uid = req.authUser.uid;
    if (!checkSessionRateLimit(uid, Boolean(req.authUser.isGuest))) {
      return res.status(429).json({
        error: 'Too many voice sessions started in a short time. Please wait a minute and try again.',
        code: 'LIVE_RATE_LIMITED',
      });
    }

    const liveCfg = getGeminiLiveConfig();
    if (!liveCfg.isConfigured) {
      return res.status(503).json({
        error: 'Gemini Live API is not configured on the server yet.',
        code: 'LIVE_KEY_MISSING',
      });
    }

    // Close any prior HTTP session for the same user for single-mic isolation
    const prev = activeSessionByUid.get(uid);
    if (prev) {
      closeSession(prev, 'Replaced by new session');
    }

    const sessionId = crypto.randomUUID();
    const rawConfig = req.body?.config && typeof req.body.config === 'object' ? { ...req.body.config } : {};
    rawConfig.voiceName = sanitizeLiveVoice(rawConfig.voiceName);
    const incomingResumeKey = typeof req.body?.resumeKey === 'string' ? req.body.resumeKey.trim().slice(0, 80) : '';
    const priorResume = incomingResumeKey ? getVoiceResumeState(uid, incomingResumeKey) : null;
    if (priorResume?.summary && !rawConfig.recentConversationSummary) {
      rawConfig.recentConversationSummary = priorResume.summary;
    }
    const autoGreet = req.body?.autoGreet !== false;

    const entry = {
      id: sessionId,
      ownerUid: uid,
      res,
      config: rawConfig,
      liveSession: null,
      sessionPromise: null,
      sessionReady: false,
      isClosing: false,
      upstreamErrorSent: false,
      resumeKey: priorResume ? incomingResumeKey : '',
      rollingUserDraft: '',
      rollingAiDraft: '',
      rollingHistory: [],
      idleTimer: null,
      keepAliveTimer: null,
    };

    const pushRollingLine = (role, text) => {
      const clean = String(text || '').trim().slice(0, 220);
      if (!clean) return;
      entry.rollingHistory.push(`${role}: ${clean}`);
      while (entry.rollingHistory.length > 8) entry.rollingHistory.shift();
      entry.resumeKey = saveVoiceResumeState({
        uid,
        existingKey: entry.resumeKey,
        summary: entry.rollingHistory.join('\n'),
      });
    };

    sessionsById.set(sessionId, entry);
    activeSessionByUid.set(uid, entry);
    resetIdleTimer(entry);

    // Prepare SSE stream immediately so proxies never buffer or time out
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    // Keep SSE stream alive through Cloud Run / preview proxies
    entry.keepAliveTimer = setInterval(() => {
      if (!entry.isClosing && !res.writableEnded) {
        try {
          res.write(': keepalive\n\n');
        } catch {
          closeSession(entry, 'Keepalive write failed');
        }
      }
    }, KEEPALIVE_MS);

    // NOTE: Listen on `res` close (NOT `req` close — `req` closes as soon as the POST body is read!)
    res.on('close', () => {
      if (!res.writableEnded) {
        closeSession(entry, 'Client stream disconnected');
      }
    });

    writeSseEvent(res, {
      type: 'connecting',
      sessionId,
      transport: 'http-stream',
    });

    try {
      entry.sessionPromise = connectGeminiLiveSession({
        config: entry.config,
        resumptionHandle: priorResume?.handle || '',
        callbacks: {
          onopen: () => {},
          onmessage: (message) => {
            if (entry.isClosing) return;

            const update = message?.sessionResumptionUpdate;
            if (update?.resumable && update?.newHandle) {
              entry.resumeKey = saveVoiceResumeState({
                uid,
                existingKey: entry.resumeKey,
                handle: update.newHandle,
                summary: entry.rollingHistory.join('\n'),
              });
              writeSseEvent(res, { type: 'session_resume_ready', resumeKey: entry.resumeKey });
            }

            if (message?.goAway) {
              writeSseEvent(res, {
                type: 'session_expiring',
                code: 'LIVE_SESSION_EXPIRED',
                timeLeft: message.goAway.timeLeft || '',
                resumeKey: entry.resumeKey,
              });
            }

            const serverContent = message?.serverContent;
            if (!serverContent) return;

            const parts = serverContent.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part?.inlineData?.data) {
                writeSseEvent(res, {
                  type: 'audio',
                  data: part.inlineData.data,
                });
              }
            }

            if (serverContent.inputTranscription?.text) {
              if (entry.rollingAiDraft.trim()) {
                pushRollingLine('Maya', entry.rollingAiDraft);
                entry.rollingAiDraft = '';
              }
              entry.rollingUserDraft += serverContent.inputTranscription.text;
              writeSseEvent(res, {
                type: 'input_transcript',
                text: serverContent.inputTranscription.text,
              });
            }
            if (serverContent.outputTranscription?.text) {
              if (entry.rollingUserDraft.trim()) {
                pushRollingLine('Learner', entry.rollingUserDraft);
                entry.rollingUserDraft = '';
              }
              entry.rollingAiDraft += serverContent.outputTranscription.text;
              writeSseEvent(res, {
                type: 'output_transcript',
                text: serverContent.outputTranscription.text,
              });
            }
            if (serverContent.interrupted) {
              if (entry.rollingAiDraft.trim()) {
                pushRollingLine('Maya', entry.rollingAiDraft);
                entry.rollingAiDraft = '';
              }
              writeSseEvent(res, { type: 'interrupted' });
            }
            if (serverContent.turnComplete) {
              if (entry.rollingUserDraft.trim()) {
                pushRollingLine('Learner', entry.rollingUserDraft);
                entry.rollingUserDraft = '';
              }
              if (entry.rollingAiDraft.trim()) {
                pushRollingLine('Maya', entry.rollingAiDraft);
                entry.rollingAiDraft = '';
              }
              writeSseEvent(res, { type: 'turn_complete' });
            }
          },
          onerror: (err) => {
            if (entry.isClosing) return;
            const info = classifyLiveError(err, { keySource: liveCfg.keySource });
            entry.upstreamErrorSent = true;
            console.error('Gemini Live HTTP error:', info.code, info.keySource, sanitizeErrorMessage(err?.message || ''));
            writeSseEvent(res, {
              type: 'error',
              code: info.code,
              message: info.message,
              retryable: info.retryable,
              keySource: info.keySource,
            });
          },
          onclose: (event) => {
            if (entry.isClosing) return;
            const closeCode = Number(event?.code) || 1000;
            const cleanReason = sanitizeErrorMessage(event?.reason || '');
            const abnormal = closeCode !== 1000 || !entry.sessionReady;

            if (abnormal && !entry.upstreamErrorSent) {
              const info = classifyLiveError(
                { message: cleanReason || `Upstream Live session closed with code ${closeCode}` },
                { closeCode, keySource: liveCfg.keySource },
              );
              entry.upstreamErrorSent = true;
              writeSseEvent(res, {
                type: 'error',
                code: info.code,
                message: info.message,
                retryable: info.retryable,
                keySource: info.keySource,
              });
            }

            writeSseEvent(res, {
              type: 'closed',
              code: closeCode,
              fatal: abnormal,
              reason: cleanReason || 'Live voice session ended.',
            });
            closeSession(entry, `Upstream closed (${closeCode})`);
          },
        },
      });

      const connected = await entry.sessionPromise;
      if (entry.isClosing) {
        try { connected.session.close(); } catch { /* ignore */ }
        return;
      }

      entry.liveSession = connected.session;
      entry.sessionReady = true;

      console.info(
        'Gemini Live HTTP session ready:',
        `model=${connected.model}`,
        `voice=${connected.voiceName}`,
        `keySource=${connected.keySource}`,
      );

      writeSseEvent(res, {
        type: 'ready',
        sessionId,
        transport: 'http-stream',
        model: connected.model,
        voiceName: connected.voiceName,
        resumed: Boolean(connected.resumed),
        resumeKey: entry.resumeKey,
        sampleRateIn: liveCfg.sampleRateIn,
        sampleRateOut: liveCfg.sampleRateOut,
      });

      if (autoGreet && !connected.resumed && !priorResume) {
        try {
          const learnerName = typeof entry.config.displayName === 'string' && entry.config.displayName.trim()
            ? entry.config.displayName.trim().slice(0, 40)
            : '';
          const greetPrompt = learnerName
            ? `Greet ${learnerName} warmly in one short natural spoken sentence and invite them to start talking about ${entry.config.topic || 'everyday English'}.`
            : `Greet the learner warmly in one short natural spoken sentence and invite them to start talking about ${entry.config.topic || 'everyday English'}.`;
          entry.liveSession.sendRealtimeInput({ text: greetPrompt });
        } catch (greetErr) {
          const info = classifyLiveError(greetErr, { keySource: liveCfg.keySource });
          console.error('Gemini Live HTTP greeting send failed:', info.code);
        }
      }
    } catch (err) {
      const info = classifyLiveError(err, { keySource: liveCfg.keySource });
      entry.upstreamErrorSent = true;
      console.error('Gemini Live HTTP connect failed:', info.code, info.keySource, sanitizeErrorMessage(err?.message || ''));
      writeSseEvent(res, {
        type: 'error',
        code: info.code,
        message: info.message,
        retryable: info.retryable,
        keySource: info.keySource,
      });
      closeSession(entry, info.code);
    }
  });

  // Upload continuous 16kHz PCM16 audio chunks (single or batched array for low HTTP overhead)
  router.post('/session/:sessionId/audio', requireAuth, (req, res) => {
    const entry = getOwnedSession(req, res);
    if (!entry) return;
    if (!entry.sessionReady || !entry.liveSession) {
      return res.json({ ok: true, skipped: true });
    }

    const rawChunks = Array.isArray(req.body?.chunks)
      ? req.body.chunks
      : (typeof req.body?.data === 'string' ? [req.body.data] : []);

    const chunks = rawChunks
      .filter((c) => typeof c === 'string' && c.length > 0 && c.length <= MAX_AUDIO_BASE64_BYTES)
      .slice(0, MAX_CHUNKS_PER_POST);

    if (chunks.length === 0) {
      return res.status(400).json({ error: 'No valid audio chunks provided.' });
    }

    resetIdleTimer(entry);
    try {
      for (const chunk of chunks) {
        entry.liveSession.sendRealtimeInput({
          audio: {
            data: chunk,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      }
      return res.json({ ok: true, accepted: chunks.length });
    } catch (err) {
      const info = classifyLiveError(err, { keySource: getGeminiLiveConfig().keySource });
      writeSseEvent(entry.res, { type: 'error', ...info });
      return res.status(502).json({ error: info.message, code: info.code });
    }
  });

  // Send optional typed follow-up message inside the live voice session
  router.post('/session/:sessionId/text', requireAuth, (req, res) => {
    const entry = getOwnedSession(req, res);
    if (!entry) return;
    const cleanText = String(req.body?.text || '').trim().slice(0, MAX_TEXT_CHARS);
    if (!cleanText) {
      return res.status(400).json({ error: 'Please enter a non-empty message.' });
    }
    if (!entry.sessionReady || !entry.liveSession) {
      return res.status(409).json({ error: 'Voice session is still connecting.' });
    }
    resetIdleTimer(entry);
    try {
      entry.liveSession.sendRealtimeInput({ text: cleanText });
      return res.json({ ok: true });
    } catch (err) {
      const info = classifyLiveError(err, { keySource: getGeminiLiveConfig().keySource });
      return res.status(502).json({ error: info.message, code: info.code });
    }
  });

  // Update topic or language mid-session without restarting the call
  router.post('/session/:sessionId/context', requireAuth, (req, res) => {
    const entry = getOwnedSession(req, res);
    if (!entry) return;
    const cfg = req.body?.config && typeof req.body.config === 'object' ? req.body.config : {};
    entry.config = {
      ...entry.config,
      topic: typeof cfg.topic === 'string' ? cfg.topic.slice(0, 80) : entry.config.topic,
      language: typeof cfg.language === 'string' ? cfg.language.slice(0, 32) : entry.config.language,
      explainInMyLanguage: typeof cfg.explainInMyLanguage === 'boolean'
        ? cfg.explainInMyLanguage
        : entry.config.explainInMyLanguage,
    };
    if (entry.sessionReady && entry.liveSession && typeof entry.liveSession.sendContextUpdate === 'function') {
      try {
        entry.liveSession.sendContextUpdate({
          systemInstruction: buildLiveTutorSystemInstruction(entry.config),
        });
        writeSseEvent(entry.res, {
          type: 'context_updated',
          topic: entry.config.topic,
          language: entry.config.language,
        });
      } catch {
        // Non-blocking context update failure
      }
    }
    return res.json({ ok: true });
  });

  // Gracefully end the active live voice session
  router.post('/session/:sessionId/close', requireAuth, (req, res) => {
    const sessionId = String(req.params.sessionId || '').trim();
    const entry = sessionsById.get(sessionId);
    if (entry && entry.ownerUid === req.authUser.uid) {
      closeSession(entry, 'Client ended session');
    }
    return res.json({ ok: true });
  });

  return router;
}
