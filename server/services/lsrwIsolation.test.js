import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  getLsrwGeminiConfig,
  classifyLsrwError,
  sanitizeLsrwError,
  resetLsrwCaches,
} from './lsrwGeminiService.js';
import {
  getVoiceGeminiConfig,
  classifyVoiceLiveError,
  saveVoiceResumeState,
  getVoiceResumeState,
  clearVoiceResumeState,
  resetVoiceCaches,
} from './voiceGeminiService.js';
import {
  validateListeningActivity,
  validateReadingActivity,
  validateSpeakingActivity,
  validateWritingActivity,
  gradeObjectiveQuestion,
  validateShortAnswerEvaluation,
} from './activityValidationService.js';

const SAVED_ENV = { ...process.env };

function restoreEnv() {
  for (const key of [
    'LSRW_GEMINI_API_KEY',
    'LSRW_GEMINI_MODEL',
    'LSRW_GEMINI_TIMEOUT_MS',
    'VOICE_GEMINI_API_KEY',
    'VOICE_GEMINI_LIVE_MODEL',
    'VOICE_GEMINI_TIMEOUT_MS',
    'CUSTOM_GEMINI_API_KEY',
    'GEMINI_API_KEY',
  ]) {
    if (SAVED_ENV[key] === undefined) delete process.env[key];
    else process.env[key] = SAVED_ENV[key];
  }
  resetLsrwCaches();
  resetVoiceCaches();
}

describe('Strict LSRW vs Voice Gemini API Key Isolation', () => {
  afterEach(restoreEnv);

  it('uses separate dedicated keys for LSRW and Voice when both are set', () => {
    process.env.LSRW_GEMINI_API_KEY = 'lsrw_secret_placeholder';
    process.env.VOICE_GEMINI_API_KEY = 'voice_secret_placeholder';
    process.env.LSRW_GEMINI_MODEL = 'gemini-3.5-flash-lite';
    process.env.VOICE_GEMINI_LIVE_MODEL = 'gemini-4-live';
    process.env.LSRW_GEMINI_TIMEOUT_MS = '30000';
    process.env.VOICE_GEMINI_TIMEOUT_MS = '60000';

    const lsrw = getLsrwGeminiConfig();
    const voice = getVoiceGeminiConfig();

    assert.equal(lsrw.keySource, 'lsrw');
    assert.equal(lsrw.apiKey, 'lsrw_secret_placeholder');
    assert.equal(lsrw.timeoutMs, 30000);
    assert.equal(voice.keySource, 'voice');
    assert.equal(voice.apiKey, 'voice_secret_placeholder');
    assert.equal(voice.timeoutMs, 60000);
  });

  it('never leaks VOICE_GEMINI_API_KEY into LSRW when LSRW key is missing', () => {
    delete process.env.LSRW_GEMINI_API_KEY;
    delete process.env.CUSTOM_GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    process.env.VOICE_GEMINI_API_KEY = 'voice_only_key';

    const lsrw = getLsrwGeminiConfig();
    const voice = getVoiceGeminiConfig();

    assert.equal(lsrw.isConfigured, false);
    assert.equal(lsrw.apiKey, '');
    assert.equal(voice.isConfigured, true);
    assert.equal(voice.keySource, 'voice');
  });

  it('never leaks LSRW_GEMINI_API_KEY into Voice when Voice key is missing', () => {
    delete process.env.VOICE_GEMINI_API_KEY;
    delete process.env.CUSTOM_GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    process.env.LSRW_GEMINI_API_KEY = 'lsrw_only_key';

    const lsrw = getLsrwGeminiConfig();
    const voice = getVoiceGeminiConfig();

    assert.equal(lsrw.isConfigured, true);
    assert.equal(lsrw.keySource, 'lsrw');
    assert.equal(voice.isConfigured, false);
    assert.equal(voice.apiKey, '');
  });
});

describe('LSRW Error Classification & Secret Redaction', () => {
  it('redacts tokens and classifies quota, auth, timeout, and model errors cleanly', () => {
    assert.ok(!sanitizeLsrwError('failed AIzaSyDummySecretKey123456789012345').includes('AIzaSyDummySecretKey123456789012345'));
    assert.equal(classifyLsrwError({ status: 401, message: 'API_KEY_INVALID' }).code, 'LSRW_AUTH_FAILED');
    assert.equal(classifyLsrwError({ status: 429, message: 'RESOURCE_EXHAUSTED' }).code, 'LSRW_QUOTA_EXCEEDED');
    assert.equal(classifyLsrwError({ status: 404, message: 'model not found' }).code, 'LSRW_MODEL_UNAVAILABLE');
    assert.equal(classifyLsrwError({ code: 'LSRW_TIMEOUT', message: 'timed out' }).code, 'LSRW_TIMEOUT');
    assert.equal(classifyVoiceLiveError({ message: '429 quota exceeded' }).code, 'LIVE_QUOTA_EXCEEDED');
    assert.equal(classifyVoiceLiveError({ message: 'goAway session expired' }).code, 'LIVE_SESSION_EXPIRED');
    assert.equal(classifyVoiceLiveError({ message: 'closed' }, { closeCode: 1001 }).code, 'LIVE_SESSION_EXPIRED');
    assert.equal(classifyVoiceLiveError({ message: 'closed' }, { closeCode: 1001 }).retryable, true);
    assert.equal(classifyVoiceLiveError({ message: 'API_KEY_INVALID' }).retryable, false);
  });

  it('stores, scopes by owner UID, and clears opaque server-side voice resume handles', () => {
    const key = saveVoiceResumeState({
      uid: 'user-a',
      handle: 'opaque-handle-abc',
      summary: 'User: Hello Maya',
    });
    assert.ok(key && typeof key === 'string');
    const updatedKey = saveVoiceResumeState({
      uid: 'user-a',
      existingKey: key,
      handle: 'opaque-handle-def',
    });
    assert.equal(updatedKey, key);
    const own = getVoiceResumeState('user-a', key);
    assert.equal(own.handle, 'opaque-handle-def');
    assert.equal(own.summary, 'User: Hello Maya');
    assert.equal(getVoiceResumeState('user-b', key), null);
    // Attempting to reuse user-a's key as user-b mints a separate key without mutating user-a's entry
    const otherKey = saveVoiceResumeState({
      uid: 'user-b',
      existingKey: key,
      handle: 'other-handle',
    });
    assert.notEqual(otherKey, key);
    assert.equal(getVoiceResumeState('user-a', key).handle, 'opaque-handle-def');
    clearVoiceResumeState('user-b', key);
    assert.ok(getVoiceResumeState('user-a', key));
    clearVoiceResumeState('user-a', key);
    assert.equal(getVoiceResumeState('user-a', key), null);
  });
});

describe('LSRW Activity Validation & Instant Objective Grading', () => {
  it('validates cohesive Listening activities and rejects missing scripts', () => {
    assert.equal(validateListeningActivity({ title: 'Bad', audioScript: 'tiny' }, {}), null);
    const valid = validateListeningActivity(
      {
        title: 'Train Platform Update',
        scenario: 'Announcement at a city station',
        audioScript: 'Attention passengers, the morning express train to Hyderabad is now arriving on platform number four in ten minutes. Please keep your tickets ready.',
        keyVocabulary: [{ word: 'platform', meaning: 'place where trains stop' }],
        questions: [
          { type: 'mcq', question: 'Which platform will the train arrive at?', options: ['Two', 'Three', 'Four', 'Five'], correctIndex: 2, answer: 'Four', explanation: 'It announces platform number four.' },
          { type: 'true_false', question: 'The train arrives in twenty minutes.', options: ['True', 'False'], correctIndex: 1, answer: 'False', explanation: 'It arrives in ten minutes.' },
          { type: 'short_answer', question: 'What should passengers keep ready?', options: [], correctIndex: -1, answer: 'Their tickets', explanation: 'The announcer asks passengers to keep tickets ready.' },
        ],
      },
      { stageId: 'classes-6-8', stageLabel: 'Classes 6–8', difficulty: 'medium', mode: 'Public Announcement' },
    );
    assert.ok(valid);
    assert.equal(valid.questions.length, 3);
    assert.equal(valid.questions[1].options[1], 'False');

    const right = gradeObjectiveQuestion(valid.questions[0], 'Four');
    const wrong = gradeObjectiveQuestion(valid.questions[0], 'Two');
    assert.equal(right.score, 100);
    assert.equal(right.instantGraded, true);
    assert.equal(wrong.score, 0);
  });

  it('validates Reading, Speaking, and Writing activities cleanly', () => {
    const read = validateReadingActivity(
      {
        title: 'Solar School Roof',
        genre: 'Science',
        passage: 'Last summer, students at Green Valley School installed solar panels across their library roof. Now the lights and fans run on clean sunlight all day, saving electricity and teaching renewable energy.',
        vocabulary: [{ word: 'renewable', meaning: 'can be replaced naturally', example: 'Sunlight is renewable.' }],
        questions: [
          { type: 'mcq', question: 'Where were the panels placed?', options: ['Library roof', 'Playground', 'Bus', 'Lab'], correctIndex: 0, answer: 'Library roof', explanation: 'Installed on the library roof.' },
          { type: 'true_false', question: 'They installed panels in winter.', options: ['True', 'False'], correctIndex: 1, answer: 'False', explanation: 'It was last summer.' },
          { type: 'short_answer', question: 'What do the panels power?', options: [], correctIndex: -1, answer: 'Lights and fans', explanation: 'Mentioned in the second sentence.' },
        ],
      },
      { stageId: 'classes-6-8', stageLabel: 'Classes 6–8', difficulty: 'easy', mode: 'Science & Nature' },
    );
    assert.ok(read);

    const speak = validateSpeakingActivity(
      {
        title: 'Ordering Lunch',
        scenario: 'At a cafe',
        prompt: 'Politely order lunch and ask for water.',
        instructions: ['Greet the server', 'State your meal'],
        targetPhrases: ['Could I please have...'],
        pronunciationFocus: [{ word: 'vegetable', tip: 'VEG-ta-bul' }],
        sampleResponse: 'Hi, could I please have a vegetable sandwich?',
      },
      { stageId: 'classes-6-8', stageLabel: 'Classes 6–8', difficulty: 'easy', mode: 'Role-Play Scenario' },
    );
    assert.ok(speak);
    assert.equal(speak.pronunciationFocus.length, 1);

    const write = validateWritingActivity(
      {
        title: 'Fix Past Tense',
        context: 'Everyday verbs',
        prompt: 'Rewrite each sentence in the correct past tense.',
        instructions: ['Fix verb forms'],
        hints: ['Use went instead of goed'],
        wordTarget: '4 sentences',
        grammarFocus: 'Past Simple',
        sentencesToFix: [{ faulty: 'She goed home.', hint: 'Irregular verb', corrected: 'She went home.', rule: 'Past of go is went.' }],
      },
      { stageId: 'classes-3-5', stageLabel: 'Classes 3–5', difficulty: 'easy', mode: 'Grammar Correction' },
    );
    assert.ok(write);
    assert.equal(write.sentencesToFix.length, 1);

    const evalObj = validateShortAnswerEvaluation({ score: 88, feedback: 'Clear answer!' });
    assert.equal(evalObj.verdict, 'Strong');
    assert.equal(evalObj.isCorrect, true);
  });
});
