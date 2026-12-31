const ALLOWED_LANGUAGES = new Set(['English', 'Telugu', 'Hindi', 'Tamil', 'Kannada', 'Malayalam', 'Marathi']);
const ALLOWED_LEVELS = new Set(['Beginner', 'Elementary', 'Intermediate', 'Upper Intermediate', 'Advanced']);

function clampStr(val, max = 140) {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, max);
}

function safeLevel(level) {
  const clean = clampStr(level, 32);
  return ALLOWED_LEVELS.has(clean) ? clean : 'Intermediate';
}

function safeLang(lang) {
  const clean = clampStr(lang, 32);
  return ALLOWED_LANGUAGES.has(clean) ? clean : 'English';
}

/**
 * Extracts strictly authorized learner context fields for the AI Agent.
 * Explicitly strips any administrative, credential, token, or private email fields.
 */
export function buildAuthorizedLearnerContext(rawContext = {}, authUser = {}) {
  const src = rawContext && typeof rawContext === 'object' ? rawContext : {};
  const recentMistakes = Array.isArray(src.recentMistakes)
    ? src.recentMistakes.slice(0, 6).map((m) => clampStr(String(m || ''), 160)).filter(Boolean)
    : [];
  const learningGoals = Array.isArray(src.learningGoals)
    ? src.learningGoals.slice(0, 6).map((g) => clampStr(String(g || ''), 60)).filter(Boolean)
    : [];
  const vocabularyWeaknesses = Array.isArray(src.vocabularyWeaknesses)
    ? src.vocabularyWeaknesses.slice(0, 8).map((w) => clampStr(String(w || ''), 40)).filter(Boolean)
    : [];
  const recentActivities = Array.isArray(src.recentActivities)
    ? src.recentActivities.slice(0, 6).map((a) => clampStr(String(a || ''), 100)).filter(Boolean)
    : [];

  return {
    learnerRef: clampStr(String(authUser?.uid || 'learner'), 24).slice(0, 12),
    displayName: clampStr(src.displayName || 'Learner', 60) || 'Learner',
    stageLabel: clampStr(src.stageLabel || src.educationStage || 'Classes 9–10', 60),
    ageGroup: clampStr(src.ageGroup || 'Students', 40),
    programme: clampStr(src.programme || 'General English', 80),
    preferredLanguage: safeLang(src.preferredLanguage),
    listeningLevel: safeLevel(src.listeningLevel),
    speakingLevel: safeLevel(src.speakingLevel),
    readingLevel: safeLevel(src.readingLevel),
    writingLevel: safeLevel(src.writingLevel),
    listeningScore: Math.max(0, Math.min(100, Math.round(Number(src.listeningScore) || 0))),
    speakingScore: Math.max(0, Math.min(100, Math.round(Number(src.speakingScore) || 0))),
    readingScore: Math.max(0, Math.min(100, Math.round(Number(src.readingScore) || 0))),
    writingScore: Math.max(0, Math.min(100, Math.round(Number(src.writingScore) || 0))),
    learningGoals,
    recentMistakes,
    vocabularyWeaknesses,
    recentActivities,
    completedExercisesCount: Math.max(0, Math.min(100000, Math.round(Number(src.completedExercisesCount) || 0))),
  };
}

/**
 * Formats compact authorized learner context text for prompt injection-safe inclusion.
 */
export function formatContextSummary(ctx) {
  const lines = [
    `Student Name: ${ctx.displayName}`,
    `Stage: ${ctx.stageLabel} (${ctx.ageGroup}, ${ctx.programme})`,
    `Explanation Language: ${ctx.preferredLanguage}`,
    `LSRW Proficiency: Listening ${ctx.listeningLevel} (${ctx.listeningScore}%), Speaking ${ctx.speakingLevel} (${ctx.speakingScore}%), Reading ${ctx.readingLevel} (${ctx.readingScore}%), Writing ${ctx.writingLevel} (${ctx.writingScore}%)`,
    `Goals: ${ctx.learningGoals.length ? ctx.learningGoals.join(', ') : 'Balanced everyday fluency'}`,
    `Completed Exercises: ${ctx.completedExercisesCount}`,
  ];
  if (ctx.recentMistakes.length) {
    lines.push(`Recurring Mistakes: ${ctx.recentMistakes.join(' | ')}`);
  }
  if (ctx.vocabularyWeaknesses.length) {
    lines.push(`Vocabulary to Reinforce: ${ctx.vocabularyWeaknesses.join(', ')}`);
  }
  if (ctx.recentActivities.length) {
    lines.push(`Recent Activities: ${ctx.recentActivities.join(' | ')}`);
  }
  return lines.join('\n');
}
