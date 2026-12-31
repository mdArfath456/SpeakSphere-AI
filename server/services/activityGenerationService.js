import { callLsrwGemini } from './lsrwGeminiService.js';
import {
  gradeObjectiveQuestion,
  validateListeningActivity,
  validateReadingActivity,
  validateShortAnswerEvaluation,
  validateSpeakingActivity,
  validateWritingActivity,
} from './activityValidationService.js';

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;

const activityCache = new Map();
const inFlightRequests = new Map();

function pruneCache() {
  const now = Date.now();
  for (const [k, v] of activityCache.entries()) {
    if (now - v.storedAt > CACHE_TTL_MS) activityCache.delete(k);
  }
  while (activityCache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = activityCache.keys().next().value;
    if (oldestKey) activityCache.delete(oldestKey);
    else break;
  }
}

const LISTENING_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    scenario: { type: 'string' },
    audioScript: { type: 'string' },
    keyVocabulary: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string' },
          meaning: { type: 'string' },
        },
        required: ['word', 'meaning'],
      },
    },
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['mcq', 'true_false', 'short_answer'] },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctIndex: { type: 'integer' },
          answer: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['type', 'question', 'options', 'correctIndex', 'answer', 'explanation'],
      },
    },
  },
  required: ['title', 'scenario', 'audioScript', 'keyVocabulary', 'questions'],
};

const READING_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    genre: { type: 'string' },
    passage: { type: 'string' },
    vocabulary: {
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
    questions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['mcq', 'true_false', 'short_answer'] },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctIndex: { type: 'integer' },
          answer: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['type', 'question', 'options', 'correctIndex', 'answer', 'explanation'],
      },
    },
  },
  required: ['title', 'genre', 'passage', 'vocabulary', 'questions'],
};

const SPEAKING_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    scenario: { type: 'string' },
    prompt: { type: 'string' },
    instructions: { type: 'array', items: { type: 'string' } },
    targetPhrases: { type: 'array', items: { type: 'string' } },
    pronunciationFocus: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string' },
          tip: { type: 'string' },
        },
        required: ['word', 'tip'],
      },
    },
    sampleResponse: { type: 'string' },
    evaluationCriteria: { type: 'string' },
  },
  required: ['title', 'scenario', 'prompt', 'instructions', 'targetPhrases', 'pronunciationFocus', 'sampleResponse', 'evaluationCriteria'],
};

const WRITING_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    context: { type: 'string' },
    prompt: { type: 'string' },
    instructions: { type: 'array', items: { type: 'string' } },
    hints: { type: 'array', items: { type: 'string' } },
    wordTarget: { type: 'string' },
    grammarFocus: { type: 'string' },
    sampleOutline: { type: 'string' },
    sentencesToFix: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          faulty: { type: 'string' },
          hint: { type: 'string' },
          corrected: { type: 'string' },
          rule: { type: 'string' },
        },
        required: ['faulty', 'hint', 'corrected', 'rule'],
      },
    },
    evaluationCriteria: { type: 'string' },
  },
  required: ['title', 'context', 'prompt', 'instructions', 'hints', 'wordTarget', 'grammarFocus', 'sampleOutline', 'sentencesToFix', 'evaluationCriteria'],
};

const SHORT_EVAL_SCHEMA = {
  type: 'object',
  properties: {
    score: { type: 'integer' },
    feedback: { type: 'string' },
    nativeExplanation: { type: 'string' },
    correctedAnswer: { type: 'string' },
    alternativeValidAnswers: { type: 'array', items: { type: 'string' } },
    mistakeCategory: { type: 'string' },
    strengthNote: { type: 'string' },
    followUpQuestion: { type: 'string' },
  },
  required: ['score', 'feedback', 'nativeExplanation', 'correctedAnswer', 'alternativeValidAnswers', 'mistakeCategory', 'strengthNote', 'followUpQuestion'],
};

function buildPromptForSkill({ skill, stageLabel, ageGroup, programme, subject, level, difficulty, mode, avoidTitles, nonce }) {
  const avoidClause = avoidTitles.length > 0
    ? `Do NOT repeat these previous titles/topics: ${avoidTitles.slice(-8).join(' | ')}.`
    : 'Pick an original, engaging real-life topic.';
  const profileLine = `Learner: ${stageLabel} (${ageGroup || programme || 'General'}), subject=${subject || 'English'}, level=${level}, difficulty=${difficulty}, nonce=${nonce}.`;

  if (skill === 'listening') {
    return {
      schema: LISTENING_SCHEMA,
      systemInstruction: `Create ONE fresh Listening comprehension activity for SpeakSphere AI. ${profileLine}
Write a natural, playable spoken audioScript (60-110 words, matching ${stageLabel} level, clear dialogue or short announcement/story).
Create EXACTLY 4 questions strictly answered by that exact audioScript:
- 2 "mcq" (4 distinct options, exact 0-based correctIndex)
- 1 "true_false" (options ["True","False"], correctIndex 0 or 1, answer "True" or "False")
- 1 "short_answer" (options [], correctIndex -1, concise model answer)
Include 3 keyVocabulary items from the audioScript and clear explanation for every question. ${avoidClause} Valid JSON only.`,
      input: `Generate a ${difficulty} listening exercise (${mode || 'Audio Comprehension'}) for ${stageLabel}. Variation ${nonce}.`,
    };
  }

  if (skill === 'reading') {
    return {
      schema: READING_SCHEMA,
      systemInstruction: `Create ONE fresh Reading comprehension activity for SpeakSphere AI. ${profileLine}
Write an engaging, original passage (90-150 words tailored to ${stageLabel} and ${difficulty} difficulty).
Include 3 useful vocabulary words taken directly from the passage with simple meaning and example sentence.
Create EXACTLY 5 questions strictly based on that exact passage:
- 2 "mcq" (4 distinct options, exact 0-based correctIndex)
- 1 "true_false" (options ["True","False"], correctIndex 0 or 1, answer "True" or "False")
- 2 "short_answer" (options [], correctIndex -1, concise model answer)
Every question MUST have a clear explanation referencing the passage. ${avoidClause} Valid JSON only.`,
      input: `Generate a ${difficulty} reading passage (${mode || 'Passage Comprehension'}) for ${stageLabel}. Variation ${nonce}.`,
    };
  }

  if (skill === 'speaking') {
    return {
      schema: SPEAKING_SCHEMA,
      systemInstruction: `Create ONE fresh Speaking activity for SpeakSphere AI. ${profileLine}
Mode: "${mode || 'Conversation Practice'}".
Provide a clear realistic scenario, specific speaking prompt, 3 short instructions, 4 helpful targetPhrases, 3 pronunciationFocus words with syllable/stress tips (no fake IPA if unsure, plain readable stress like "com-MU-ni-cate"), and a natural sampleResponse. ${avoidClause} Valid JSON only.`,
      input: `Generate a ${difficulty} speaking exercise in mode "${mode || 'Conversation Practice'}" for ${stageLabel}. Variation ${nonce}.`,
    };
  }

  const isGrammarFix = String(mode || '').toLowerCase().includes('grammar');
  return {
    schema: WRITING_SCHEMA,
    systemInstruction: `Create ONE fresh Writing assignment for SpeakSphere AI. ${profileLine}
Mode: "${mode || 'Paragraph Writing'}".
Include clear prompt, brief context, 3 concise instructions, 3 helpful hints, realistic wordTarget, grammarFocus, and a short sampleOutline.
${isGrammarFix
    ? 'Since mode is Grammar Correction, populate sentencesToFix with 4 distinct faulty sentences for the learner to fix (each with faulty, hint, corrected, rule).'
    : 'Leave sentencesToFix as [] unless helpful (max 1 short example).'}
${avoidClause} Valid JSON only.`,
    input: `Generate a ${difficulty} writing task in mode "${mode || 'Paragraph Writing'}" for ${stageLabel}. Variation ${nonce}.`,
  };
}

/**
 * Generates a validated, cohesive LSRW activity using the isolated LSRW Gemini service.
 * Features:
 * - Fast minimal-thinking generation (~1.5–2.5s on gemini-3.5-flash-lite)
 * - In-flight request deduplication (prevents double clicks from firing duplicate calls)
 * - Short TTL cache for non-forced loads
 */
export async function generateLsrwActivity({
  uid,
  skill,
  stageId,
  stageLabel,
  ageGroup = '',
  programme = '',
  subject = 'English',
  level = 'Intermediate',
  difficulty = 'medium',
  mode = '',
  avoidTitles = [],
  forceRegenerate = false,
  variationNonce = '',
  clientOverride = null,
}) {
  const safeSkill = String(skill || '').toLowerCase();
  const safeStage = String(stageId || 'classes-6-8').slice(0, 48);
  const safeDiff = ['easy', 'medium', 'difficult'].includes(difficulty) ? difficulty : 'medium';
  const safeMode = String(mode || '').trim().slice(0, 60);
  const cacheKey = `${uid || 'anon'}:${safeSkill}:${safeStage}:${safeDiff}:${safeMode.toLowerCase()}`;

  pruneCache();
  if (!forceRegenerate && !clientOverride && activityCache.has(cacheKey)) {
    const hit = activityCache.get(cacheKey);
    return {
      activity: hit.activity,
      model: hit.model,
      keySource: hit.keySource,
      latencyMs: 0,
      cached: true,
    };
  }

  const flightKey = forceRegenerate ? `${cacheKey}:${variationNonce || 'force'}` : cacheKey;
  if (!clientOverride && inFlightRequests.has(flightKey)) {
    return inFlightRequests.get(flightKey);
  }

  const run = (async () => {
    const nonce = variationNonce || `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const { schema, systemInstruction, input } = buildPromptForSkill({
      skill: safeSkill,
      stageLabel: stageLabel || safeStage,
      ageGroup,
      programme,
      subject,
      level,
      difficulty: safeDiff,
      mode: safeMode,
      avoidTitles,
      nonce,
    });

    const result = await callLsrwGemini({
      systemInstruction,
      input,
      responseSchema: schema,
      jsonMode: true,
      thinkingLevel: 'minimal',
      label: `lsrw_${safeSkill}`,
      clientOverride,
    });

    const meta = { stageId: safeStage, stageLabel: stageLabel || safeStage, difficulty: safeDiff, mode: safeMode };
    let activity = null;
    if (safeSkill === 'listening') activity = validateListeningActivity(result.data, meta);
    else if (safeSkill === 'reading') activity = validateReadingActivity(result.data, meta);
    else if (safeSkill === 'speaking') activity = validateSpeakingActivity(result.data, meta);
    else if (safeSkill === 'writing') activity = validateWritingActivity(result.data, meta);

    if (!activity) {
      const err = new Error(`Generated ${safeSkill} activity was incomplete. Please tap Retry to generate a fresh set.`);
      err.status = 502;
      err.code = 'LSRW_EMPTY_RESPONSE';
      throw err;
    }

    const payload = {
      activity,
      model: result.model,
      keySource: result.keySource,
      latencyMs: result.latencyMs,
      cached: false,
    };

    if (!clientOverride) {
      activityCache.set(cacheKey, { ...payload, storedAt: Date.now() });
    }
    return payload;
  })();

  if (!clientOverride) {
    inFlightRequests.set(flightKey, run);
    run.finally(() => inFlightRequests.delete(flightKey)).catch(() => {});
  }

  return run;
}

/**
 * Evaluates a Listening or Reading question:
 * - MCQ and True/False grade instantaneously on the server (0ms, zero API quota!)
 * - Short-answer uses the fast isolated LSRW Gemini service.
 */
export async function evaluateLsrwQuestion({
  question,
  passage = '',
  userAnswer,
  language = 'English',
  explainInMyLanguage = false,
  level = 'Intermediate',
  stageLabel = 'Learner',
  clientOverride = null,
}) {
  if (!question || !question.question) {
    const err = new Error('Question details are required for evaluation.');
    err.status = 400;
    throw err;
  }
  const cleanAnswer = String(userAnswer || '').trim();
  if (!cleanAnswer) {
    const err = new Error('Please provide an answer before submitting.');
    err.status = 400;
    throw err;
  }

  if (question.type === 'mcq' || question.type === 'true_false') {
    return gradeObjectiveQuestion(question, cleanAnswer);
  }

  const explainLang = explainInMyLanguage && language ? language : 'English';
  const result = await callLsrwGemini({
    systemInstruction: `Grade a ${stageLabel} (${level}) learner's short answer fairly. Accept any accurate meaningful phrasing, not just exact wording. Give score 0-100, concise encouraging feedback, nativeExplanation in ${explainLang}, correctedAnswer ("" if already great), 1-2 alternativeValidAnswers, mistakeCategory, strengthNote, and one short followUpQuestion. Valid JSON only.`,
    input: [
      passage ? `Passage/Audio Script: ${String(passage).slice(0, 1400)}` : '',
      `Question: ${String(question.question).slice(0, 400)}`,
      question.correctAnswer ? `Model Answer Guidance: ${String(question.correctAnswer).slice(0, 300)}` : '',
      `Learner Answer: ${cleanAnswer.slice(0, 800)}`,
    ].filter(Boolean).join('\n'),
    responseSchema: SHORT_EVAL_SCHEMA,
    jsonMode: true,
    thinkingLevel: 'minimal',
    label: 'lsrw_eval_short',
    clientOverride,
  });

  return validateShortAnswerEvaluation(result.data, question.explanation || '');
}
