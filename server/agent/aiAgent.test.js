import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  sanitizeErrorMessage,
  getGeminiConfig,
  classifyGeminiError,
  createGeminiInteraction,
  resolveThinkingLevelForModel,
  resetGeminiGatewayCaches,
} from './geminiGatewayService.js';
import {
  buildAuthorizedLearnerContext,
  formatContextSummary,
} from './aiAgentContextService.js';
import {
  buildBoundedConversationMemory,
  summarizePriorCorrections,
} from './aiAgentMemoryService.js';
import { buildAgentChatSystemPrompt } from './aiAgentPromptService.js';
import {
  extractAndValidateJson,
  normalizeAgentChatResponse,
  normalizeStudyPlanResponse,
} from './aiAgentEvaluationService.js';

describe('Google Gemini Gateway Security, Config & Error Handling', () => {
  const origKey = process.env.GEMINI_API_KEY;
  const origCustomKey = process.env.CUSTOM_GEMINI_API_KEY;
  const origModel = process.env.GEMINI_MODEL;
  const origTimeout = process.env.GEMINI_TIMEOUT_MS;
  const origLsrwTimeout = process.env.LSRW_GEMINI_TIMEOUT_MS;

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.CUSTOM_GEMINI_API_KEY;
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_TIMEOUT_MS;
    delete process.env.LSRW_GEMINI_TIMEOUT_MS;
    resetGeminiGatewayCaches();
  });

  afterEach(() => {
    if (origKey !== undefined) process.env.GEMINI_API_KEY = origKey;
    else delete process.env.GEMINI_API_KEY;
    if (origCustomKey !== undefined) process.env.CUSTOM_GEMINI_API_KEY = origCustomKey;
    else delete process.env.CUSTOM_GEMINI_API_KEY;
    if (origModel !== undefined) process.env.GEMINI_MODEL = origModel;
    else delete process.env.GEMINI_MODEL;
    if (origTimeout !== undefined) process.env.GEMINI_TIMEOUT_MS = origTimeout;
    else delete process.env.GEMINI_TIMEOUT_MS;
    if (origLsrwTimeout !== undefined) process.env.LSRW_GEMINI_TIMEOUT_MS = origLsrwTimeout;
    else delete process.env.LSRW_GEMINI_TIMEOUT_MS;
    resetGeminiGatewayCaches();
  });

  it('redacts Google API keys, bearer tokens, and query keys from error logs', () => {
    const raw = 'Request failed with AIzaSyD1234567890abcdefghijklmnop Bearer secret_tok_999 key=abcdef1234567890';
    const clean = sanitizeErrorMessage(raw);
    assert.ok(!clean.includes('AIzaSyD123456'));
    assert.ok(!clean.includes('secret_tok_999'));
    assert.ok(!clean.includes('abcdef1234567890'));
    assert.ok(clean.includes('[REDACTED]'));
  });

  it('uses verified free-tier defaults when GEMINI_MODEL and GEMINI_TIMEOUT_MS are unset', () => {
    const cfg = getGeminiConfig();
    assert.equal(cfg.hasApiKey, false);
    assert.equal(cfg.keySource, 'none');
    assert.equal(cfg.isConfigured, false);
    assert.equal(cfg.model, DEFAULT_GEMINI_MODEL);
    assert.equal(cfg.timeoutMs, DEFAULT_GEMINI_TIMEOUT_MS);
  });

  it('prefers CUSTOM_GEMINI_API_KEY over platform GEMINI_API_KEY when provided', () => {
    process.env.GEMINI_API_KEY = 'platform-key-placeholder';
    assert.equal(getGeminiConfig().keySource, 'platform');
    process.env.CUSTOM_GEMINI_API_KEY = 'custom-key-placeholder';
    const cfg = getGeminiConfig();
    assert.equal(cfg.keySource, 'custom');
    assert.equal(cfg.apiKey, 'custom-key-placeholder');
  });

  it('respects GEMINI_MODEL and GEMINI_TIMEOUT_MS environment overrides', () => {
    process.env.GEMINI_API_KEY = 'placeholder-for-unit-test';
    process.env.GEMINI_MODEL = 'gemini-helium';
    process.env.GEMINI_TIMEOUT_MS = '45000';
    const cfg = getGeminiConfig();
    assert.equal(cfg.isConfigured, true);
    assert.equal(cfg.model, 'gemini-helium');
    assert.equal(cfg.timeoutMs, 45000);
  });

  it('prefers GEMINI_TIMEOUT_MS over LSRW_GEMINI_TIMEOUT_MS in general AI gateway config', () => {
    process.env.LSRW_GEMINI_TIMEOUT_MS = '30000';
    process.env.GEMINI_TIMEOUT_MS = '60000';
    assert.equal(getGeminiConfig().timeoutMs, 60000);
  });

  it('maps minimal thinking level safely across Gemini 3.5 Flash-Lite and Gemini 4 models', () => {
    assert.equal(resolveThinkingLevelForModel('gemini-3.5-flash-lite', 'minimal'), 'minimal');
    assert.equal(resolveThinkingLevelForModel('gemini-4-neon', 'minimal'), 'low');
    assert.equal(resolveThinkingLevelForModel('gemini-4-hydrogen', 'xhigh'), 'xhigh');
    assert.equal(resolveThinkingLevelForModel('gemini-3.5-flash-lite', 'xhigh'), 'high');
  });

  it('fails honestly with HTTP 503 when GEMINI_API_KEY is missing', async () => {
    await assert.rejects(
      () => createGeminiInteraction({ input: 'Hello' }),
      (err) => err.status === 503 && err.code === 'GEMINI_KEY_MISSING',
    );
  });

  it('classifies invalid API key errors without retrying', async () => {
    let calls = 0;
    const mockClient = {
      interactions: {
        create: async () => {
          calls += 1;
          const err = new Error('API_KEY_INVALID: API key not valid. Please pass a valid API key.');
          err.status = 400;
          throw err;
        },
      },
    };
    await assert.rejects(
      () => createGeminiInteraction({ input: 'Hello', clientOverride: mockClient }),
      (err) => err.status === 502 && err.code === 'GEMINI_AUTH_FAILED',
    );
    assert.equal(calls, 1);
  });

  it('does NOT retry when free-tier quota is exhausted (HTTP 429)', async () => {
    let calls = 0;
    const mockClient = {
      interactions: {
        create: async () => {
          calls += 1;
          const err = new Error('RESOURCE_EXHAUSTED: Quota exceeded for quota metric');
          err.status = 429;
          throw err;
        },
      },
    };
    await assert.rejects(
      () => createGeminiInteraction({ input: 'Hello', clientOverride: mockClient }),
      (err) => err.status === 429 && err.code === 'GEMINI_QUOTA_EXCEEDED',
    );
    assert.equal(calls, 1);
  });

  it('handles request timeouts cleanly with HTTP 504', async () => {
    const mockClient = {
      interactions: {
        create: () => new Promise((resolve) => setTimeout(() => resolve({ output_text: 'late' }), 500)),
      },
    };
    await assert.rejects(
      () => createGeminiInteraction({ input: 'Hello', timeoutMs: 120, clientOverride: mockClient }),
      (err) => err.status === 504 && err.code === 'GEMINI_TIMEOUT',
    );
  });

  it('classifies unavailable/invalid model as HTTP 404 GEMINI_MODEL_UNAVAILABLE', () => {
    const classified = classifyGeminiError(
      { status: 404, message: 'This model models/gemini-2.5-flash is no longer available to new users.' },
      'gemini-2.5-flash',
    );
    assert.equal(classified.status, 404);
    assert.equal(classified.code, 'GEMINI_MODEL_UNAVAILABLE');
    assert.equal(classified.retryable, false);
  });

  it('rejects empty Gemini responses with HTTP 502 GEMINI_EMPTY_RESPONSE', async () => {
    const mockClient = {
      interactions: {
        create: async () => ({ output_text: '   ' }),
      },
    };
    await assert.rejects(
      () => createGeminiInteraction({ input: 'Hello', jsonMode: true, clientOverride: mockClient }),
      (err) => err.status === 502 && err.code === 'GEMINI_EMPTY_RESPONSE',
    );
  });
});

describe('Authorized Learner Context & PII Stripping', () => {
  it('strips admin roles, emails, tokens, and secrets from learner context', () => {
    const ctx = buildAuthorizedLearnerContext(
      {
        displayName: 'Aarav',
        stageLabel: 'Classes 1–2',
        ageGroup: 'Kids (6–7)',
        email: 'secret@example.com',
        role: 'super_admin',
        apiKey: 'should-never-appear',
        listeningLevel: 'Beginner',
        listeningScore: 140,
        recentMistakes: ['He go to school'],
      },
      { uid: 'uid_1234567890' },
    );

    assert.equal('email' in ctx, false);
    assert.equal('role' in ctx, false);
    assert.equal('apiKey' in ctx, false);
    assert.equal(ctx.listeningScore, 100);
    const summary = formatContextSummary(ctx);
    assert.ok(summary.includes('Classes 1–2'));
    assert.ok(!summary.includes('secret@example.com'));
    assert.ok(!summary.includes('should-never-appear'));
  });
});

describe('Conversation Memory & Prompt Differentiation', () => {
  it('bounds conversation memory to the last 10 turns and appends latest user message', () => {
    const longHistory = Array.from({ length: 18 }, (_, i) => ({
      role: i % 2 === 0 ? 'user' : 'assistant',
      content: `Turn ${i}`,
    }));
    const memory = buildBoundedConversationMemory(longHistory, 'Newest message');
    assert.equal(memory.length, 11);
    assert.equal(memory[0].content, 'Turn 8');
    assert.equal(memory[memory.length - 1].content, 'Newest message');
  });

  it('extracts prior corrections so the agent avoids repeating verbatim', () => {
    const history = [
      { role: 'user', content: 'Yesterday I go market' },
      { role: 'assistant', content: 'Nice try!', correctedSentence: 'Yesterday I went to the market.' },
      { role: 'assistant', content: 'Great!', correctedSentence: 'None' },
    ];
    const prior = summarizePriorCorrections(history);
    assert.deepEqual(prior, ['Yesterday I went to the market.']);
  });

  it('differentiates system prompts between Classes 1–2 and Engineering', () => {
    const kids = buildAuthorizedLearnerContext({ stageLabel: 'Classes 1–2', programme: 'Primary Foundation' });
    const eng = buildAuthorizedLearnerContext({ stageLabel: 'Engineering', programme: 'Technical Communication' });
    const kidsPrompt = buildAgentChatSystemPrompt({ learnerContext: kids });
    const engPrompt = buildAgentChatSystemPrompt({ learnerContext: eng });
    assert.ok(kidsPrompt.includes('Classes 1–2'));
    assert.ok(engPrompt.includes('Engineering'));
    assert.notEqual(kidsPrompt, engPrompt);
  });
});

describe('JSON Validation & Response Normalization', () => {
  it('strips markdown code fences and validates required keys', () => {
    const parsed = extractAndValidateJson('```json\n{"message":"Well done!","difficulty":"Easy"}\n```', ['message']);
    assert.equal(parsed.message, 'Well done!');
  });

  it('rejects malformed JSON and missing required keys', () => {
    assert.throws(
      () => extractAndValidateJson('Not JSON at all', ['message']),
      (err) => err.code === 'AGENT_INVALID_JSON',
    );
    assert.throws(
      () => extractAndValidateJson('{"other":"value"}', ['message']),
      (err) => err.code === 'AGENT_SCHEMA_MISMATCH',
    );
  });

  it('normalizes agent chat response fields safely', () => {
    const normalized = normalizeAgentChatResponse({
      message: 'Great sentence!',
      correctedSentence: 'None',
      explanation: 'Clear and natural.',
      mistakeCategory: 'InvalidCat',
      difficulty: 'Extreme',
      learningSkill: 'Speaking',
      followUpQuestion: 'What do you enjoy most about your morning?',
    });
    assert.equal(normalized.mistakeCategory, 'None');
    assert.equal(normalized.difficulty, 'Medium');
    assert.equal(normalized.correctedSentence, 'None');
    assert.equal(normalized.reply, 'Great sentence!');
  });

  it('normalizes study plan routes safely and rejects empty plans', () => {
    assert.throws(
      () => normalizeStudyPlanResponse({ planTitle: 'Empty', days: [] }),
      (err) => err.code === 'AGENT_SCHEMA_MISMATCH',
    );
    const plan = normalizeStudyPlanResponse({
      planTitle: '7-Day Boost',
      days: [
        { day: 'Day 1', skill: 'Listening', durationMinutes: 999, recommendedRoute: '/malicious' },
      ],
    });
    assert.equal(plan.days[0].durationMinutes, 180);
    assert.equal(plan.days[0].recommendedRoute, '/missions');
  });
});
