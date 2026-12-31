import { resolveEducationStage } from './questionEngine.js';

const BASE_XP_BY_DIFFICULTY = {
  easy: 35,
  medium: 50,
  difficult: 75,
  adaptive: 50,
};

/**
 * Generates a deterministic Firestore doc ID for a student's daily mission set
 * matching firestore.rules (`^[a-zA-Z0-9_-]+$`).
 */
export function getMissionSessionDocId(uid, dateKey) {
  const safeUid = String(uid || 'anon').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  const safeDate = String(dateKey || '').replace(/[^0-9]/g, '').slice(0, 8);
  return `${safeUid}_${safeDate}_missions`;
}

/**
 * Awards XP strictly for verified, AI-evaluated submissions (never blind Mark Done clicks).
 */
export function computeMissionXp({ difficulty = 'medium', score = 0, baseXp = null, verified = false }) {
  if (!verified) return 0;
  const safeScore = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  if (safeScore < 35) return 0;

  const base = Number.isFinite(Number(baseXp)) && Number(baseXp) >= 15
    ? Math.min(120, Math.round(Number(baseXp)))
    : (BASE_XP_BY_DIFFICULTY[String(difficulty || 'medium').toLowerCase()] || 50);

  if (safeScore >= 85) return base + 15;
  if (safeScore >= 65) return base;
  return Math.max(15, Math.round(base * 0.7));
}

/**
 * Validates that a mission submission has both learner work and an AI evaluation before granting XP.
 */
export function validateMissionCompletion({ userSubmission, evaluation }) {
  const text = String(userSubmission || '').trim();
  if (text.length < 5) {
    return { valid: false, error: 'Please complete the mission activity before submitting.' };
  }
  if (!evaluation || typeof evaluation !== 'object' || typeof evaluation.score !== 'number') {
    return { valid: false, error: 'AI evaluation is required to verify completion and award XP.' };
  }
  return { valid: true, error: '' };
}

/**
 * Computes summary stats for a daily missions session.
 */
export function computeMissionSessionStats(missions = []) {
  const list = Array.isArray(missions) ? missions : [];
  const totalCount = list.length;
  const completed = list.filter((m) => m?.status === 'completed' && m?.verified === true);
  const completedCount = completed.length;
  const averageScore = completedCount > 0
    ? Math.round(completed.reduce((sum, m) => sum + (Number(m.score) || 0), 0) / completedCount)
    : 0;
  const xpEarned = completed.reduce((sum, m) => sum + (Number(m.xpAwarded) || 0), 0);
  const totalPossibleXp = list.reduce((sum, m) => sum + (Number(m.xpReward) || 50), 0);

  return {
    totalCount,
    completedCount,
    averageScore,
    xpEarned,
    totalPossibleXp,
    isCompleted: totalCount > 0 && completedCount === totalCount,
  };
}

function tokenizeWords(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

/**
 * Honest deterministic word-level comparison between target sentence and captured speech transcript.
 * Never fabricates acoustic or phoneme-level pronunciation scores.
 */
export function computeWordMatchReport(targetPhrase, spokenText) {
  const targetWords = tokenizeWords(targetPhrase);
  const spokenWords = tokenizeWords(spokenText);

  if (targetWords.length === 0) {
    return {
      matchPercent: 0,
      matchedCount: 0,
      targetCount: 0,
      missingWords: [],
      extraWords: [],
      matchedWords: [],
    };
  }

  const remainingSpoken = [...spokenWords];
  const matchedWords = [];
  const missingWords = [];

  for (const word of targetWords) {
    const idx = remainingSpoken.indexOf(word);
    if (idx !== -1) {
      matchedWords.push(word);
      remainingSpoken.splice(idx, 1);
    } else {
      missingWords.push(word);
    }
  }

  const matchPercent = Math.round((matchedWords.length / targetWords.length) * 100);
  return {
    matchPercent,
    matchedCount: matchedWords.length,
    targetCount: targetWords.length,
    missingWords,
    extraWords: remainingSpoken,
    matchedWords,
  };
}

/**
 * Normalizes a mistake into a stable deduplication key so repeating the same error
 * increments its frequency counter instead of creating duplicate entries.
 */
export function normalizeMistakeKey(category, original) {
  const cat = String(category || 'grammar').toLowerCase().replace(/[^a-z0-9]/g, '');
  const orig = String(original || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
  return `${cat}::${orig}`;
}

/**
 * Builds one unified, authorized learner profile snapshot shared by Daily Missions and all AI Learning Labs.
 */
export function buildStudentContextSnapshot({ profile, skillProfile, mistakes = [] }) {
  const stage = resolveEducationStage(profile?.educationStage, profile?.educationalCategory);
  const openMistakes = (Array.isArray(mistakes) ? mistakes : [])
    .filter((m) => m && !m.resolved)
    .sort((a, b) => (Number(b.occurrences) || 1) - (Number(a.occurrences) || 1))
    .slice(0, 5)
    .map((m) => `${m.category}: "${m.original}" -> "${m.corrected}"`);

  return {
    stageId: stage.id,
    stageLabel: stage.label,
    ageGroup: stage.ageGroup,
    programme: stage.programme,
    preferredLanguage: profile?.preferredLanguage || 'English',
    learningGoals: Array.isArray(profile?.learningGoals) ? profile.learningGoals.slice(0, 5) : [],
    listeningLevel: skillProfile?.listeningLevel || 'Beginner',
    speakingLevel: skillProfile?.speakingLevel || 'Beginner',
    readingLevel: skillProfile?.readingLevel || 'Beginner',
    writingLevel: skillProfile?.writingLevel || 'Beginner',
    listeningScore: Number(skillProfile?.listeningScore) || 0,
    speakingScore: Number(skillProfile?.speakingScore) || 0,
    readingScore: Number(skillProfile?.readingScore) || 0,
    writingScore: Number(skillProfile?.writingScore) || 0,
    recentMistakes: openMistakes,
  };
}

/**
 * Generates deterministic multiple-choice quiz questions strictly from the student's actual vocabulary deck.
 */
export function generateVocabQuizQuestions(deck = [], maxCount = 5) {
  const valid = (Array.isArray(deck) ? deck : []).filter((w) => w && w.word && w.meaning);
  if (valid.length < 2) return [];

  const picked = valid.slice(0, Math.min(maxCount, valid.length));
  return picked.map((entry, idx) => {
    const distractors = valid
      .filter((other) => other.word.toLowerCase() !== entry.word.toLowerCase())
      .map((other) => other.meaning);

    // Deterministic rotation for reproducible distractors without Math.random instability
    const chosenDistractors = [];
    for (let i = 0; i < distractors.length && chosenDistractors.length < 3; i += 1) {
      chosenDistractors.push(distractors[(idx + i) % distractors.length]);
    }

    const options = [...chosenDistractors];
    const correctIndex = idx % (options.length + 1);
    options.splice(correctIndex, 0, entry.meaning);

    return {
      id: `vq_${entry.id || idx}`,
      word: entry.word,
      pronunciation: entry.pronunciation || '',
      prompt: `What does "${entry.word}" mean?`,
      options,
      correctIndex,
      correctMeaning: entry.meaning,
      example: entry.example || '',
    };
  });
}

/**
 * Formats a Firestore timestamp or ISO string into a readable short date label.
 */
export function formatShortDate(value) {
  if (!value) return 'Recently';
  try {
    const date = typeof value?.toDate === 'function' ? value.toDate() : new Date(value);
    if (Number.isNaN(date.getTime())) return 'Recently';
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Recently';
  }
}

const ORDERED_LSRW_SKILLS = ['listening', 'speaking', 'reading', 'writing'];
const VALID_MISSION_DIFFS = new Set(['easy', 'medium', 'difficult']);

function clampMissionText(value, maxLen = 260) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Validates and normalizes AI-generated daily missions so every returned mission
 * has a valid unique LSRW skill slot, required prompt/instructions, and passage
 * where needed for listening/reading.
 */
export function normalizeDailyMissions(rawMissions, { dateKey = '', seed = 0 } = {}) {
  const list = Array.isArray(rawMissions) ? rawMissions : [];
  if (list.length === 0) return [];

  const safeDate = String(dateKey || '').replace(/[^0-9]/g, '').slice(0, 8) || 'today';
  const safeSeed = Math.abs(Number.isFinite(Number(seed)) ? Math.trunc(Number(seed)) : 0);
  const usedSkills = new Set();
  const seenTitles = new Set();
  const normalized = [];

  for (let i = 0; i < list.length && normalized.length < 4; i += 1) {
    const m = list[i];
    if (!m || typeof m !== 'object') continue;

    const rawSkill = String(m.skill || '').toLowerCase().trim();
    let skill = ORDERED_LSRW_SKILLS.includes(rawSkill) && !usedSkills.has(rawSkill)
      ? rawSkill
      : ORDERED_LSRW_SKILLS.find((s) => !usedSkills.has(s));
    if (!skill) break;

    const title = clampMissionText(m.title, 110);
    const prompt = clampMissionText(m.prompt, 420);
    if (title.length < 3 || prompt.length < 8) continue;

    const titleKey = title.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (titleKey && seenTitles.has(titleKey)) continue;

    const passage = clampMissionText(m.passage, 900);
    if ((skill === 'listening' || skill === 'reading') && passage.length < 20) {
      continue;
    }

    const difficulty = VALID_MISSION_DIFFS.has(String(m.difficulty || '').toLowerCase().trim())
      ? String(m.difficulty).toLowerCase().trim()
      : 'medium';

    usedSkills.add(skill);
    if (titleKey) seenTitles.add(titleKey);

    normalized.push({
      id: `m_${safeDate}_${skill}_${normalized.length}_${safeSeed % 9973}`,
      fingerprint: `mission_${skill}_${titleKey.slice(0, 28) || normalized.length}`,
      title,
      description: clampMissionText(m.description, 260) || `Personalized ${skill} practice mission.`,
      skill,
      difficulty,
      instructions: clampMissionText(m.instructions, 320) || `Complete this ${skill} activity carefully and submit your response for AI feedback.`,
      prompt,
      passage: skill === 'listening' || skill === 'reading' ? passage : '',
      estimatedMinutes: Math.max(3, Math.min(20, Math.round(Number(m.estimatedMinutes) || 6))),
      xpReward: Math.max(35, Math.min(85, Math.round(Number(m.xpReward) || 50))),
      sampleHint: clampMissionText(m.sampleHint, 180),
      status: 'pending',
      verified: false,
      score: null,
      xpAwarded: 0,
      userAnswer: '',
      aiFeedback: null,
    });
  }

  // Keep consistent L -> S -> R -> W order
  return normalized.sort(
    (a, b) => ORDERED_LSRW_SKILLS.indexOf(a.skill) - ORDERED_LSRW_SKILLS.indexOf(b.skill)
  );
}

/**
 * Merges refreshed missions with today's existing missions so already completed
 * & verified mission records are preserved during a partial-day refresh.
 * If all 4 existing missions are already verified, returns the fresh batch and
 * lists the completed records separately so history is never lost.
 */
export function mergeRefreshedMissions(existingMissions = [], freshMissions = []) {
  const existing = Array.isArray(existingMissions) ? existingMissions : [];
  const fresh = Array.isArray(freshMissions) ? freshMissions : [];
  const completedExisting = existing.filter((m) => m?.status === 'completed' && m?.verified === true);

  if (completedExisting.length === 0) {
    return { merged: fresh, preservedCompleted: [] };
  }

  if (completedExisting.length >= 4 && fresh.length > 0) {
    return { merged: fresh, preservedCompleted: completedExisting };
  }

  const completedBySkill = new Map();
  for (const m of completedExisting) {
    if (m?.skill && !completedBySkill.has(m.skill)) {
      completedBySkill.set(m.skill, m);
    }
  }

  const merged = [];
  const freshBySkill = new Map();
  for (const m of fresh) {
    if (m?.skill && !freshBySkill.has(m.skill)) {
      freshBySkill.set(m.skill, m);
    }
  }

  for (const skill of ORDERED_LSRW_SKILLS) {
    if (completedBySkill.has(skill)) {
      merged.push(completedBySkill.get(skill));
    } else if (freshBySkill.has(skill)) {
      merged.push(freshBySkill.get(skill));
    }
  }

  // Include any extra unexpected slots gracefully
  if (merged.length === 0) {
    return { merged: fresh.length > 0 ? fresh : existing, preservedCompleted: completedExisting };
  }

  return { merged, preservedCompleted: completedExisting };
}

/**
 * Converts raw runtime, network, JSON, database, or Gemini API errors into
 * clear, user-friendly messages without exposing internal stack traces or secrets.
 */
export function formatUserFriendlyMissionError(err, contextLabel = 'your daily missions') {
  const raw = String(err?.message || err || '').trim();
  const lower = raw.toLowerCase();

  if (!raw) {
    return `Could not load ${contextLabel} right now. Please tap Retry.`;
  }
  if (lower.includes('computeseed') || lower.includes('is not defined') || lower.includes('seed')) {
    return `Could not personalize ${contextLabel} right now. Please tap Retry to try again.`;
  }
  if (lower.includes('profile') || lower.includes('sign in') || lower.includes('auth')) {
    return raw.includes('Please sign in')
      ? raw
      : 'Please check your sign-in status and learner profile, then tap Retry.';
  }
  if (lower.includes('unexpected token') || lower.includes('json') || lower.includes('unreadable response')) {
    return `The AI returned an incomplete response while building ${contextLabel}. Please tap Retry.`;
  }
  if (lower.includes('failed to fetch') || lower.includes('network') || lower.includes('offline') || lower.includes('err_internet')) {
    return 'Network connection issue. Check your internet connection and tap Retry.';
  }
  if (lower.includes('quota') || lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'The AI service is temporarily busy (rate limit reached). Please wait a moment and tap Retry.';
  }
  if (lower.includes('timed out') || lower.includes('timeout')) {
    return `Generating ${contextLabel} took too long. Please tap Retry.`;
  }
  if (lower.includes('firestore') || lower.includes('permission-denied') || lower.includes('database')) {
    return `Could not save or load ${contextLabel} from your account right now. Please tap Retry.`;
  }
  if (lower.includes('empty') || lower.includes('valid daily missions') || lower.includes('valid unique set')) {
    return `We could not build a fresh set for ${contextLabel} this time. Please tap Retry.`;
  }

  return raw.length <= 180
    ? raw
    : `Could not load ${contextLabel} right now. Please tap Retry.`;
}
