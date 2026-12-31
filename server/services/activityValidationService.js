/**
 * Pure, unit-testable validators and normalizers for cohesive LSRW activities
 * (Listening, Speaking, Reading, Writing) and evaluation payloads.
 */

export const VALID_LSRW_SKILLS = new Set(['listening', 'speaking', 'reading', 'writing']);
export const VALID_DIFFICULTY = new Set(['easy', 'medium', 'difficult']);

function cleanStr(val, max = 500) {
  return String(val ?? '').trim().slice(0, max);
}

function cleanArray(arr, maxItems = 6, maxLen = 200) {
  if (!Array.isArray(arr)) return [];
  return arr.map((x) => cleanStr(x, maxLen)).filter(Boolean).slice(0, maxItems);
}

export function buildActivityFingerprint(skill, stageId, seedText) {
  const norm = String(seedText || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${skill || 'lsrw'}:${stageId || 'all'}:${norm}`;
}

function normalizeQuestionItem(raw, idx, fallbackPrefix = 'q') {
  if (!raw || typeof raw !== 'object') return null;
  const rawType = cleanStr(raw.type, 32).toLowerCase();
  const type = ['mcq', 'short_answer', 'true_false'].includes(rawType) ? rawType : 'short_answer';
  const question = cleanStr(raw.question, 500);
  const explanation = cleanStr(raw.explanation, 380) || 'Review the passage carefully to confirm this answer.';
  if (question.length < 8) return null;

  let options = [];
  let correctOptionIndex = -1;
  let correctAnswer = cleanStr(raw.answer || raw.correctAnswer, 260);

  if (type === 'true_false') {
    options = ['True', 'False'];
    const lowerAns = correctAnswer.toLowerCase();
    const isFalse = lowerAns === 'false' || lowerAns === 'f' || raw.correctIndex === 1;
    correctOptionIndex = isFalse ? 1 : 0;
    correctAnswer = options[correctOptionIndex];
  } else if (type === 'mcq') {
    options = cleanArray(raw.options, 4, 180);
    if (options.length < 3) return null;
    const rawIdx = Number(raw.correctIndex ?? raw.correctOptionIndex);
    correctOptionIndex = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < options.length ? rawIdx : 0;
    correctAnswer = correctAnswer || options[correctOptionIndex];
  }

  return {
    id: `${fallbackPrefix}_${idx + 1}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    question,
    options,
    correctOptionIndex,
    correctAnswer,
    explanation,
    status: 'pending',
    userAnswer: '',
    score: null,
    aiFeedback: null,
  };
}

function normalizeVocabList(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .map((v) => ({
      word: cleanStr(v?.word, 60),
      meaning: cleanStr(v?.meaning, 200),
      example: cleanStr(v?.example, 220),
    }))
    .filter((v) => v.word && v.meaning)
    .slice(0, 6);
}

/**
 * Validates and normalizes a cohesive Listening activity where ALL questions
 * strictly correspond to the generated audioScript.
 */
export function validateListeningActivity(raw, { stageId, stageLabel, difficulty, mode }) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanStr(raw.title, 120);
  const audioScript = cleanStr(raw.audioScript, 2200);
  if (!title || audioScript.length < 40) return null;

  const questions = (Array.isArray(raw.questions) ? raw.questions : [])
    .map((q, i) => normalizeQuestionItem(q, i, 'lq'))
    .filter(Boolean);

  if (questions.length < 3) return null;

  const wordCount = audioScript.split(/\s+/).filter(Boolean).length;
  return {
    id: `listen_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    skill: 'listening',
    mode: cleanStr(mode || raw.focusType || 'Audio Comprehension', 60),
    title,
    scenario: cleanStr(raw.scenario, 240),
    audioScript,
    wordCount,
    estimatedSeconds: Math.max(15, Math.round(wordCount / 2.3)),
    difficulty: VALID_DIFFICULTY.has(difficulty) ? difficulty : 'medium',
    stageId,
    stageLabel,
    keyVocabulary: normalizeVocabList(raw.keyVocabulary),
    questions,
    fingerprint: buildActivityFingerprint('listening', stageId, `${title} ${audioScript.slice(0, 60)}`),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Validates and normalizes a cohesive Reading activity where ALL questions & vocabulary
 * correspond directly to the generated passage.
 */
export function validateReadingActivity(raw, { stageId, stageLabel, difficulty, mode }) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanStr(raw.title, 120);
  const passage = cleanStr(raw.passage, 3200);
  if (!title || passage.length < 80) return null;

  const questions = (Array.isArray(raw.questions) ? raw.questions : [])
    .map((q, i) => normalizeQuestionItem(q, i, 'rq'))
    .filter(Boolean);

  if (questions.length < 3) return null;

  const wordCount = passage.split(/\s+/).filter(Boolean).length;
  return {
    id: `read_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    skill: 'reading',
    mode: cleanStr(mode || raw.genre || 'Passage Comprehension', 60),
    title,
    genre: cleanStr(raw.genre || 'Informational Passage', 60),
    passage,
    wordCount,
    difficulty: VALID_DIFFICULTY.has(difficulty) ? difficulty : 'medium',
    stageId,
    stageLabel,
    vocabulary: normalizeVocabList(raw.vocabulary),
    questions,
    fingerprint: buildActivityFingerprint('reading', stageId, `${title} ${passage.slice(0, 60)}`),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Validates and normalizes a fresh mode-specific Speaking exercise.
 */
export function validateSpeakingActivity(raw, { stageId, stageLabel, difficulty, mode }) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanStr(raw.title, 120);
  const prompt = cleanStr(raw.prompt, 700);
  if (!title || prompt.length < 15) return null;

  const pronunciationFocus = (Array.isArray(raw.pronunciationFocus) ? raw.pronunciationFocus : [])
    .map((p) => ({
      word: cleanStr(p?.word, 50),
      tip: cleanStr(p?.tip, 180),
    }))
    .filter((p) => p.word && p.tip)
    .slice(0, 5);

  return {
    id: `speak_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    skill: 'speaking',
    mode: cleanStr(mode || raw.mode || 'Conversation Practice', 60),
    title,
    scenario: cleanStr(raw.scenario, 400),
    prompt,
    instructions: cleanArray(raw.instructions, 5, 180),
    targetPhrases: cleanArray(raw.targetPhrases, 6, 120),
    pronunciationFocus,
    sampleResponse: cleanStr(raw.sampleResponse, 550),
    evaluationCriteria: cleanStr(raw.evaluationCriteria, 260) || 'Clarity, grammar accuracy, relevance, and natural phrasing.',
    difficulty: VALID_DIFFICULTY.has(difficulty) ? difficulty : 'medium',
    stageId,
    stageLabel,
    fingerprint: buildActivityFingerprint('speaking', stageId, `${mode} ${title} ${prompt}`),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Validates and normalizes a fresh mode-specific Writing assignment (including Grammar Correction).
 */
export function validateWritingActivity(raw, { stageId, stageLabel, difficulty, mode }) {
  if (!raw || typeof raw !== 'object') return null;
  const title = cleanStr(raw.title, 120);
  const prompt = cleanStr(raw.prompt, 800);
  if (!title || prompt.length < 15) return null;

  const sentencesToFix = (Array.isArray(raw.sentencesToFix) ? raw.sentencesToFix : [])
    .map((s, i) => ({
      id: `gf_${i + 1}`,
      faulty: cleanStr(s?.faulty, 260),
      hint: cleanStr(s?.hint, 180),
      corrected: cleanStr(s?.corrected, 260),
      rule: cleanStr(s?.rule, 200),
    }))
    .filter((s) => s.faulty && s.corrected)
    .slice(0, 6);

  return {
    id: `write_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    skill: 'writing',
    mode: cleanStr(mode || raw.mode || 'Paragraph Writing', 60),
    title,
    context: cleanStr(raw.context, 420),
    prompt,
    instructions: cleanArray(raw.instructions, 5, 180),
    hints: cleanArray(raw.hints, 5, 160),
    wordTarget: cleanStr(raw.wordTarget, 60) || '60–120 words',
    grammarFocus: cleanStr(raw.grammarFocus, 160),
    sampleOutline: cleanStr(raw.sampleOutline, 450),
    sentencesToFix,
    evaluationCriteria: cleanStr(raw.evaluationCriteria, 260) || 'Grammar, vocabulary, clarity, structure, and task relevance.',
    difficulty: VALID_DIFFICULTY.has(difficulty) ? difficulty : 'medium',
    stageId,
    stageLabel,
    fingerprint: buildActivityFingerprint('writing', stageId, `${mode} ${title} ${prompt}`),
    createdAt: new Date().toISOString(),
  };
}

/**
 * Validates and normalizes an objective (MCQ / True-False) answer locally in 0ms without calling Gemini.
 */
export function gradeObjectiveQuestion(question, userAnswer) {
  const rawAns = String(userAnswer || '').trim();
  const options = Array.isArray(question?.options) ? question.options : [];
  const expectedIdx = Number(question?.correctOptionIndex);
  const expectedText = String(question?.correctAnswer || options[expectedIdx] || '').trim();

  const isCorrect =
    (expectedText && rawAns.toLowerCase() === expectedText.toLowerCase())
    || (Number.isInteger(expectedIdx) && options[expectedIdx] && rawAns.toLowerCase() === options[expectedIdx].toLowerCase());

  const score = isCorrect ? 100 : 0;
  return {
    score,
    isCorrect,
    verdict: isCorrect ? 'Strong' : 'Needs Practice',
    feedback: isCorrect
      ? `Correct! ${question?.explanation || ''}`.trim()
      : `Not quite. The correct answer is "${expectedText}". ${question?.explanation || ''}`.trim(),
    nativeExplanation: question?.explanation || '',
    correctedAnswer: isCorrect ? '' : expectedText,
    alternativeValidAnswers: [],
    mistakeCategory: isCorrect ? 'None' : 'Comprehension',
    strengthNote: isCorrect ? 'Accurate comprehension of the passage.' : 'Keep listening/reading carefully for key details.',
    instantGraded: true,
  };
}

export function validateShortAnswerEvaluation(raw, fallbackExplanation = '') {
  const safeScore = Math.max(0, Math.min(100, Math.round(Number(raw?.score) || 0)));
  return {
    score: safeScore,
    isCorrect: safeScore >= 70,
    verdict: safeScore >= 85 ? 'Strong' : safeScore >= 70 ? 'Good' : 'Needs Practice',
    feedback: cleanStr(raw?.feedback, 450) || fallbackExplanation || 'Good effort!',
    nativeExplanation: cleanStr(raw?.nativeExplanation, 450) || cleanStr(raw?.feedback, 450),
    correctedAnswer: cleanStr(raw?.correctedAnswer, 350),
    alternativeValidAnswers: cleanArray(raw?.alternativeValidAnswers, 2, 200),
    mistakeCategory: cleanStr(raw?.mistakeCategory, 48) || (safeScore >= 70 ? 'None' : 'Comprehension'),
    strengthNote: cleanStr(raw?.strengthNote, 240) || 'Good attempt addressing the question.',
    followUpQuestion: cleanStr(raw?.followUpQuestion, 240),
    instantGraded: false,
  };
}
