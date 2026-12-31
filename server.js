import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  computeSeed,
  deduplicateQuestions,
  validateGeneratedQuestion,
} from './src/lib/questionEngine.js';
import { normalizeDailyMissions } from './src/lib/learningLabs.js';
import { isOriginAllowed, parseAllowedOrigins } from './src/lib/apiConfig.js';
import { createAiAgentRouter } from './server/agent/aiAgentController.js';
import {
  classifyGeminiError,
  createGeminiInteraction,
  getGeminiConfig,
  sanitizeErrorMessage,
} from './server/agent/geminiGatewayService.js';
import { attachLiveVoiceWebSocketServer } from './server/live/liveVoiceBridge.js';
import { createLiveVoiceHttpRouter } from './server/live/liveVoiceHttpBridge.js';
import {
  classifyVoiceLiveError as classifyLiveError,
  connectVoiceLiveSession as connectGeminiLiveSession,
  getVoiceGeminiConfig as getGeminiLiveConfig,
  getVoiceMetrics,
} from './server/services/voiceGeminiService.js';
import {
  getLsrwGeminiConfig,
  getLsrwMetrics,
} from './server/services/lsrwGeminiService.js';
import {
  evaluateLsrwQuestion,
  generateLsrwActivity,
} from './server/services/activityGenerationService.js';
import {
  deleteCachedStoryAssets,
  findCachedStoryImage,
  generateAndCacheStoryImage,
  generateFullStory,
  generateStorySummaryFeedback,
} from './server/services/storyWorldService.js';
import {
  extractClientIp,
  isGuestTokenCandidate,
  issueGuestSessionToken,
  verifyGuestSessionToken,
} from './server/services/guestSessionService.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

// Load public Firebase web config for server-side ID token verification via Auth REST API
let firebaseWebApiKey = process.env.FIREBASE_WEB_API_KEY || '';
try {
  const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
  if (!firebaseWebApiKey && fs.existsSync(cfgPath)) {
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8'));
    firebaseWebApiKey = parsed.apiKey || '';
  }
} catch {
  // Keep empty when config file is absent
}

const GEMINI_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const GEMINI_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

let cachedAudioGeminiClient = null;
let cachedAudioClientKey = '';

// Dedicated v1beta client strictly using LSRW_GEMINI_API_KEY (never VOICE_GEMINI_API_KEY)
function getAudioGeminiClient() {
  const apiKey = getLsrwGeminiConfig().apiKey;
  if (!apiKey) {
    return null;
  }
  if (!cachedAudioGeminiClient || cachedAudioClientKey !== apiKey) {
    cachedAudioGeminiClient = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        timeout: 60000,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    cachedAudioClientKey = apiKey;
  }
  return cachedAudioGeminiClient;
}

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/flac',
]);

const ALLOWED_TTS_VOICES = new Set(['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr']);

function normalizeAudioMimeType(rawMime) {
  const base = clampString(rawMime || '', 80).toLowerCase().split(';')[0].trim();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/mp3' || base === 'audio/x-mp3') return 'audio/mpeg';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/x-webm') return 'audio/webm';
  return base;
}

function sanitizeTtsVoice(voice) {
  const clean = clampString(voice || '', 32);
  return ALLOWED_TTS_VOICES.has(clean) ? clean : 'Kore';
}

// Simple per-user sliding-window rate limiter
const rateBuckets = new Map();
function checkRateLimit(key, maxRequests = 30, windowMs = 60_000) {
  const now = Date.now();
  const bucket = rateBuckets.get(key) || [];
  const active = bucket.filter((ts) => now - ts < windowMs);
  if (active.length >= maxRequests) {
    rateBuckets.set(key, active);
    return false;
  }
  active.push(now);
  rateBuckets.set(key, active);
  return true;
}

function clampString(value, maxLen = 2000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function safeParseJson(rawText, fallback = {}) {
  if (!rawText || typeof rawText !== 'string') return fallback;
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

const ALLOWED_LANGUAGES = new Set(['English', 'Telugu', 'Hindi', 'Tamil', 'Kannada', 'Malayalam', 'Marathi']);
const ALLOWED_LEVELS = new Set(['Beginner', 'Elementary', 'Intermediate', 'Upper Intermediate', 'Advanced']);

function sanitizeLanguage(lang) {
  const clean = clampString(lang, 32);
  return ALLOWED_LANGUAGES.has(clean) ? clean : 'English';
}

function sanitizeLevel(level) {
  const clean = clampString(level, 32);
  return ALLOWED_LEVELS.has(clean) ? clean : 'Intermediate';
}

async function verifyIdTokenValue(idToken) {
  if (!idToken || idToken.length > 4096) {
    return { ok: false, status: 401, error: 'Invalid authentication token.' };
  }
  if (isGuestTokenCandidate(idToken)) {
    return verifyGuestSessionToken(idToken);
  }
  if (!firebaseWebApiKey) {
    return { ok: false, status: 503, error: 'Firebase authentication verification is not configured on the server.' };
  }
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseWebApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) {
      return { ok: false, status: 401, error: 'Session expired or invalid token. Please sign in again.' };
    }
    const data = await resp.json();
    const user = data?.users?.[0];
    if (!user?.localId) {
      return { ok: false, status: 401, error: 'Unable to verify user identity.' };
    }
    return {
      ok: true,
      user: {
        uid: user.localId,
        email: user.email || '',
        emailVerified: Boolean(user.emailVerified),
        isGuest: false,
      },
    };
  } catch (err) {
    console.error('Auth verification error:', sanitizeErrorMessage(err?.message || err));
    return { ok: false, status: 502, error: 'Could not verify authentication session right now.' };
  }
}

async function verifyFirebaseIdToken(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required. Please sign in to use AI features.' });
  }
  const idToken = header.slice(7).trim();
  const verified = await verifyIdTokenValue(idToken);
  if (!verified.ok) {
    return res.status(verified.status).json({ error: verified.error });
  }
  req.authUser = verified.user;
  if (verified.user.isGuest) {
    const clientIp = extractClientIp(req);
    if (!checkRateLimit(verified.user.uid, 12, 60_000) || !checkRateLimit(`guest_ip:${clientIp}`, 20, 60_000)) {
      return res.status(429).json({
        error: 'Guest AI usage limit reached for this minute. Create a free account or wait a moment to continue.',
      });
    }
  } else if (!checkRateLimit(verified.user.uid, 30, 60_000)) {
    return res.status(429).json({ error: 'Too many AI requests. Please wait a minute and try again.' });
  }
  return next();
}

function getActiveTextProvider() {
  const cfg = getGeminiConfig();
  if (cfg.isConfigured) {
    return { provider: 'gemini', model: cfg.model };
  }
  return { provider: 'unconfigured', model: cfg.model || '' };
}

async function runGeminiInteraction({ systemInstruction, input, responseFormat, thinkingLevel = 'minimal' }) {
  const completion = await createGeminiInteraction({
    systemInstruction,
    input,
    responseFormat,
    thinkingLevel,
    jsonMode: responseFormat?.mime_type === 'application/json',
  });
  return completion.text;
}

function handleGeminiRouteError(res, err) {
  const cfg = getGeminiConfig();
  const classified = classifyGeminiError(err, cfg.model);
  console.error('Gemini route error:', classified.code, sanitizeErrorMessage(classified.message));
  return res.status(classified.status >= 400 && classified.status < 600 ? classified.status : 500).json({
    error: classified.message,
    code: classified.code,
  });
}

function buildConversationInput(history, latestMessage) {
  const safeHistory = Array.isArray(history) ? history.slice(-10) : [];
  const transcript = safeHistory
    .map((m) => {
      const role = m?.role === 'assistant' ? 'Coach' : 'Learner';
      const content = clampString(m?.content || '', 600);
      return content ? `${role}: ${content}` : '';
    })
    .filter(Boolean)
    .join('\n');
  return transcript ? `${transcript}\nLearner: ${latestMessage}` : latestMessage;
}

const app = express();
app.disable('x-powered-by');

// Strict CORS allowlist for split deployments (e.g. Vercel frontend + Render backend).
// Uses Bearer tokens (no cross-site cookies), so credentials mode is intentionally omitted.
const allowedOrigins = parseAllowedOrigins(
  process.env.FRONTEND_URL,
  process.env.CORS_ALLOWED_ORIGINS,
  process.env.APP_URL,
  'https://speak-sphere-ai.vercel.app',
  'https://speaksphere-ai.onrender.com',
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173',
);

app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) {
    return next();
  }
  const requestOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const originAllowed = !requestOrigin || isOriginAllowed(requestOrigin, allowedOrigins);

  if (requestOrigin) {
    res.vary('Origin');
  }

  if (requestOrigin && originAllowed) {
    res.setHeader('Access-Control-Allow-Origin', requestOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
    res.setHeader('Access-Control-Max-Age', '86400');
  }

  if (req.method === 'OPTIONS') {
    if (!originAllowed) {
      return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
    }
    return res.sendStatus(204);
  }

  return next();
});

// Audio transcription route accepts up to 12mb JSON (for base64 voice clips); all other routes stay capped at 256kb.
const standardJsonParser = express.json({ limit: '256kb' });
const audioJsonParser = express.json({ limit: '12mb' });
app.use((req, res, next) => {
  if (req.path === '/api/ai/transcribe' && req.method === 'POST') {
    return audioJsonParser(req, res, next);
  }
  return standardJsonParser(req, res, next);
});

app.get('/api/health', (_req, res) => {
  const lsrwCfg = getLsrwGeminiConfig();
  const voiceCfg = getGeminiLiveConfig();
  res.json({
    ok: true,
    service: 'SpeakSphere AI',
    geminiConfigured: lsrwCfg.isConfigured,
    geminiKeySource: lsrwCfg.keySource,
    geminiModel: lsrwCfg.model,
    geminiLiveConfigured: voiceCfg.isConfigured,
    geminiLiveModel: voiceCfg.model,
    liveVoiceWsPath: '/api/live-voice',
    geminiTimeoutMs: lsrwCfg.timeoutMs,
    aiPrimaryProvider: lsrwCfg.isConfigured ? 'gemini' : 'unconfigured',
    audioServicesConfigured: lsrwCfg.hasApiKey,
    firebaseAuthVerificationReady: Boolean(firebaseWebApiKey),
    lsrw: {
      configured: lsrwCfg.isConfigured,
      keySource: lsrwCfg.keySource,
      hasDedicatedKey: lsrwCfg.hasDedicatedKey,
      model: lsrwCfg.model,
      timeoutMs: lsrwCfg.timeoutMs,
      stats: getLsrwMetrics(),
    },
    voice: {
      configured: voiceCfg.isConfigured,
      keySource: voiceCfg.keySource,
      hasDedicatedKey: voiceCfg.hasDedicatedKey,
      model: voiceCfg.model,
      timeoutMs: voiceCfg.timeoutMs,
      stats: getVoiceMetrics(),
    },
  });
});

// Ephemeral Guest Session issuance (signed memory token only; zero DB/auth creation)
app.post('/api/guest/session', (req, res) => {
  const clientIp = extractClientIp(req);
  if (!checkRateLimit(`guest_mint:${clientIp}`, 15, 15 * 60_000)) {
    return res.status(429).json({
      error: 'Too many guest sessions requested from this device. Please wait a moment or create a free account.',
      code: 'GUEST_MINT_RATE_LIMITED',
    });
  }
  const session = issueGuestSessionToken();
  res.setHeader('Cache-Control', 'no-store');
  return res.json({
    ...session,
    role: 'guest',
    isGuest: true,
  });
});

// Authenticated live-connectivity probe for the configured GEMINI_LIVE_MODEL & active key slot
app.get('/api/live-voice/check', verifyFirebaseIdToken, async (_req, res) => {
  const liveCfg = getGeminiLiveConfig();
  if (!liveCfg.isConfigured) {
    return res.status(503).json({
      ok: false,
      code: 'LIVE_KEY_MISSING',
      keySource: liveCfg.keySource,
      model: liveCfg.model,
      error: 'Gemini Live API is not configured on the server.',
    });
  }
  let session = null;
  let closedEarly = null;
  try {
    const result = await new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Timed out connecting to Gemini Live API.'));
        }
      }, 9000);

      connectGeminiLiveSession({
        config: { topic: 'Connection Check', voiceName: 'Zephyr' },
        callbacks: {
          onopen: () => {},
          onmessage: () => {},
          onerror: (err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            }
          },
          onclose: (event) => {
            const code = Number(event?.code) || 1000;
            if (code !== 1000) {
              closedEarly = { code, reason: sanitizeErrorMessage(event?.reason || '') };
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject({ code, message: closedEarly.reason || `Closed with code ${code}` });
              }
            }
          },
        },
      })
        .then((conn) => {
          session = conn.session;
          // Brief pause to catch immediate 1007/1008 policy/model rejections
          setTimeout(() => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(conn);
            }
          }, 450);
        })
        .catch((err) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        });
    });

    try { session?.close(); } catch { /* ignore */ }
    return res.json({
      ok: true,
      model: result.model,
      keySource: result.keySource,
    });
  } catch (err) {
    try { session?.close(); } catch { /* ignore */ }
    const info = classifyLiveError(err, {
      closeCode: closedEarly?.code || err?.code,
      keySource: liveCfg.keySource,
    });
    return res.status(info.code === 'LIVE_QUOTA_EXCEEDED' ? 429 : 502).json({
      ok: false,
      code: info.code,
      keySource: info.keySource,
      model: liveCfg.model,
      error: info.message,
    });
  }
});

// Real-time HTTP streaming fallback bridge (SSE downstream + batched POST upstream)
// Ensures Live Voice works even behind preview proxies/iframes that block WebSocket upgrades
app.use('/api/live-voice', createLiveVoiceHttpRouter({ verifyIdTokenValue }));

// Dedicated fast cohesive LSRW Activity Generation & Evaluation endpoints (SERVICE 1: LSRW_GEMINI_API_KEY)
app.post('/api/lsrw/generate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const skill = clampString(req.body?.skill, 20).toLowerCase();
    if (!['listening', 'speaking', 'reading', 'writing'].includes(skill)) {
      return res.status(400).json({ error: 'Skill must be listening, speaking, reading, or writing.' });
    }
    const result = await generateLsrwActivity({
      uid: req.authUser.uid,
      skill,
      stageId: clampString(req.body?.stageId || 'classes-6-8', 48),
      stageLabel: clampString(req.body?.stageLabel || 'Classes 6–8', 80),
      ageGroup: clampString(req.body?.ageGroup || '', 40),
      programme: clampString(req.body?.programme || '', 80),
      subject: clampString(req.body?.subject || 'English', 60),
      level: sanitizeLevel(req.body?.level),
      difficulty: clampString(req.body?.difficulty || 'medium', 20).toLowerCase(),
      mode: clampString(req.body?.mode || '', 60),
      avoidTitles: Array.isArray(req.body?.avoidTitles)
        ? req.body.avoidTitles.map((t) => clampString(String(t || ''), 80)).filter(Boolean).slice(-12)
        : [],
      forceRegenerate: Boolean(req.body?.forceRegenerate),
      variationNonce: clampString(req.body?.variationNonce || '', 48),
    });
    return res.json({
      ...result,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    const status = err?.status >= 400 && err?.status < 600 ? err.status : 500;
    return res.status(status).json({
      error: sanitizeErrorMessage(err?.message || 'Could not generate LSRW activity right now.'),
      code: err?.code || 'LSRW_GENERATION_ERROR',
    });
  }
});

app.post('/api/lsrw/evaluate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const evaluation = await evaluateLsrwQuestion({
      question: req.body?.question,
      passage: clampString(req.body?.passage || '', 2400),
      userAnswer: clampString(req.body?.userAnswer || '', 1200),
      language: sanitizeLanguage(req.body?.language),
      explainInMyLanguage: Boolean(req.body?.explainInMyLanguage),
      level: sanitizeLevel(req.body?.level),
      stageLabel: clampString(req.body?.stageLabel || 'Learner', 80),
    });
    return res.json(evaluation);
  } catch (err) {
    const status = err?.status >= 400 && err?.status < 600 ? err.status : 500;
    return res.status(status).json({
      error: sanitizeErrorMessage(err?.message || 'Could not evaluate answer right now.'),
      code: err?.code || 'LSRW_EVALUATION_ERROR',
    });
  }
});

// Centralized Google Gemini AI Agent router (auth-protected + rate-limited)
app.use('/api/agent', createAiAgentRouter({ verifyFirebaseIdToken }));

// 1. AI English Tutor (supports Explain in My Language)
app.post('/api/ai/tutor', verifyFirebaseIdToken, async (req, res) => {
  try {
    const message = clampString(req.body?.message, 1500);
    if (!message) {
      return res.status(400).json({ error: 'Please enter a message or question for your tutor.' });
    }
    const language = sanitizeLanguage(req.body?.language);
    const level = sanitizeLevel(req.body?.level);
    const topic = clampString(req.body?.topic || 'General English', 80);
    const explainNative = req.body?.explainInMyLanguage !== false;

    const studentContext = req.body?.studentContext && typeof req.body.studentContext === 'object' ? req.body.studentContext : null;
    const contextLine = studentContext
      ? `Learner stage: ${clampString(studentContext.stageLabel, 60)}. Goals: ${(Array.isArray(studentContext.learningGoals) ? studentContext.learningGoals.slice(0, 4).join(', ') : 'General fluency')}. Recent mistakes to gently reinforce: ${(Array.isArray(studentContext.recentMistakes) ? studentContext.recentMistakes.slice(0, 3).join('; ') : 'None yet')}.`
      : '';

    const systemInstruction = `You are SpeakSphere AI, a warm, encouraging English tutor for school, college, and professional learners.
Learner proficiency level: ${level}. Focus topic: ${topic}. ${contextLine}
Preferred explanation language: ${explainNative ? language : 'English'}.
Translation scaffolding rule: For Beginner/Elementary give rich native-language clarity; for Intermediate keep native notes brief; for Upper Intermediate/Advanced keep explanations primarily in English with only subtle native hints when helpful.
Always respond in strict JSON matching the requested schema.
- Provide the main encouraging reply in clear English matched to ${level}.
- Include a concise explanation of grammar, vocabulary, or sentence correction in ${explainNative ? language : 'English'}.
- If the learner made a mistake, include the corrected sentence and explain why. If no mistake, set correction and mistakeCategory to "none".
- Provide 2 natural, fluent alternative sentences the learner could use.
- Suggest 1 short follow-up practice prompt.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: buildConversationInput(req.body?.history, message),
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: { type: 'string' },
            nativeExplanation: { type: 'string' },
            correction: { type: 'string' },
            mistakeCategory: { type: 'string' },
            vocabularyTip: { type: 'string' },
            naturalAlternatives: { type: 'array', items: { type: 'string' } },
            nextPrompt: { type: 'string' },
          },
          required: ['reply', 'nativeExplanation', 'correction', 'mistakeCategory', 'vocabularyTip', 'naturalAlternatives', 'nextPrompt'],
        },
      },
    });

    const parsed = safeParseJson(responseText);
    const active = getActiveTextProvider();
    return res.json({
      ...parsed,
      provider: active.provider,
      model: active.model,
    });
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 2. Real-Life Conversation Simulator (with personality, difficulty, and Unexpected Situation Mode)
app.post('/api/ai/simulator', verifyFirebaseIdToken, async (req, res) => {
  try {
    const scenario = clampString(req.body?.scenario || 'Railway Station', 80);
    const roleLabel = clampString(req.body?.roleLabel || 'Station Inquiry Officer', 80);
    const personality = clampString(req.body?.personality || 'Friendly teacher', 60);
    const message = clampString(req.body?.message, 1200);
    const level = sanitizeLevel(req.body?.level);
    const language = sanitizeLanguage(req.body?.language);
    const unexpectedMode = Boolean(req.body?.unexpectedMode);

    if (!message) {
      return res.status(400).json({ error: 'Please type or speak your reply for the scenario.' });
    }

    const twistInstruction = unexpectedMode
      ? 'UNEXPECTED SITUATION MODE IS ON: Introduce one realistic, polite complication or sudden change relevant to this scenario (for example, an item is unavailable, a platform changed, a form needs extra detail, or a schedule shifted) and ask the learner to respond.'
      : 'Keep the conversation natural and realistic for this situation.';

    const systemInstruction = `You are playing the role of "${roleLabel}" (personality style: "${personality}") in a real-life English practice scenario: "${scenario}".
Learner level: ${level}. Coaching explanation language: ${language}.
${twistInstruction}
Stay natural and concise in character (2-3 sentences max), then give a quick helpful English coaching note, grammar explanation, polite upgrade phrase, and a short tip in ${language}. Return valid JSON only.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: buildConversationInput(req.body?.history, message),
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            characterReply: { type: 'string' },
            feedback: { type: 'string' },
            betterPhrase: { type: 'string' },
            nativeTip: { type: 'string' },
            unexpectedTwist: { type: 'string' },
            fluencyScore: { type: 'integer' },
          },
          required: ['characterReply', 'feedback', 'betterPhrase', 'nativeTip', 'unexpectedTwist', 'fluencyScore'],
        },
      },
    });

    const parsed = safeParseJson(responseText);
    return res.json(parsed);
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 2b. End-of-session simulator evaluation
app.post('/api/ai/simulator-eval', verifyFirebaseIdToken, async (req, res) => {
  try {
    const scenario = clampString(req.body?.scenario || 'Conversation', 80);
    const level = sanitizeLevel(req.body?.level);
    const language = sanitizeLanguage(req.body?.language);
    const transcript = buildConversationInput(req.body?.history, 'Please evaluate my conversation above.');

    const systemInstruction = `You are an encouraging English coach evaluating a finished "${scenario}" practice dialogue for a ${level} learner.
Assess grammar, vocabulary, clarity, and relevance based only on what the learner actually wrote (do not claim to measure internal confidence). Provide a short encouraging note in ${language}. Return valid JSON only.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: transcript,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overallScore: { type: 'integer' },
            strengths: { type: 'array', items: { type: 'string' } },
            improvements: { type: 'array', items: { type: 'string' } },
            vocabularyLearned: { type: 'array', items: { type: 'string' } },
            summary: { type: 'string' },
            nativeSummary: { type: 'string' },
          },
          required: ['overallScore', 'strengths', 'improvements', 'vocabularyLearned', 'summary', 'nativeSummary'],
        },
      },
    });

    return res.json(safeParseJson(responseText));
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 3. AI Writing Assistant & Rubric Grader
app.post('/api/ai/writing', verifyFirebaseIdToken, async (req, res) => {
  try {
    const text = clampString(req.body?.text, 3500);
    const taskType = clampString(req.body?.taskType || 'Paragraph', 80);
    const level = sanitizeLevel(req.body?.level);
    const language = sanitizeLanguage(req.body?.language);

    if (text.length < 10) {
      return res.status(400).json({ error: 'Please write at least a short sentence (10+ characters) to evaluate.' });
    }

    const systemInstruction = `You are an expert English writing coach evaluating a "${taskType}" written by a ${level} learner.
Give clear, encouraging feedback with a corrected/upgraded version, specific grammar fixes, better alternative phrasings, one concrete recommended practice step, and an explanation in ${language}. Return valid JSON only. Scores are 0-100 integers.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Task type: ${taskType}\nLearner submission:\n${text}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            overallScore: { type: 'integer' },
            grammarScore: { type: 'integer' },
            vocabularyScore: { type: 'integer' },
            sentenceStructureScore: { type: 'integer' },
            clarityScore: { type: 'integer' },
            relevanceScore: { type: 'integer' },
            organizationScore: { type: 'integer' },
            correctedText: { type: 'string' },
            summary: { type: 'string' },
            nativeExplanation: { type: 'string' },
            betterAlternatives: { type: 'array', items: { type: 'string' } },
            recommendedPractice: { type: 'string' },
            corrections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  original: { type: 'string' },
                  suggested: { type: 'string' },
                  reason: { type: 'string' },
                },
                required: ['original', 'suggested', 'reason'],
              },
            },
          },
          required: [
            'overallScore',
            'grammarScore',
            'vocabularyScore',
            'sentenceStructureScore',
            'clarityScore',
            'relevanceScore',
            'organizationScore',
            'correctedText',
            'summary',
            'nativeExplanation',
            'betterAlternatives',
            'recommendedPractice',
            'corrections',
          ],
        },
      },
    });

    const parsed = safeParseJson(responseText);
    return res.json(parsed);
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 4. Pronunciation & Fluency Coach
app.post('/api/ai/pronunciation', verifyFirebaseIdToken, async (req, res) => {
  try {
    const targetPhrase = clampString(req.body?.targetPhrase, 500);
    const spokenText = clampString(req.body?.spokenText, 800);
    const language = sanitizeLanguage(req.body?.language);

    if (!targetPhrase || !spokenText) {
      return res.status(400).json({ error: 'Both a target sentence and your spoken transcript are required.' });
    }

    const systemInstruction = `You are a supportive English pronunciation and fluency coach.
Compare the target sentence with the learner's captured speech transcript.
CRITICAL HONESTY RULE: Do NOT invent acoustic, phoneme, or pitch scores—only analyze the words and phrasing present in the transcript.
Identify skipped, substituted, or reordered words, give clear syllable stress and intonation guidance, give a helpful fluency observation based on the wording, and provide a short tip in ${language}. Return valid JSON only.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Target: "${targetPhrase}"\nLearner transcript: "${spokenText}"`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            stressTip: { type: 'string' },
            fluencyObservation: { type: 'string' },
            feedback: { type: 'string' },
            nativeTip: { type: 'string' },
            wordsToPractice: { type: 'array', items: { type: 'string' } },
          },
          required: ['stressTip', 'fluencyObservation', 'feedback', 'nativeTip', 'wordsToPractice'],
        },
      },
    });

    const parsed = safeParseJson(responseText);
    return res.json(parsed);
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 5. Group Discussion & Debate Arena Coach (Partner + Moderator + Argument Evaluation)
app.post('/api/ai/debate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const topic = clampString(req.body?.topic, 220);
    const stance = clampString(req.body?.stance || 'For', 40);
    const argument = clampString(req.body?.argument, 1500);
    const language = sanitizeLanguage(req.body?.language);
    const stageLabel = clampString(req.body?.stageLabel || 'Intermediate', 60);
    const historyInput = buildConversationInput(req.body?.history, argument);

    if (!topic || !argument) {
      return res.status(400).json({ error: 'Please select a topic and share your argument.' });
    }

    const systemInstruction = `You are moderating AND debating in a structured student debate on: "${topic}" (stage: ${stageLabel}).
The learner argued "${stance}".
Return strictly valid JSON with EXACTLY these keys:
- "panelCounterpoint": string (respectful opposing argument from AI Debate Partner, 2-3 sentences)
- "moderatorSummary": string (neutral moderator feedback on clarity/reasoning/balance, 1-2 sentences)
- "clarityScore": integer 0-100
- "strengthNote": string (one specific strength)
- "communicationFeedback": string (actionable note on tone, structure, or persuasion)
- "upgradePhrase": string (one stronger debate transition phrase)
- "vocabularyUpgrades": array of 3 topic-appropriate strings
- "nativeTip": string (concise coaching tip in ${language})`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: historyInput,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
      },
      thinkingLevel: 'minimal',
    });

    const parsed = safeParseJson(responseText);
    return res.json(parsed);
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 6. AI StoryWorld Interactive Adventure (Age-matched, Vocab, Comprehension & Summary Prompt)
app.post('/api/ai/storyworld', verifyFirebaseIdToken, async (req, res) => {
  try {
    const theme = clampString(req.body?.theme || 'Mystery at the Heritage Railway Station', 120);
    const playerChoice = clampString(req.body?.playerChoice, 600);
    const level = sanitizeLevel(req.body?.level);
    const stageLabel = clampString(req.body?.stageLabel || level, 60);
    const ageGroup = clampString(req.body?.ageGroup || 'Learners', 40);
    const language = sanitizeLanguage(req.body?.language);

    const systemInstruction = `You are narrating an interactive, age-appropriate English reading story ("${theme}") for a ${stageLabel} (${ageGroup}) learner at ${level} reading level.
Write 4-5 vivid, engaging sentences continuing the scene.
Also provide:
- featuredWord, wordMeaning, synonym, wordExample (a useful vocabulary word from the scene)
- nativeGlossary (concise explanation in ${language})
- comprehensionQuestion, comprehensionOptions (4 distinct choices), comprehensionAnswerIndex (0-3)
- storySummaryPrompt (1 short prompt inviting the learner to summarize this scene in 1-2 sentences)
- choices (exactly 3 exciting next plot choices)
Return valid JSON only.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: buildConversationInput(req.body?.history, playerChoice || 'Start the story.'),
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            sceneTitle: { type: 'string' },
            narration: { type: 'string' },
            featuredWord: { type: 'string' },
            wordMeaning: { type: 'string' },
            synonym: { type: 'string' },
            wordExample: { type: 'string' },
            nativeGlossary: { type: 'string' },
            comprehensionQuestion: { type: 'string' },
            comprehensionOptions: { type: 'array', items: { type: 'string' } },
            comprehensionAnswerIndex: { type: 'integer' },
            storySummaryPrompt: { type: 'string' },
            choices: { type: 'array', items: { type: 'string' } },
          },
          required: [
            'sceneTitle',
            'narration',
            'featuredWord',
            'wordMeaning',
            'synonym',
            'wordExample',
            'nativeGlossary',
            'comprehensionQuestion',
            'comprehensionOptions',
            'comprehensionAnswerIndex',
            'storySummaryPrompt',
            'choices',
          ],
        },
      },
    });

    const parsed = safeParseJson(responseText);
    return res.json(parsed);
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 6b. Dynamic AI StoryWorld: Full Multi-Scene Story Generation (LSRW_GEMINI_API_KEY)
app.post('/api/ai/storyworld/generate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const result = await generateFullStory(req.body || {});
    return res.json(result);
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
    return res.status(status).json({
      error: sanitizeErrorMessage(err?.message || 'Could not generate story right now.'),
      code: err?.code || 'STORY_GENERATE_FAILED',
    });
  }
});

// 6c. Dynamic AI StoryWorld: Scene or Cover Illustration Generation (owner-cached, no stock fallback)
app.post('/api/ai/storyworld/image', verifyFirebaseIdToken, async (req, res) => {
  try {
    const story = req.body?.story || {};
    const storyId = clampString(req.body?.storyId || story.id || '', 80);
    const assetId = clampString(req.body?.assetId || (req.body?.isCover ? 'cover' : 'scene-1'), 80);
    const isCover = Boolean(req.body?.isCover);
    const forceRegenerate = Boolean(req.body?.forceRegenerate);
    const scene = req.body?.scene && typeof req.body.scene === 'object' ? req.body.scene : null;

    const result = await generateAndCacheStoryImage({
      uid: req.authUser.uid,
      storyId,
      assetId,
      story,
      scene,
      isCover,
      forceRegenerate,
      isGuest: Boolean(req.authUser?.isGuest),
    });
    return res.json(result);
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 502;
    return res.status(status).json({
      error: sanitizeErrorMessage(err?.message || 'Could not generate illustration right now.'),
      code: err?.code || 'STORY_IMAGE_FAILED',
      paidKeyRequired: Boolean(err?.paidKeyRequired),
    });
  }
});

// 6d. Dynamic AI StoryWorld: Authenticated Cached Illustration Retrieval (strictly owner-scoped)
app.get('/api/ai/storyworld/images/:storyId/:assetId', verifyFirebaseIdToken, (req, res) => {
  const cached = findCachedStoryImage({
    uid: req.authUser.uid,
    storyId: req.params.storyId,
    assetId: req.params.assetId,
    isGuest: Boolean(req.authUser?.isGuest),
  });
  if (!cached) {
    return res.status(404).json({ error: 'Illustration not found in cache.', code: 'STORY_IMAGE_NOT_FOUND' });
  }
  res.setHeader('Content-Type', cached.mimeType);
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (cached.mimeType === 'image/svg+xml') {
    res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  }
  if (cached.inMemory && cached.buffer) {
    return res.send(cached.buffer);
  }
  return res.sendFile(cached.filePath);
});

// 6e. Dynamic AI StoryWorld: Delete Owner Cached Assets
app.delete('/api/ai/storyworld/assets/:storyId', verifyFirebaseIdToken, (req, res) => {
  const deleted = deleteCachedStoryAssets({
    uid: req.authUser.uid,
    storyId: req.params.storyId,
    isGuest: Boolean(req.authUser?.isGuest),
  });
  return res.json({ ok: true, deleted });
});

// 6f. Dynamic AI StoryWorld: Personalized Reading Summary & Comprehension Feedback
app.post('/api/ai/storyworld/summary-feedback', verifyFirebaseIdToken, async (req, res) => {
  try {
    const feedback = await generateStorySummaryFeedback({
      storyTitle: clampString(req.body?.storyTitle, 140),
      storySummary: clampString(req.body?.storySummary, 800),
      userSummary: clampString(req.body?.userSummary, 1000),
      comprehensionScore: req.body?.comprehensionScore,
      missedQuestions: Array.isArray(req.body?.missedQuestions) ? req.body.missedQuestions : [],
      level: sanitizeLevel(req.body?.level),
      ageGroup: clampString(req.body?.ageGroup || '11–14 years', 40),
      language: sanitizeLanguage(req.body?.language),
    });
    return res.json(feedback);
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 500;
    return res.status(status).json({
      error: sanitizeErrorMessage(err?.message || 'Could not generate reading feedback right now.'),
      code: err?.code || 'STORY_FEEDBACK_FAILED',
    });
  }
});

// 7. Real Audio Speech-to-Text Transcription (Gemini 3.5 Transcribe, no raw audio stored)
app.post('/api/ai/transcribe', verifyFirebaseIdToken, async (req, res) => {
  try {
    const audioAi = getAudioGeminiClient();
    if (!audioAi) {
      return res.status(503).json({
        error: 'Speech recognition is not configured yet. Please set GEMINI_API_KEY in server secrets.',
      });
    }

    const rawBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
    const cleanBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop().trim() : rawBase64;
    if (!cleanBase64 || cleanBase64.length < 100) {
      return res.status(400).json({ error: 'The recording appears empty or too short. Please hold the mic a little longer and speak clearly.' });
    }
    if (cleanBase64.length > 10_500_000) {
      return res.status(413).json({ error: 'Audio clip is too large (max ~7.5 MB). Please record a shorter message (under 60 seconds).' });
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
      return res.status(400).json({ error: 'Invalid audio encoding received. Please try recording again.' });
    }

    const mimeType = normalizeAudioMimeType(req.body?.mimeType);
    if (!ALLOWED_AUDIO_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({
        error: `Unsupported audio format (${mimeType || 'unknown'}). Please switch to text input or use a modern browser.`,
      });
    }

    const languageHint = sanitizeLanguage(req.body?.language);
    const interaction = await audioAi.interactions.create({
      model: GEMINI_TRANSCRIBE_MODEL,
      input: [
        {
          type: 'audio',
          data: cleanBase64,
          mime_type: mimeType,
        },
        {
          type: 'text',
          text: `Transcribe this spoken audio accurately. The learner is practicing English (native language context: ${languageHint}). Return ONLY the exact spoken words with natural punctuation — do NOT correct grammar mistakes because we want to coach the learner on their actual speech. If the recording contains only silence or noise, return an empty string.`,
        },
      ],
      store: false,
    });

    const transcript = clampString(interaction.output_text || '', 2000);
    if (!transcript) {
      return res.status(422).json({
        error: 'We could not detect clear speech in that recording. Try speaking closer to the microphone or use text input.',
      });
    }

    return res.json({
      transcript,
      mimeType,
      provider: GEMINI_TRANSCRIBE_MODEL,
      audioStored: false,
    });
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 8. AI Spoken Response Synthesis (Gemini 3.8 Flash Lite TTS, returns WAV audio)
app.post('/api/ai/tts', verifyFirebaseIdToken, async (req, res) => {
  try {
    const audioAi = getAudioGeminiClient();
    if (!audioAi) {
      return res.status(503).json({
        error: 'Server text-to-speech is not configured yet. Falling back to browser voice.',
      });
    }

    const text = clampString(req.body?.text, 1200);
    if (!text) {
      return res.status(400).json({ error: 'Text is required to generate speech.' });
    }
    const voice = sanitizeTtsVoice(req.body?.voice);
    const style = clampString(
      req.body?.style || 'Warm, clear, encouraging English tutor speaking at a comfortable learner pace',
      160
    );

    const interaction = await audioAi.interactions.create({
      model: GEMINI_TTS_MODEL,
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style,
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice,
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      return res.status(502).json({ error: 'Speech synthesis returned empty audio.' });
    }

    return res.json({
      audioBase64: audio.data,
      mimeType: 'audio/wav',
      voice,
      provider: GEMINI_TTS_MODEL,
    });
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 9. Multi-Turn Live Voice Conversation & Structured Feedback
app.post('/api/ai/voice-turn', verifyFirebaseIdToken, async (req, res) => {
  try {
    const message = clampString(req.body?.message, 1500);
    if (!message) {
      return res.status(400).json({ error: 'Please speak or type a message to continue the conversation.' });
    }

    const language = sanitizeLanguage(req.body?.language);
    const level = sanitizeLevel(req.body?.level);
    const topic = clampString(req.body?.topic || 'Everyday Conversation', 80);
    const explainNative = req.body?.explainInMyLanguage !== false;
    const inputMode = req.body?.inputMode === 'voice' ? 'voice' : 'text';

    // Preserve up to 16 turns so the tutor maintains natural continuity and avoids repeating questions
    const safeHistory = Array.isArray(req.body?.history) ? req.body.history.slice(-16) : [];
    const transcriptHistory = safeHistory
      .map((m) => {
        const role = m?.role === 'assistant' ? 'Tutor' : 'Learner';
        const content = clampString(m?.content || '', 600);
        return content ? `${role}: ${content}` : '';
      })
      .filter(Boolean)
      .join('\n');
    const promptInput = transcriptHistory
      ? `Conversation so far:\n${transcriptHistory}\n\nLearner just said: ${message}`
      : `Learner just started with: ${message}`;

    const systemInstruction = `You are Maya, a warm, natural, encouraging English conversation tutor on SpeakSphere AI.
Learner proficiency level: ${level}. Conversation topic: ${topic}.
Explanation language: ${explainNative ? language : 'English'}.
Rules for natural live voice conversation:
1. Remember the conversation so far and build on what the learner just said. NEVER repeat a question you already asked.
2. Keep "reply" concise, warm, and natural to be spoken aloud (2-4 short sentences): acknowledge what the learner meant, gently model one correction if there was a clear mistake (do not nitpick minor conversational style), and end with one fresh, relevant follow-up question.
3. Fill "correctedSentence" only if the learner made a genuine grammar or phrasing mistake; otherwise return an empty string "".
4. Write "explanation" in ${explainNative ? language : 'English'} clearly explaining why the correction sounds better (or praising a specific strength if no mistake).
5. Offer a "naturalAlternative" showing how a fluent speaker would naturally say the same idea.
6. Include 1-2 short, practical "vocabularySuggestions" tailored to ${level}.
7. For "pronunciationNote": be strictly honest — you only see a text transcript (not acoustic phonemes), so NEVER fabricate a pronunciation score or claim you heard specific vowel/consonant acoustics. Give a short, practical speaking tip based on word choice, rhythm, or tricky words in the sentence, and clearly note that phoneme-level scoring requires a dedicated acoustic engine.
8. Return strictly valid JSON matching the schema.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: promptInput,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: { type: 'string' },
            hasMistake: { type: 'boolean' },
            correctedSentence: { type: 'string' },
            explanation: { type: 'string' },
            naturalAlternative: { type: 'string' },
            vocabularySuggestions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string' },
                  meaning: { type: 'string' },
                  example: { type: 'string' },
                },
                required: ['word', 'meaning', 'example'],
              },
            },
            mistakeCategory: { type: 'string' },
            followUpQuestion: { type: 'string' },
            encouragement: { type: 'string' },
            pronunciationNote: { type: 'string' },
          },
          required: [
            'reply',
            'hasMistake',
            'correctedSentence',
            'explanation',
            'naturalAlternative',
            'vocabularySuggestions',
            'mistakeCategory',
            'followUpQuestion',
            'encouragement',
            'pronunciationNote',
          ],
        },
      },
    });

    const parsed = safeParseJson(responseText);
    const active = getActiveTextProvider();
    return res.json({
      ...parsed,
      originalTranscript: message,
      inputMode,
      pronunciationAnalysisSupported: false,
      transcriptSource: inputMode === 'voice' ? GEMINI_TRANSCRIBE_MODEL : 'text',
      provider: active.provider,
      model: active.model,
    });
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 10. Personalized Dynamic Question Generation Engine
app.post('/api/ai/questions/generate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const stageId = clampString(req.body?.stageId || 'classes-6-8', 48);
    const stageLabel = clampString(req.body?.stageLabel || 'Classes 6–8', 80);
    const ageGroup = clampString(req.body?.ageGroup || '11–14 years', 40);
    const programme = clampString(req.body?.programme || 'Middle School', 80);
    const dateKey = clampString(req.body?.dateKey || new Date().toISOString().slice(0, 10), 16);
    const difficultyMode = clampString(req.body?.difficultyMode || 'adaptive', 24);
    const studentSeed = clampString(req.body?.studentSeed || req.authUser.uid.slice(0, 8), 32);
    const count = Math.max(4, Math.min(10, Number(req.body?.count) || 6));

    const skillProfile = req.body?.skillProfile && typeof req.body.skillProfile === 'object' ? req.body.skillProfile : {};
    const requestedSlots = Array.isArray(req.body?.requestedSlots) ? req.body.requestedSlots.slice(0, 10) : [];
    const recentMistakes = Array.isArray(req.body?.recentMistakes)
      ? req.body.recentMistakes.map((m) => clampString(String(m || ''), 120)).filter(Boolean).slice(0, 6)
      : [];
    const learningGoals = Array.isArray(req.body?.learningGoals)
      ? req.body.learningGoals.map((g) => clampString(String(g || ''), 100)).filter(Boolean).slice(0, 5)
      : [];
    const avoidFingerprints = Array.isArray(req.body?.avoidFingerprints)
      ? req.body.avoidFingerprints.map((f) => clampString(String(f || ''), 160)).filter(Boolean).slice(-40)
      : [];

    const slotText = requestedSlots
      .map(
        (s, idx) =>
          `${idx + 1}. skill="${clampString(s?.skill, 20)}", type="${clampString(s?.type, 40)}", difficulty="${clampString(s?.difficulty, 20)}", learnerLevel="${clampString(s?.level, 32)}"`
      )
      .join('\n');

    const systemInstruction = `You are the SpeakSphere AI Curriculum & Dynamic Question Engine.
Create genuinely fresh, individualized English learning questions tailored to ONE specific learner — never reuse generic textbook templates.
Student personalization context:
- Unique personalization seed: ${studentSeed} (vary contexts, characters, settings, and scenarios based on this seed so two learners in the same class receive DISTINCT questions!)
- Date: ${dateKey}
- Educational stage / class: ${stageLabel} (${programme}, Age group: ${ageGroup})
- Difficulty mode: ${difficultyMode}
- Separate LSRW scores: Listening ${Number(skillProfile.listeningScore ?? 45)}%, Speaking ${Number(skillProfile.speakingScore ?? 45)}%, Reading ${Number(skillProfile.readingScore ?? 45)}%, Writing ${Number(skillProfile.writingScore ?? 45)}%
- Recent recurring mistakes to reinforce: ${recentMistakes.length > 0 ? recentMistakes.join('; ') : 'None recorded yet — build broad foundational accuracy'}
- Learning goals: ${learningGoals.length > 0 ? learningGoals.join(', ') : 'Everyday real-life English fluency'}
- Previously seen question fingerprints to AVOID repeating: ${avoidFingerprints.length > 0 ? avoidFingerprints.slice(-18).join(' | ') : 'None'}

Strict quality rules:
1. Generate EXACTLY ${requestedSlots.length || count} questions matching the exact requested skill, type, and difficulty slot list.
2. Match vocabulary, context, and maturity accurately to ${stageLabel} (${ageGroup}):
   - Classes 1–2: very simple words, short sentences, phonics/colors/animals/school objects.
   - Classes 3–5: friendly stories, daily routines, basic tenses, short dialogues.
   - Classes 6–8: science/nature/campus life, paragraphs, connectors, practical scenarios.
   - Classes 9–10: exam-ready comprehension, opinions, formal requests, nuanced grammar.
   - Classes 11–12 / Intermediate: analytical reading, structured arguments, seminar speaking.
   - Undergraduate / Engineering: technical clarity, lab/project reports, presentations, teamwork.
   - Postgraduate / Graduate foundation / Job seekers: research synthesis, debates, HR/behavioral interviews, cover emails.
   - Workplace English: executive summaries, client emails, meeting updates, diplomacy.
3. For "mcq" questions, include 4 plausible distinct options and the exact 0-based "correctOptionIndex".
4. For "reading_comprehension" or "listening_comprehension", include a concise, rich, original passage/audio script in "context" (3–6 sentences matching the stage level). For "real_life_scenario" or "conversation", include the setting/role in "context". For other types, "context" may be "" or a short helpful clue.
5. Every question object MUST include exact JSON keys:
   - "id" (unique string)
   - "skill" ("listening" | "speaking" | "reading" | "writing")
   - "type" ("mcq" | "short_answer" | "sentence_construction" | "grammar" | "vocabulary" | "listening_comprehension" | "speaking_prompt" | "reading_comprehension" | "writing_task" | "conversation" | "real_life_scenario" | "critical_thinking")
   - "topic" (string)
   - "difficulty" ("easy" | "medium" | "difficult")
   - "classLabel" (string)
   - "question" (string)
   - "context" (string)
   - "options" (array of 4 strings for mcq, else [])
   - "correctOptionIndex" (integer 0-3 for mcq, else -1)
   - "learningObjective" (string)
   - "evaluationCriteria" (string)
   - "expectedAnswerGuidance" (string)
   - "estimatedMinutes" (integer 2-15)
6. Output strictly valid JSON of the form {"questions": [...]}.`;

    const promptInput = `Generate ${requestedSlots.length || count} personalized questions for seed "${studentSeed}" on ${dateKey} following these exact slots:\n${slotText || `Cover all 4 LSRW skills across ${count} varied question types.`}`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: promptInput,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
      },
      thinkingLevel: 'minimal',
    });

    let parsed;
    try {
      parsed = safeParseJson(responseText);
    } catch {
      return res.status(502).json({
        error: 'The AI service returned an unreadable response while creating questions. Please tap Retry.',
        code: 'GEMINI_INVALID_JSON',
      });
    }
    const rawList = Array.isArray(parsed?.questions) ? parsed.questions : [];
    const mapped = rawList
      .map((q, idx) =>
        validateGeneratedQuestion(
          {
            ...q,
            id: `${dateKey.replace(/-/g, '')}_${studentSeed.slice(0, 6)}_${idx + 1}_${Math.random().toString(36).slice(2, 5)}`,
            classLabel: q?.classLabel || stageLabel,
            learningObjective: q?.learningObjective || `Build ${q?.skill || 'English'} proficiency for ${stageLabel}.`,
            evaluationCriteria: q?.evaluationCriteria || 'Accuracy, clarity, grammar, and relevance.',
            expectedAnswerGuidance: q?.expectedAnswerGuidance || 'Any clear, accurate response matching the prompt.',
          },
          { stageLabel, stageId, index: idx }
        )
      )
      .filter(Boolean);

    const validated = deduplicateQuestions(mapped, avoidFingerprints);

    if (validated.length === 0) {
      return res.status(502).json({
        error: 'The AI question engine could not produce a valid unique set right now. Please tap Retry to generate again.',
      });
    }

    return res.json({
      questions: validated,
      provider: getActiveTextProvider().model || 'gemini-3.5-flash-lite',
      dateKey,
      stageId,
      stageLabel,
      difficultyMode,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 11. Flexible AI Answer Evaluation + Follow-Up Question Generator
app.post('/api/ai/questions/evaluate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const questionObj = req.body?.question;
    const userAnswer = clampString(req.body?.userAnswer, 2000);
    const language = sanitizeLanguage(req.body?.language);
    const explainNative = req.body?.explainInMyLanguage !== false;
    const skillLevel = sanitizeLevel(req.body?.skillLevel);
    const stageLabel = clampString(req.body?.stageLabel || 'Learner', 80);

    const questionText = clampString(questionObj?.question || questionObj?.prompt, 700);
    const contextText = clampString(questionObj?.context || questionObj?.passage, 1000);
    const questionType = clampString(questionObj?.type || questionObj?.questionType || questionObj?.skill, 40);
    const answerGuidance = clampString(questionObj?.expectedAnswerGuidance || questionObj?.sampleAnswer, 380);
    const learningObjective = clampString(
      questionObj?.learningObjective || (questionObj?.topic ? `Demonstrate ${clampString(questionObj.skill, 24)} skill on "${clampString(questionObj.topic, 80)}".` : ''),
      260
    );
    const evaluationCriteria = clampString(
      questionObj?.evaluationCriteria || 'Accuracy, clarity, grammar, and relevance to the prompt.',
      300
    );

    if (!questionObj || !questionText) {
      return res.status(400).json({ error: 'Question details are required for evaluation.' });
    }
    if (!userAnswer) {
      return res.status(400).json({ error: 'Please enter or speak your answer before submitting.' });
    }

    const systemInstruction = `You are an encouraging, fair English evaluator on SpeakSphere AI grading a ${stageLabel} learner (${skillLevel} level).
CRITICAL GRADING RULE: Accept ANY grammatically correct, meaningful answer that satisfies the learning objective — do NOT require exact wording matching expectedAnswerGuidance!
For multiple-choice questions, verify correctness against the question and context.
Respond strictly in JSON matching the schema.
- score: 0-100 integer reflecting accuracy, grammar, clarity, and relevance to the evaluation criteria.
- isCorrect: true when score >= 70.
- verdict: "Strong" (85-100), "Good" (70-84), or "Needs Practice" (0-69).
- feedback: encouraging, specific explanation in clear English.
- nativeExplanation: concise helpful explanation in ${explainNative ? language : 'English'}.
- correctedAnswer: improved phrasing if the learner made a mistake; otherwise "".
- alternativeValidAnswers: 1-2 short alternative grammatically correct ways to answer.
- mistakeCategory: short label like "Verb Tense", "Preposition", "Comprehension", "Vocabulary", or "None".
- followUpQuestion: ONE meaningful, fresh follow-up question directly tied to what the learner actually wrote.
- strengthNote: one specific thing the learner did well.`;

    const inputText = [
      `Skill: ${clampString(questionObj.skill, 24)} | Type: ${questionType} | Difficulty: ${clampString(questionObj.difficulty || 'medium', 20)}`,
      contextText ? `Context/Passage: ${contextText}` : '',
      `Question: ${questionText}`,
      Array.isArray(questionObj.options) && questionObj.options.length > 0
        ? `Options: ${questionObj.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${clampString(o, 180)}`).join(' | ')}`
        : '',
      learningObjective ? `Learning Objective: ${learningObjective}` : '',
      evaluationCriteria ? `Evaluation Criteria: ${evaluationCriteria}` : '',
      answerGuidance ? `Expected Answer Guidance: ${answerGuidance}` : '',
      `Learner's Answer: ${userAnswer}`,
    ]
      .filter(Boolean)
      .join('\n');

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: inputText,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            score: { type: 'integer' },
            isCorrect: { type: 'boolean' },
            verdict: { type: 'string', enum: ['Strong', 'Good', 'Needs Practice'] },
            feedback: { type: 'string' },
            nativeExplanation: { type: 'string' },
            correctedAnswer: { type: 'string' },
            alternativeValidAnswers: { type: 'array', items: { type: 'string' } },
            mistakeCategory: { type: 'string' },
            followUpQuestion: { type: 'string' },
            strengthNote: { type: 'string' },
          },
          required: [
            'score',
            'isCorrect',
            'verdict',
            'feedback',
            'nativeExplanation',
            'correctedAnswer',
            'alternativeValidAnswers',
            'mistakeCategory',
            'followUpQuestion',
            'strengthNote',
          ],
        },
      },
      thinkingLevel: 'minimal',
    });

    let parsed;
    try {
      parsed = safeParseJson(responseText);
    } catch {
      return res.status(502).json({
        error: 'The AI service returned an unreadable evaluation response. Please tap Retry.',
        code: 'GEMINI_INVALID_JSON',
      });
    }
    const safeScore = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
    return res.json({
      ...parsed,
      score: safeScore,
      isCorrect: safeScore >= 70,
      verdict: safeScore >= 85 ? 'Strong' : safeScore >= 70 ? 'Good' : 'Needs Practice',
    });
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 12. Phase 5: Personalized Balanced AI Daily Missions Generator
app.post('/api/ai/missions/generate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const uid = req.authUser?.uid || 'learner';
    const dateKey = clampString(req.body?.dateKey || new Date().toISOString().slice(0, 10), 16);
    const stageLabel = clampString(req.body?.stageLabel || 'Classes 9–10', 60);
    const ageGroup = clampString(req.body?.ageGroup || 'Learners', 40);
    const programme = clampString(req.body?.programme || 'General English', 80);
    const skillProfile = req.body?.skillProfile && typeof req.body.skillProfile === 'object' ? req.body.skillProfile : {};
    const goals = Array.isArray(req.body?.learningGoals) ? req.body.learningGoals.slice(0, 5).map((g) => clampString(g, 60)) : [];
    const recentMistakes = Array.isArray(req.body?.recentMistakes) ? req.body.recentMistakes.slice(0, 5).map((m) => clampString(m, 140)) : [];
    const completedTitles = Array.isArray(req.body?.completedTitles) ? req.body.completedTitles.slice(0, 15).map((t) => clampString(t, 80)) : [];
    const variationNonce = clampString(req.body?.variationNonce || '', 40);
    const seed = computeSeed(`${uid}|${dateKey}|${stageLabel}|missions|${variationNonce}`);

    const systemInstruction = `You are SpeakSphere AI generating EXACTLY 4 fresh, personalized Daily Missions — ONE for listening, ONE for speaking, ONE for reading, and ONE for writing.
Learner Stage: ${stageLabel} (${ageGroup}, ${programme}).
Proficiency: L=${sanitizeLevel(skillProfile.listeningLevel)} (${Number(skillProfile.listeningScore) || 0}%), S=${sanitizeLevel(skillProfile.speakingLevel)} (${Number(skillProfile.speakingScore) || 0}%), R=${sanitizeLevel(skillProfile.readingLevel)} (${Number(skillProfile.readingScore) || 0}%), W=${sanitizeLevel(skillProfile.writingLevel)} (${Number(skillProfile.writingScore) || 0}%).
Personalization Seed: ${seed} (ensure different learners in the same class receive distinct scenarios, themes, and topics!).
Learning Goals: ${goals.length ? goals.join(', ') : 'Balanced everyday fluency'}.
Recent Mistakes to reinforce naturally: ${recentMistakes.length ? recentMistakes.join(' | ') : 'None logged yet'}.
Avoid repeating these completed mission titles: ${completedTitles.length ? completedTitles.join('; ') : 'None'}.
NEVER use generic cliché titles like "Introduce yourself", "Describe your classroom", "Explain your favourite subject", or "Talk about your daily routine".
For the listening mission include a short realistic "passage" (3-4 sentences) to be played aloud via audio.
For the reading mission include a short engaging "passage" (4-5 sentences) matched to ${stageLabel}.
Every mission object in the JSON array "missions" MUST include exact keys:
- "title" (string)
- "description" (string)
- "skill" ("listening" | "speaking" | "reading" | "writing")
- "difficulty" ("easy" | "medium" | "difficult")
- "instructions" (string)
- "prompt" (string — the exact question/task the student answers)
- "passage" (string — required 3-5 sentences for listening/reading, "" for speaking/writing)
- "estimatedMinutes" (integer 3-15)
- "xpReward" (integer 35-80)
- "sampleHint" (string)
Return strictly valid JSON of the form {"missions": [...]}.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Generate 4 unique daily English missions for seed ${seed} on ${dateKey}.`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
      },
      thinkingLevel: 'minimal',
    });

    let parsed;
    try {
      parsed = safeParseJson(responseText);
    } catch {
      return res.status(502).json({
        error: 'The AI service returned an unreadable response while building daily missions. Please tap Retry.',
        code: 'GEMINI_INVALID_JSON',
      });
    }

    const missions = normalizeDailyMissions(parsed?.missions, { dateKey, seed });
    if (missions.length === 0) {
      return res.status(502).json({ error: 'Gemini did not return valid daily missions. Please tap Retry.' });
    }
    return res.json({ missions, seed, provider: getActiveTextProvider().model || 'gemini-3.5-flash-lite' });
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 13. Phase 5: Dynamic Roleplay Scenario Generator
app.post('/api/ai/simulator/scenario', verifyFirebaseIdToken, async (req, res) => {
  try {
    const stageLabel = clampString(req.body?.stageLabel || 'Undergraduate', 60);
    const level = sanitizeLevel(req.body?.level);
    const focusType = clampString(req.body?.focusType || 'real-life situation', 60);
    const goals = Array.isArray(req.body?.learningGoals) ? req.body.learningGoals.slice(0, 4).join(', ') : 'Confident speaking';

    const systemInstruction = `Generate ONE fresh, realistic English roleplay scenario for a ${stageLabel} learner at ${level} level focusing on: "${focusType}" (goals: ${goals}).
Pick a vivid setting (workplace meeting, customer service, interview, travel issue, clinic, campus, etc.) and an authentic AI character. Return valid JSON only.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Create a unique ${focusType} roleplay scenario (nonce ${Date.now()}).`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            label: { type: 'string' },
            role: { type: 'string' },
            setting: { type: 'string' },
            objective: { type: 'string' },
            personality: { type: 'string' },
            opener: { type: 'string' },
          },
          required: ['id', 'label', 'role', 'setting', 'objective', 'personality', 'opener'],
        },
      },
      thinkingLevel: 'minimal',
    });

    return res.json(safeParseJson(responseText));
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 14. Phase 5: Personalized Vocabulary Deck Generator
app.post('/api/ai/vocabulary/generate', verifyFirebaseIdToken, async (req, res) => {
  try {
    const stageLabel = clampString(req.body?.stageLabel || 'Classes 9–10', 60);
    const level = sanitizeLevel(req.body?.level);
    const theme = clampString(req.body?.theme || 'Everyday Academic & Career Communication', 100);
    const existingWords = Array.isArray(req.body?.existingWords) ? req.body.existingWords.slice(0, 40).join(', ') : '';
    const recentMistakes = Array.isArray(req.body?.recentMistakes) ? req.body.recentMistakes.slice(0, 4).join('; ') : '';

    const systemInstruction = `You are a vocabulary coach creating 4 useful, level-appropriate English words for a ${stageLabel} learner (${level} reading level) on theme: "${theme}".
Avoid repeating these saved words: ${existingWords || 'None'}.
Learner mistakes context: ${recentMistakes || 'None'}.
For each word return: word, meaning (clear simple definition), pronunciation (easy phonetic respelling like "ar-TIK-yoo-layt"), synonyms (array of 2-3), antonyms (array of 1-2), and example (natural realistic sentence). Return valid JSON only.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Generate 4 fresh vocabulary cards for theme "${theme}" (nonce ${Date.now()}).`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            words: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string' },
                  meaning: { type: 'string' },
                  pronunciation: { type: 'string' },
                  synonyms: { type: 'array', items: { type: 'string' } },
                  antonyms: { type: 'array', items: { type: 'string' } },
                  example: { type: 'string' },
                },
                required: ['word', 'meaning', 'pronunciation', 'synonyms', 'antonyms', 'example'],
              },
            },
          },
          required: ['words'],
        },
      },
      thinkingLevel: 'minimal',
    });

    return res.json(safeParseJson(responseText));
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 15. Phase 5: StoryWorld Summary Feedback
app.post('/api/ai/storyworld/feedback', verifyFirebaseIdToken, async (req, res) => {
  try {
    const narration = clampString(req.body?.narration, 1400);
    const summary = clampString(req.body?.summary, 800);
    const level = sanitizeLevel(req.body?.level);
    const language = sanitizeLanguage(req.body?.language);
    if (summary.length < 10) {
      return res.status(400).json({ error: 'Please write a short summary (at least 10 characters).' });
    }

    const systemInstruction = `Evaluate a ${level} learner's summary of this story scene. Be warm and constructive. Return score (0-100), feedback, improvedSummary, vocabularySuggestion, and nativeTip in ${language}. Return valid JSON only.`;
    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Scene:\n${narration}\n\nLearner summary:\n${summary}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            score: { type: 'integer' },
            feedback: { type: 'string' },
            improvedSummary: { type: 'string' },
            vocabularySuggestion: { type: 'string' },
            nativeTip: { type: 'string' },
          },
          required: ['score', 'feedback', 'improvedSummary', 'vocabularySuggestion', 'nativeTip'],
        },
      },
      thinkingLevel: 'minimal',
    });
    return res.json(safeParseJson(responseText));
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 16. Phase 5: Dynamic Debate Topic Generator
app.post('/api/ai/debate/topic', verifyFirebaseIdToken, async (req, res) => {
  try {
    const stageLabel = clampString(req.body?.stageLabel || 'Classes 9–10', 60);
    const ageGroup = clampString(req.body?.ageGroup || 'Students', 40);

    const systemInstruction = `Generate ONE fresh, respectful, age-appropriate debate topic for ${stageLabel} (${ageGroup}) students, along with a short moderator opening question and 3 helpful starter phrases. Return valid JSON only.`;
    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Generate a fresh debate topic (nonce ${Date.now()}).`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            topic: { type: 'string' },
            moderatorPrompt: { type: 'string' },
            starterPhrases: { type: 'array', items: { type: 'string' } },
          },
          required: ['topic', 'moderatorPrompt', 'starterPhrases'],
        },
      },
      thinkingLevel: 'minimal',
    });
    return res.json(safeParseJson(responseText));
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// 17. Phase 5: Targeted Mistake Exercise Generator
app.post('/api/ai/mistakes/exercise', verifyFirebaseIdToken, async (req, res) => {
  try {
    const mistakes = Array.isArray(req.body?.mistakes) ? req.body.mistakes.slice(0, 5) : [];
    const stageLabel = clampString(req.body?.stageLabel || 'Intermediate', 60);
    const language = sanitizeLanguage(req.body?.language);
    if (mistakes.length === 0) {
      return res.status(400).json({ error: 'Log at least one open mistake to generate targeted exercises.' });
    }

    const summary = mistakes
      .map((m) => `${clampString(m.category, 40)}: "${clampString(m.original, 140)}" -> "${clampString(m.corrected, 140)}"`)
      .join('\n');

    const systemInstruction = `Generate EXACTLY 3 targeted English practice exercises for a ${stageLabel} learner to fix these exact recurring mistakes. Each exercise must show a fresh sentence (not identical to the original mistake) that tests the same grammar/usage rule, with answerHint, correctedAnswer, ruleExplanation (in ${language}), and category. Return valid JSON only.`;

    const responseText = await runGeminiInteraction({
      systemInstruction,
      input: `Recurring mistakes:\n${summary}`,
      responseFormat: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            exercises: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: { type: 'string' },
                  prompt: { type: 'string' },
                  answerHint: { type: 'string' },
                  correctedAnswer: { type: 'string' },
                  ruleExplanation: { type: 'string' },
                },
                required: ['category', 'prompt', 'answerHint', 'correctedAnswer', 'ruleExplanation'],
              },
            },
          },
          required: ['exercises'],
        },
      },
      thinkingLevel: 'minimal',
    });

    return res.json(safeParseJson(responseText));
  } catch (err) {
    return handleGeminiRouteError(res, err);
  }
});

// Static/SPA + Vite integration
async function startServer() {
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer } = await import('vite');
    const enableHmr = process.env.ENABLE_VITE_HMR === 'true' && process.env.DISABLE_HMR !== 'true';
    // Vite 8 separates `server.ws` from `server.hmr` and `/@vite/client` still
    // invokes `transport.connect(...)` unconditionally, so disable both when HMR is off.
    const disableHmrClientPlugin = {
      name: 'disable-vite-hmr-client',
      enforce: 'post',
      transform(code, id) {
        const normalizedId = id.replace(/\\/g, '/');
        if (normalizedId.endsWith('/vite/dist/client/client.mjs')) {
          return code.replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* HMR WebSocket disabled */',
          );
        }
        return null;
      },
    };
    const vite = await createServer({
      plugins: enableHmr ? [] : [disableHmrClientPlugin],
      server: {
        middlewareMode: true,
        hmr: enableHmr ? { server: httpServer } : false,
        ws: enableHmr ? { server: httpServer } : false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        return res.status(404).json({ error: 'API route not found.' });
      }
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.use((err, req, res, _next) => {
    if (res.headersSent) return;
    if (err?.type === 'entity.too.large' || err?.status === 413) {
      return res.status(413).json({
        error: 'The request or audio upload is too large. Please shorten it and try again.',
        code: 'PAYLOAD_TOO_LARGE',
      });
    }
    if (err instanceof SyntaxError && err?.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: 'Invalid request format. Please refresh the page and try again.',
        code: 'INVALID_JSON',
      });
    }
    const status = err?.status >= 400 && err?.status < 600 ? err.status : 500;
    console.error('Unhandled server error:', req?.method, req?.path, status, sanitizeErrorMessage(err?.message || err));
    return res.status(status).json({
      error: status >= 500
        ? 'Something went wrong on our server. Please try again shortly.'
        : sanitizeErrorMessage(err?.message || 'Request could not be completed.'),
      code: err?.code || `HTTP_${status}`,
    });
  });

  attachLiveVoiceWebSocketServer(httpServer, { verifyIdTokenValue, allowedOrigins });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`SpeakSphere AI server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', sanitizeErrorMessage(err?.message || err));
  process.exit(1);
});
