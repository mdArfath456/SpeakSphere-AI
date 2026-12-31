import { clampScore, detectLearningGaps, scoreToLevel } from './lsrwEngine.js';

export const LSRW_SKILLS = ['listening', 'speaking', 'reading', 'writing'];

export const DIFFICULTY_MODES = [
  { id: 'adaptive', label: 'Adaptive (Recommended)' },
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'difficult', label: 'Difficult' },
];

export const EDUCATION_STAGES = [
  { id: 'classes-1-2', label: 'Classes 1–2', ageGroup: '6–8 years', programme: 'Primary Foundation', defaultLevel: 'Beginner' },
  { id: 'classes-3-5', label: 'Classes 3–5', ageGroup: '8–11 years', programme: 'Primary English', defaultLevel: 'Elementary' },
  { id: 'classes-6-8', label: 'Classes 6–8', ageGroup: '11–14 years', programme: 'Middle School', defaultLevel: 'Elementary' },
  { id: 'classes-9-10', label: 'Classes 9–10', ageGroup: '14–16 years', programme: 'Secondary School', defaultLevel: 'Intermediate' },
  { id: 'classes-11-12', label: 'Classes 11–12', ageGroup: '16–18 years', programme: 'Senior Secondary', defaultLevel: 'Intermediate' },
  { id: 'intermediate', label: 'Intermediate', ageGroup: '16–18 years', programme: 'Junior College / Intermediate', defaultLevel: 'Intermediate' },
  { id: 'undergraduate', label: 'Undergraduate', ageGroup: '18–21 years', programme: 'College Degree', defaultLevel: 'Upper Intermediate' },
  { id: 'engineering', label: 'Engineering', ageGroup: '18–22 years', programme: 'B.Tech / Engineering', defaultLevel: 'Upper Intermediate' },
  { id: 'postgraduate', label: 'Postgraduate', ageGroup: '21–25 years', programme: 'Master’s / PG', defaultLevel: 'Advanced' },
  { id: 'graduate-foundation', label: 'Graduate foundation', ageGroup: '21–26 years', programme: 'Graduate Readiness', defaultLevel: 'Intermediate' },
  { id: 'job-seekers', label: 'Job seekers', ageGroup: '21–30 years', programme: 'Career & Interview Prep', defaultLevel: 'Upper Intermediate' },
  { id: 'workplace', label: 'Workplace English', ageGroup: '22–45+ years', programme: 'Professional Communication', defaultLevel: 'Upper Intermediate' },
];

export const QUESTION_TYPES = [
  { id: 'mcq', label: 'Multiple Choice', skills: ['listening', 'reading', 'grammar', 'vocabulary'] },
  { id: 'short_answer', label: 'Short Answer', skills: ['reading', 'listening', 'writing'] },
  { id: 'sentence_construction', label: 'Sentence Construction', skills: ['writing', 'speaking'] },
  { id: 'grammar', label: 'Grammar Exercise', skills: ['writing', 'reading'] },
  { id: 'vocabulary', label: 'Vocabulary Exercise', skills: ['reading', 'writing', 'speaking'] },
  { id: 'listening_comprehension', label: 'Listening Comprehension', skills: ['listening'] },
  { id: 'speaking_prompt', label: 'Speaking Prompt', skills: ['speaking'] },
  { id: 'reading_comprehension', label: 'Reading Comprehension', skills: ['reading'] },
  { id: 'writing_task', label: 'Writing Task', skills: ['writing'] },
  { id: 'conversation', label: 'Conversation Question', skills: ['speaking', 'listening'] },
  { id: 'real_life_scenario', label: 'Real-Life Scenario', skills: ['speaking', 'writing', 'listening'] },
  { id: 'critical_thinking', label: 'Critical Thinking', skills: ['reading', 'writing', 'speaking'] },
];

export const VALID_QUESTION_TYPE_IDS = new Set(QUESTION_TYPES.map((t) => t.id));
export const VALID_DIFFICULTIES = new Set(['easy', 'medium', 'difficult']);

/**
 * Maps any onboarding/profile education stage label to one of the 12 canonical stages.
 */
export function resolveEducationStage(rawStage, educationalCategory = '') {
  const haystack = `${rawStage || ''} ${educationalCategory || ''}`.toLowerCase();
  if (/1\s*[–-]\s*2|class\s*[12]\b|grade\s*[12]\b/.test(haystack)) return EDUCATION_STAGES[0];
  if (/3\s*[–-]\s*5|class\s*[345]\b|grade\s*[345]\b/.test(haystack)) return EDUCATION_STAGES[1];
  if (/6\s*[–-]\s*8|class\s*[678]\b|grade\s*[678]\b/.test(haystack)) return EDUCATION_STAGES[2];
  if (/9\s*[–-]\s*10|class\s*(9|10)\b|grade\s*(9|10)\b|high school/.test(haystack)) return EDUCATION_STAGES[3];
  if (/11\s*[–-]\s*12|class\s*(11|12)\b|grade\s*(11|12)\b|senior secondary/.test(haystack)) return EDUCATION_STAGES[4];
  if (/intermediate|junior college|\+2|inter\b/.test(haystack)) return EDUCATION_STAGES[5];
  if (/engineer|b\.?\s*tech|b\.?\s*e\b|polytechnic/.test(haystack)) return EDUCATION_STAGES[7];
  if (/postgrad|\bpg\b|m\.?\s*tech|mba|msc|m\.a\b|master/.test(haystack)) return EDUCATION_STAGES[8];
  if (/foundation|fresher/.test(haystack)) return EDUCATION_STAGES[9];
  if (/job\s*seek|placement|interview|career/.test(haystack)) return EDUCATION_STAGES[10];
  if (/workplace|working|professional|corporate|employee/.test(haystack)) return EDUCATION_STAGES[11];
  if (/undergrad|\bug\b|b\.?\s*sc|b\.?\s*com|b\.?\s*a\b|college|degree/.test(haystack)) return EDUCATION_STAGES[6];

  const exactById = EDUCATION_STAGES.find((s) => s.id === rawStage);
  if (exactById) return exactById;
  return EDUCATION_STAGES[2]; // Default safe middle-school anchor when unset
}

export function getLocalDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getSessionDocId(uid, dateKey = getLocalDateKey()) {
  const safeUid = String(uid || 'guest').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 80);
  const safeDate = String(dateKey || '').replace(/[^0-9]/g, '').slice(0, 8);
  return `${safeUid}_${safeDate}`;
}

export function computeAdaptiveDifficulty(skillScore = 50) {
  const safe = clampScore(skillScore);
  if (safe < 40) return 'easy';
  if (safe >= 75) return 'difficult';
  return 'medium';
}

export function resolveDifficultyForSkill(skillScore, difficultyMode = 'adaptive') {
  if (difficultyMode === 'easy' || difficultyMode === 'medium' || difficultyMode === 'difficult') {
    return difficultyMode;
  }
  return computeAdaptiveDifficulty(skillScore);
}

/**
 * Simple deterministic string hash used to personalize slot ordering per student + day.
 */
export function hashString(input = '') {
  let h = 2166136261;
  const str = String(input);
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

/**
 * Computes a deterministic, non-negative 32-bit integer seed from any string,
 * array, or primitive inputs (reusing hashString). Safely handles missing/invalid inputs.
 */
export function computeSeed(input = '') {
  if (input === null || input === undefined) {
    return hashString('speaksphere:default');
  }
  if (Array.isArray(input)) {
    const joined = input
      .map((item) => (item === null || item === undefined ? '' : String(item).trim()))
      .join('|');
    return hashString(joined || 'speaksphere:default');
  }
  if (typeof input === 'object') {
    try {
      const normalized = JSON.stringify(input);
      return hashString(normalized || 'speaksphere:default');
    } catch {
      return hashString('speaksphere:default');
    }
  }
  const str = String(input).trim();
  return hashString(str || 'speaksphere:default');
}

function seededPick(list, seed) {
  if (!Array.isArray(list) || list.length === 0) return '';
  return list[Math.abs(seed) % list.length];
}

const SKILL_TYPE_POOL = {
  listening: ['listening_comprehension', 'mcq', 'conversation', 'real_life_scenario'],
  speaking: ['speaking_prompt', 'conversation', 'real_life_scenario', 'critical_thinking'],
  reading: ['reading_comprehension', 'mcq', 'vocabulary', 'critical_thinking', 'short_answer'],
  writing: ['writing_task', 'sentence_construction', 'grammar', 'short_answer', 'real_life_scenario'],
};

const SKILL_SCORE_FIELD = {
  listening: 'listeningScore',
  speaking: 'speakingScore',
  reading: 'readingScore',
  writing: 'writingScore',
};

/**
 * Builds a unique, proficiency-calibrated daily question blueprint per student and date.
 * Ensures all 4 LSRW skills are covered and two students in the same class receive varied sets.
 */
export function buildPersonalizedBlueprint({
  uid = 'guest',
  dateKey = getLocalDateKey(),
  stage = EDUCATION_STAGES[2],
  skillProfile = {},
  difficultyMode = 'adaptive',
  focusSkill = 'all',
  recentMistakes = [],
  learningGoals = [],
  completedFingerprints = [],
  count = 6,
  variationNonce = '',
} = {}) {
  const safeCount = Math.max(4, Math.min(10, Number(count) || 6));
  const seedBase = hashString(`${uid}:${dateKey}:${stage.id}:${variationNonce}`);
  const { weakestSkill } = detectLearningGaps(skillProfile);

  const requestedSlots = [];
  if (focusSkill && LSRW_SKILLS.includes(focusSkill)) {
    for (let i = 0; i < safeCount; i += 1) {
      const score = clampScore(skillProfile[SKILL_SCORE_FIELD[focusSkill]] ?? 45);
      const pool = SKILL_TYPE_POOL[focusSkill];
      requestedSlots.push({
        skill: focusSkill,
        type: seededPick(pool, seedBase + i * 7),
        difficulty: resolveDifficultyForSkill(score, difficultyMode),
        level: scoreToLevel(score),
      });
    }
  } else {
    // Guarantee every single LSRW skill appears at least once
    const orderedSkills = [...LSRW_SKILLS];
    // Rotate skill order per student + day so experiences feel fresh and individual
    const rot = seedBase % orderedSkills.length;
    const rotated = [...orderedSkills.slice(rot), ...orderedSkills.slice(0, rot)];

    for (let i = 0; i < safeCount; i += 1) {
      let skill;
      if (i < 4) {
        skill = rotated[i];
      } else if (i === 4) {
        // Extra slot targeting the learner's weakest LSRW skill
        skill = weakestSkill;
      } else {
        skill = rotated[(i + seedBase) % rotated.length];
      }
      const score = clampScore(skillProfile[SKILL_SCORE_FIELD[skill]] ?? 45);
      const pool = SKILL_TYPE_POOL[skill];
      // Avoid repeating identical type back-to-back within same skill
      const usedTypesForSkill = requestedSlots.filter((s) => s.skill === skill).map((s) => s.type);
      const available = pool.filter((t) => !usedTypesForSkill.includes(t));
      const pickedType = seededPick(available.length > 0 ? available : pool, seedBase + i * 13);

      requestedSlots.push({
        skill,
        type: pickedType,
        difficulty: resolveDifficultyForSkill(score, difficultyMode),
        level: scoreToLevel(score),
      });
    }
  }

  return {
    studentSeed: `${hashString(`${uid}:${dateKey}:${variationNonce}`).toString(36)}`,
    dateKey,
    stageId: stage.id,
    stageLabel: stage.label,
    ageGroup: stage.ageGroup,
    programme: stage.programme,
    difficultyMode,
    focusSkill,
    requestedSlots,
    recentMistakes: Array.isArray(recentMistakes) ? recentMistakes.slice(0, 6) : [],
    learningGoals: Array.isArray(learningGoals) ? learningGoals.slice(0, 5) : [],
    avoidFingerprints: Array.isArray(completedFingerprints) ? completedFingerprints.slice(-40) : [],
    count: safeCount,
  };
}

export function buildQuestionFingerprint(skill, stageId, questionText) {
  const normalized = String(questionText || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${skill || 'general'}:${stageId || 'all'}:${normalized}`;
}

/**
 * Validates and normalizes a single Gemini-generated question before saving to Firestore.
 * Returns null if required fields are missing or malformed.
 */
export function validateGeneratedQuestion(raw, { stageLabel = 'General', stageId = 'classes-6-8', index = 0 } = {}) {
  if (!raw || typeof raw !== 'object') return null;

  const skill = LSRW_SKILLS.includes(String(raw.skill || '').toLowerCase())
    ? String(raw.skill).toLowerCase()
    : '';
  const type = VALID_QUESTION_TYPE_IDS.has(String(raw.type || '').toLowerCase())
    ? String(raw.type).toLowerCase()
    : '';
  const difficulty = VALID_DIFFICULTIES.has(String(raw.difficulty || '').toLowerCase())
    ? String(raw.difficulty).toLowerCase()
    : 'medium';

  const question = String(raw.question || '').trim().slice(0, 800);
  const topic = String(raw.topic || '').trim().slice(0, 100);
  const learningObjective = String(raw.learningObjective || '').trim().slice(0, 260);
  const evaluationCriteria = String(raw.evaluationCriteria || '').trim().slice(0, 320);
  const expectedAnswerGuidance = String(raw.expectedAnswerGuidance || '').trim().slice(0, 420);

  if (!skill || !type || question.length < 10 || !topic || !learningObjective || !evaluationCriteria || !expectedAnswerGuidance) {
    return null;
  }

  let options = [];
  let correctOptionIndex = -1;
  if (type === 'mcq' || (Array.isArray(raw.options) && raw.options.length >= 2)) {
    options = Array.isArray(raw.options)
      ? raw.options.map((o) => String(o || '').trim().slice(0, 200)).filter(Boolean).slice(0, 4)
      : [];
    if (type === 'mcq' && options.length < 3) {
      return null;
    }
    const idx = Number(raw.correctOptionIndex);
    correctOptionIndex = Number.isInteger(idx) && idx >= 0 && idx < options.length ? idx : 0;
  }

  const estimatedMinutes = Math.max(2, Math.min(20, Math.round(Number(raw.estimatedMinutes) || 4)));
  const context = String(raw.context || '').trim().slice(0, 1200);
  const rawId = String(raw.id || `q_${Date.now().toString(36)}_${index}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);

  return {
    id: rawId || `q_${index + 1}`,
    skill,
    type,
    topic,
    difficulty,
    classLabel: String(raw.classLabel || stageLabel).trim().slice(0, 80),
    stageId,
    question,
    context,
    options,
    correctOptionIndex,
    learningObjective,
    evaluationCriteria,
    expectedAnswerGuidance,
    estimatedMinutes,
    fingerprint: buildQuestionFingerprint(skill, stageId, question),
    status: 'pending',
    userAnswer: '',
    score: null,
    aiFeedback: null,
    completedAt: null,
  };
}

/**
 * Deduplicates validated questions against previously completed/seen fingerprints and each other.
 */
export function deduplicateQuestions(questions = [], avoidFingerprints = []) {
  const seen = new Set(Array.isArray(avoidFingerprints) ? avoidFingerprints.map((f) => String(f || '').trim()) : []);
  const unique = [];
  for (const q of questions) {
    if (!q || !q.fingerprint) continue;
    if (seen.has(q.fingerprint)) continue;
    seen.add(q.fingerprint);
    unique.push(q);
  }
  return unique;
}

export function shouldGenerateNewSession({ existingSession, expectedDateKey, uid }) {
  if (!existingSession) return true;
  if (existingSession.ownerId && uid && existingSession.ownerId !== uid) return true;
  if (existingSession.sessionDate !== expectedDateKey) return true;
  if (!Array.isArray(existingSession.questions) || existingSession.questions.length === 0) return true;
  return false;
}

export function computeSessionStats(questions = []) {
  const safe = Array.isArray(questions) ? questions : [];
  const totalCount = safe.length;
  const completed = safe.filter((q) => q && q.status === 'completed');
  const completedCount = completed.length;
  const scored = completed.filter((q) => typeof q.score === 'number');
  const averageScore =
    scored.length > 0
      ? Math.round(scored.reduce((sum, q) => sum + clampScore(q.score), 0) / scored.length)
      : 0;

  const skillBreakdown = {};
  for (const skill of LSRW_SKILLS) {
    const items = safe.filter((q) => q?.skill === skill);
    const done = items.filter((q) => q?.status === 'completed' && typeof q.score === 'number');
    skillBreakdown[skill] = {
      total: items.length,
      completed: done.length,
      averageScore:
        done.length > 0
          ? Math.round(done.reduce((sum, q) => sum + clampScore(q.score), 0) / done.length)
          : null,
    };
  }

  return {
    totalCount,
    completedCount,
    averageScore,
    isCompleted: totalCount > 0 && completedCount === totalCount,
    skillBreakdown,
  };
}
