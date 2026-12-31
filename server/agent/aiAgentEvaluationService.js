const VALID_DIFFICULTIES = new Set(['Easy', 'Medium', 'Difficult']);
const VALID_SKILLS = new Set(['Listening', 'Speaking', 'Reading', 'Writing', 'Grammar', 'Vocabulary']);
const VALID_MISTAKE_CATEGORIES = new Set([
  'None',
  'Grammar',
  'Verb Tense',
  'Subject-Verb Agreement',
  'Prepositions',
  'Articles',
  'Vocabulary',
  'Word Order',
  'Sentence Structure',
  'Punctuation',
  'Clarity',
]);

const VALID_ROUTES = new Set([
  '/lsrw/listening',
  '/lsrw/speaking',
  '/lsrw/reading',
  '/lsrw/writing',
  '/missions',
  '/curriculum',
  '/ai/tutor',
  '/ai/live-voice',
  '/ai/vocabulary',
  '/ai/mistakes',
  '/ai/simulator',
  '/ai/storyworld',
  '/ai/debate',
]);

function str(val, max = 500, fallback = '') {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed ? trimmed.slice(0, max) : fallback;
}

/**
 * Strips markdown code fences if a model wraps JSON output, parses strictly,
 * and validates that the parsed value is a JSON object with required keys.
 */
export function extractAndValidateJson(rawText, requiredKeys = []) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    const err = new Error('AI Agent returned an empty response.');
    err.status = 502;
    err.code = 'AGENT_INVALID_JSON';
    throw err;
  }

  let parsed = null;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    // Attempt extraction of outermost JSON object if extra prose surrounded it
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        parsed = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        parsed = null;
      }
    }
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    const err = new Error('AI Agent returned malformed JSON that failed validation.');
    err.status = 502;
    err.code = 'AGENT_INVALID_JSON';
    throw err;
  }

  for (const key of requiredKeys) {
    if (!(key in parsed) || parsed[key] === undefined || parsed[key] === null) {
      const err = new Error(`AI Agent response was missing required field "${key}".`);
      err.status = 502;
      err.code = 'AGENT_SCHEMA_MISMATCH';
      throw err;
    }
  }

  return parsed;
}

/**
 * Normalizes and validates a centralized AI Agent chat response into a guaranteed shape.
 */
export function normalizeAgentChatResponse(rawParsed, fallbackSkill = 'Speaking') {
  const message = str(rawParsed?.message || rawParsed?.reply, 1200);
  if (!message) {
    const err = new Error('AI Agent response did not include a teaching message.');
    err.status = 502;
    err.code = 'AGENT_EMPTY_MESSAGE';
    throw err;
  }

  const difficulty = VALID_DIFFICULTIES.has(rawParsed?.difficulty) ? rawParsed.difficulty : 'Medium';
  const learningSkill = VALID_SKILLS.has(rawParsed?.learningSkill)
    ? rawParsed.learningSkill
    : VALID_SKILLS.has(fallbackSkill)
      ? fallbackSkill
      : 'Speaking';
  const mistakeCategory = VALID_MISTAKE_CATEGORIES.has(rawParsed?.mistakeCategory)
    ? rawParsed.mistakeCategory
    : 'None';
  const rawCorrected = str(rawParsed?.correctedSentence || rawParsed?.correction, 400, 'None');
  const correctedSentence = rawCorrected.toLowerCase() === 'none' ? 'None' : rawCorrected;

  const vocabularySuggestions = Array.isArray(rawParsed?.vocabularySuggestions)
    ? rawParsed.vocabularySuggestions.slice(0, 4).map((v) => str(String(v || ''), 120)).filter(Boolean)
    : [];

  return {
    message,
    reply: message,
    correctedSentence,
    explanation: str(rawParsed?.explanation, 500, ''),
    mistakeCategory,
    suggestedAlternative: str(rawParsed?.suggestedAlternative || rawParsed?.betterVersion, 400, ''),
    followUpQuestion: str(rawParsed?.followUpQuestion, 300, ''),
    recommendedActivity: str(rawParsed?.recommendedActivity, 160, ''),
    difficulty,
    learningSkill,
    vocabularySuggestions,
    pronunciationTips: str(rawParsed?.pronunciationTips, 260, ''),
  };
}

/**
 * Validates and normalizes a personalized 7-day Study Plan returned by the AI Agent.
 */
export function normalizeStudyPlanResponse(rawParsed, fallbackFocus = 'Balanced', fallbackHours = 4) {
  const daysRaw = Array.isArray(rawParsed?.days) ? rawParsed.days : [];
  if (daysRaw.length === 0) {
    const err = new Error('AI Agent study plan did not include any daily schedule items.');
    err.status = 502;
    err.code = 'AGENT_SCHEMA_MISMATCH';
    throw err;
  }

  const days = daysRaw.slice(0, 7).map((item, idx) => ({
    day: str(item?.day, 24, `Day ${idx + 1}`),
    theme: str(item?.theme, 120, 'Focused English Practice'),
    skill: VALID_SKILLS.has(item?.skill) ? item.skill : 'Speaking',
    difficulty: VALID_DIFFICULTIES.has(item?.difficulty) ? item.difficulty : 'Medium',
    durationMinutes: Math.max(10, Math.min(180, Math.round(Number(item?.durationMinutes) || 25))),
    activityTitle: str(item?.activityTitle, 140, 'Guided Practice Session'),
    instructions: str(item?.instructions, 320, 'Complete one short guided exercise and review your feedback.'),
    recommendedRoute: VALID_ROUTES.has(item?.recommendedRoute) ? item.recommendedRoute : '/missions',
    goalCheck: str(item?.goalCheck, 200, 'Complete the exercise and save at least one takeaway.'),
  }));

  return {
    planTitle: str(rawParsed?.planTitle, 120, 'Personalized 7-Day English Plan'),
    summary: str(rawParsed?.summary, 420, 'A balanced weekly plan adapted to your level and goals.'),
    weeklyFocusSkill: str(rawParsed?.weeklyFocusSkill, 40, fallbackFocus),
    estimatedHoursPerWeek: Math.max(1, Math.min(28, Number(rawParsed?.estimatedHoursPerWeek) || fallbackHours)),
    priorityAreas: Array.isArray(rawParsed?.priorityAreas)
      ? rawParsed.priorityAreas.slice(0, 5).map((p) => str(String(p || ''), 100)).filter(Boolean)
      : [],
    days,
    coachTip: str(rawParsed?.coachTip, 260, 'Practice a little every day — steady consistency builds lasting fluency.'),
  };
}

/**
 * Safely clamps numeric score fields into 0..100.
 */
export function clampScore(value, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}
