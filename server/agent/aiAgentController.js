import express from 'express';
import {
  getAgentStatus,
  listSupportedModels,
  runAgentChat,
  generateAgentStudyPlan,
  runAgentTask,
} from './aiAgentService.js';
import { sanitizeErrorMessage } from './geminiGatewayService.js';

const RATE_WINDOW_MS = 60 * 1000;
const RATE_LIMIT_PER_USER = 20;
const RATE_LIMIT_PER_GUEST = 10;
const userBuckets = new Map();

function enforceAgentRateLimit(req, res, next) {
  const isGuest = Boolean(req.authUser?.isGuest);
  const limit = isGuest ? RATE_LIMIT_PER_GUEST : RATE_LIMIT_PER_USER;
  const key = req.authUser?.uid || req.ip || 'anonymous';
  const now = Date.now();
  const bucket = userBuckets.get(key) || { count: 0, resetAt: now + RATE_WINDOW_MS };

  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + RATE_WINDOW_MS;
  }

  if (bucket.count >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.set('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: `Too many AI Agent requests. Please wait ${retryAfterSec}s before trying again.`,
      code: 'AGENT_RATE_LIMITED',
    });
  }

  bucket.count += 1;
  userBuckets.set(key, bucket);

  if (userBuckets.size > 2000) {
    for (const [k, v] of userBuckets.entries()) {
      if (now > v.resetAt) userBuckets.delete(k);
    }
  }
  return next();
}

function handleAgentError(res, err) {
  const status = Number(err?.status) || 500;
  const code = String(err?.code || 'AGENT_ERROR');
  const message = sanitizeErrorMessage(err?.message || 'AI Agent request failed.');
  const safeStatus = status >= 400 && status <= 599 ? status : 500;
  return res.status(safeStatus).json({
    error: message,
    code,
  });
}

/**
 * Express router factory for centralized SpeakSphere Google Gemini AI Agent endpoints.
 * All routes enforce Firebase ID token verification and per-user rate limiting.
 */
export function createAiAgentRouter({ verifyFirebaseIdToken }) {
  const router = express.Router();

  router.use(verifyFirebaseIdToken);
  router.use(enforceAgentRateLimit);

  router.get('/status', async (req, res) => {
    if (req.authUser?.isGuest) {
      return res.status(403).json({
        error: 'Gateway diagnostics require a registered account.',
        code: 'GUEST_FORBIDDEN',
      });
    }
    try {
      const verifyModel = req.query?.verifyModel === '1' || req.query?.verifyModel === 'true';
      const status = await getAgentStatus({ verifyModel });
      return res.json(status);
    } catch (err) {
      return handleAgentError(res, err);
    }
  });

  router.get('/models', (req, res) => {
    if (req.authUser?.isGuest) {
      return res.status(403).json({
        error: 'Model diagnostics require a registered account.',
        code: 'GUEST_FORBIDDEN',
      });
    }
    try {
      return res.json(listSupportedModels());
    } catch (err) {
      return handleAgentError(res, err);
    }
  });

  router.post('/chat', async (req, res) => {
    try {
      const { message, history, learnerContext, taskType, customGuidance, fallbackSkill } = req.body || {};
      if (typeof message !== 'string' || !message.trim()) {
        return res.status(400).json({ error: 'message is required.', code: 'INVALID_REQUEST' });
      }
      const result = await runAgentChat({
        authUser: req.authUser,
        userMessage: message,
        history: Array.isArray(history) ? history : [],
        learnerContext: learnerContext && typeof learnerContext === 'object' ? learnerContext : {},
        taskType: typeof taskType === 'string' ? taskType : 'tutor',
        customGuidance: typeof customGuidance === 'string' ? customGuidance : '',
        fallbackSkill: typeof fallbackSkill === 'string' ? fallbackSkill : 'Speaking',
      });
      return res.json(result);
    } catch (err) {
      return handleAgentError(res, err);
    }
  });

  router.post('/study-plan', async (req, res) => {
    try {
      const { learnerContext, weeklyHours, focusSkill, examGoal } = req.body || {};
      const result = await generateAgentStudyPlan({
        authUser: req.authUser,
        learnerContext: learnerContext && typeof learnerContext === 'object' ? learnerContext : {},
        weeklyHours,
        focusSkill: typeof focusSkill === 'string' ? focusSkill : 'Balanced',
        examGoal: typeof examGoal === 'string' ? examGoal : '',
      });
      return res.json(result);
    } catch (err) {
      return handleAgentError(res, err);
    }
  });

  router.post('/task', async (req, res) => {
    try {
      const { taskType, prompt, systemInstruction, learnerContext, requiredKeys } = req.body || {};
      if (typeof prompt !== 'string' || !prompt.trim()) {
        return res.status(400).json({ error: 'prompt is required.', code: 'INVALID_REQUEST' });
      }
      const safeRequiredKeys = Array.isArray(requiredKeys)
        ? requiredKeys.filter((k) => typeof k === 'string' && k.length < 40).slice(0, 10)
        : [];
      const result = await runAgentTask({
        authUser: req.authUser,
        taskType: typeof taskType === 'string' ? taskType : 'tutor',
        systemInstruction: typeof systemInstruction === 'string' ? systemInstruction : '',
        userPrompt: prompt,
        learnerContext: learnerContext && typeof learnerContext === 'object' ? learnerContext : null,
        requiredKeys: safeRequiredKeys,
      });
      return res.json(result);
    } catch (err) {
      return handleAgentError(res, err);
    }
  });

  return router;
}
