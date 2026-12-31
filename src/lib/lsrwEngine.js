export const PROFICIENCY_LEVELS = [
  'Beginner',
  'Elementary',
  'Intermediate',
  'Upper Intermediate',
  'Advanced',
];

export const SKILLS = ['listening', 'speaking', 'reading', 'writing'];

export const SUPPORTED_LANGUAGES = ['English', 'Telugu', 'Hindi', 'Tamil', 'Kannada', 'Malayalam', 'Marathi'];

export const ROLE_META = {
  super_admin: { label: 'Super Admin', home: '/super-admin' },
  school_admin: { label: 'School Admin', home: '/school-admin' },
  college_admin: { label: 'College Admin', home: '/college-admin' },
  teacher: { label: 'Teacher / Faculty', home: '/teacher' },
  parent: { label: 'Parent / Guardian', home: '/parent' },
  student: { label: 'Student', home: '/student' },
  learner: { label: 'Individual Learner', home: '/learner' },
  guest: { label: 'Guest', home: '/student' },
};

export const SELF_REGISTER_ROLES = [
  { id: 'student', label: 'Student', description: 'Classes 1–12, Intermediate, UG & PG learners.' },
  { id: 'learner', label: 'Individual Learner', description: 'Graduates, job seekers, and working professionals.' },
  { id: 'parent', label: 'Parent / Guardian', description: 'Track verified children and weekly LSRW reports.' },
];

export function scoreToLevel(score) {
  const n = Number(score);
  if (!Number.isFinite(n) || n < 30) return 'Beginner';
  if (n < 50) return 'Elementary';
  if (n < 70) return 'Intermediate';
  if (n < 86) return 'Upper Intermediate';
  return 'Advanced';
}

export function levelToIndex(level) {
  const idx = PROFICIENCY_LEVELS.indexOf(level);
  return idx >= 0 ? idx : 0;
}

export function evaluatePlacementAnswers(questions, answers) {
  const buckets = {
    listening: { earned: 0, total: 0 },
    speaking: { earned: 0, total: 0 },
    reading: { earned: 0, total: 0 },
    writing: { earned: 0, total: 0 },
  };

  for (const q of questions) {
    if (!buckets[q.skill]) continue;
    buckets[q.skill].total += 1;
    if (answers[q.id] === q.correctIndex) {
      buckets[q.skill].earned += 1;
    }
  }

  const listeningScore = buckets.listening.total
    ? Math.round((buckets.listening.earned / buckets.listening.total) * 100)
    : 0;
  const speakingScore = buckets.speaking.total
    ? Math.round((buckets.speaking.earned / buckets.speaking.total) * 100)
    : 0;
  const readingScore = buckets.reading.total
    ? Math.round((buckets.reading.earned / buckets.reading.total) * 100)
    : 0;
  const writingScore = buckets.writing.total
    ? Math.round((buckets.writing.earned / buckets.writing.total) * 100)
    : 0;

  return {
    listeningScore,
    speakingScore,
    readingScore,
    writingScore,
    listeningLevel: scoreToLevel(listeningScore),
    speakingLevel: scoreToLevel(speakingScore),
    readingLevel: scoreToLevel(readingScore),
    writingLevel: scoreToLevel(writingScore),
  };
}

export function detectLearningGaps(profile) {
  const items = [
    { skill: 'listening', label: 'Listening', score: profile.listeningScore ?? 0, level: profile.listeningLevel || 'Beginner' },
    { skill: 'speaking', label: 'Speaking', score: profile.speakingScore ?? 0, level: profile.speakingLevel || 'Beginner' },
    { skill: 'reading', label: 'Reading', score: profile.readingScore ?? 0, level: profile.readingLevel || 'Beginner' },
    { skill: 'writing', label: 'Writing', score: profile.writingScore ?? 0, level: profile.writingLevel || 'Beginner' },
  ];

  const avg = items.reduce((sum, item) => sum + item.score, 0) / items.length;
  const sorted = [...items].sort((a, b) => a.score - b.score);
  const gaps = sorted
    .filter((item) => item.score < 55 || avg - item.score >= 15)
    .map((item) => ({
      ...item,
      severity: item.score < 35 ? 'High priority' : 'Needs focus',
      recommendation: getSkillRecommendation(item.skill, item.level),
    }));

  return {
    averageScore: Math.round(avg),
    weakestSkill: sorted[0].skill,
    strongestSkill: sorted[sorted.length - 1].skill,
    gaps,
  };
}

function getSkillRecommendation(skill, level) {
  const map = {
    listening: `Complete 2 short audio stories and summarize one key idea at ${level} pace.`,
    speaking: `Practise one real-life Conversation Simulator roleplay and 3 pronunciation drills daily.`,
    reading: `Read a timed passage today, answer comprehension questions, and save 3 new words.`,
    writing: `Draft a short paragraph or email and run the AI Writing Assistant to check clarity.`,
  };
  return map[skill] || 'Practise 15 minutes daily across all four LSRW skills.';
}

export function generateStudyPlan(profile) {
  const analysis = detectLearningGaps(profile);
  const focus = analysis.weakestSkill;
  const weeklyGoalMinutes = analysis.averageScore < 50 ? 180 : analysis.averageScore < 75 ? 150 : 120;

  const schedule = [
    { day: 'Monday', skill: focus, task: `Focused ${focus} fundamentals & AI tutor check-in`, minutes: 25 },
    { day: 'Tuesday', skill: 'listening', task: 'Everyday conversation listening + summary quiz', minutes: 20 },
    { day: 'Wednesday', skill: 'speaking', task: 'Real-life scenario roleplay & pronunciation lab', minutes: 25 },
    { day: 'Thursday', skill: 'reading', task: 'Timed reading passage & vocabulary deck review', minutes: 20 },
    { day: 'Friday', skill: 'writing', task: 'Guided paragraph or email with AI grammar review', minutes: 25 },
    { day: 'Saturday', skill: focus, task: `Weekly challenge & StoryWorld practice (${focus})`, minutes: 20 },
    { day: 'Sunday', skill: 'vocabulary', task: 'Spaced-repetition revision & Mistake Memory audit', minutes: 15 },
  ];

  return {
    focusSkill: focus,
    weeklyGoalMinutes,
    summary: `Prioritize ${focus} (${profile[`${focus}Level`] || 'Beginner'}) while maintaining your strongest skill (${analysis.strongestSkill}). Target ${weeklyGoalMinutes} minutes this week.`,
    schedule,
  };
}

/**
 * SM-2 Spaced Repetition calculation.
 * quality: 0 (Forgot) .. 5 (Effortless)
 */
export function calculateNextReview({ repetitions = 0, intervalDays = 0, easeFactor = 2.5 }, quality) {
  const q = Math.max(0, Math.min(5, Math.round(Number(quality) || 0)));
  let nextReps = repetitions;
  let nextInterval = intervalDays;
  let nextEase = easeFactor + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02));
  if (nextEase < 1.3) nextEase = 1.3;
  nextEase = Math.round(nextEase * 100) / 100;

  if (q < 3) {
    nextReps = 0;
    nextInterval = 1;
  } else {
    nextReps = repetitions + 1;
    if (nextReps === 1) nextInterval = 1;
    else if (nextReps === 2) nextInterval = 6;
    else nextInterval = Math.max(1, Math.round(intervalDays * nextEase));
  }

  const nextReviewDate = new Date(Date.now() + nextInterval * 24 * 60 * 60 * 1000).toISOString();
  return {
    repetitions: nextReps,
    intervalDays: nextInterval,
    easeFactor: nextEase,
    nextReviewAt: nextReviewDate,
  };
}

export function calculateReadingWpm(wordCount, elapsedSeconds) {
  const words = Math.max(0, Number(wordCount) || 0);
  const seconds = Math.max(1, Number(elapsedSeconds) || 1);
  return Math.round((words / seconds) * 60);
}

export function clampScore(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

export function levelToCefrEstimate(level) {
  const map = {
    Beginner: 'A1',
    Elementary: 'A2',
    Intermediate: 'B1',
    'Upper Intermediate': 'B2',
    Advanced: 'C1–C2',
  };
  return map[level] || 'A1';
}

export function buildSkillMasteryMap(profile) {
  const entries = [
    { id: 'listening', label: 'Listening', score: clampScore(profile?.listeningScore), level: profile?.listeningLevel || 'Beginner' },
    { id: 'speaking', label: 'Speaking', score: clampScore(profile?.speakingScore), level: profile?.speakingLevel || 'Beginner' },
    { id: 'reading', label: 'Reading', score: clampScore(profile?.readingScore), level: profile?.readingLevel || 'Beginner' },
    { id: 'writing', label: 'Writing', score: clampScore(profile?.writingScore), level: profile?.writingLevel || 'Beginner' },
  ];

  return entries.map((item) => {
    const status = item.score >= 78 ? 'Mastered' : item.score >= 48 ? 'In Progress' : 'Needs Attention';
    const nextMilestone =
      item.score >= 86
        ? 'Maintain fluency through debates and career scenarios'
        : item.score >= 70
          ? 'Reach Advanced level (86%+)'
          : item.score >= 50
            ? 'Reach Upper Intermediate (70%+)'
            : item.score >= 30
              ? 'Reach Intermediate (50%+)'
              : 'Reach Elementary (30%+)';
    return {
      ...item,
      cefrEstimate: levelToCefrEstimate(item.level),
      status,
      nextMilestone,
    };
  });
}
