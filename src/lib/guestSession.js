export const GUEST_UID_PREFIX = 'guest_';
export const GUEST_TOKEN_PREFIX = 'ssg1.';

let activeGuestSession = null;
let guestTokenRefresher = null;

// Ephemeral JS-memory-only stores for Guests (zero DB, zero localStorage, zero sessionStorage).
const createEmptyGuestStore = () => ({
  activities: [],
  mistakes: [],
  vocabulary: [],
  conversations: [],
  stories: [],
  questionHistory: new Map(),
  lsrwActivities: new Map(),
  lsrwTitles: new Map(),
  dailySessions: new Map(),
  moduleSessions: new Map(),
});

let guestStore = createEmptyGuestStore();

export function isGuestUid(uid) {
  return typeof uid === 'string' && uid.startsWith(GUEST_UID_PREFIX);
}

export function isGuestUser(user) {
  if (!user) return false;
  return Boolean(user.isGuest || user.role === 'guest' || isGuestUid(user.uid));
}

export function getGuestSession() {
  return activeGuestSession ? { ...activeGuestSession } : null;
}

export function isGuestSessionActive() {
  return Boolean(activeGuestSession?.token && activeGuestSession?.uid);
}

export function setGuestSession(session) {
  if (!session || typeof session.token !== 'string' || !isGuestUid(session.uid)) {
    throw new Error('Invalid guest session payload.');
  }
  const switchingUid = activeGuestSession?.uid && activeGuestSession.uid !== session.uid;
  activeGuestSession = {
    uid: session.uid,
    token: session.token,
    expiresAt: session.expiresAt || '',
    expMs: Number(session.expMs) || 0,
  };
  if (switchingUid || !guestStore) {
    guestStore = createEmptyGuestStore();
  }
  return getGuestSession();
}

export function clearGuestSession() {
  activeGuestSession = null;
  guestStore = createEmptyGuestStore();
}

export function registerGuestTokenRefresher(fn) {
  guestTokenRefresher = typeof fn === 'function' ? fn : null;
}

export async function refreshGuestSessionToken() {
  if (!activeGuestSession) {
    throw new Error('Guest session is not active.');
  }
  if (typeof guestTokenRefresher === 'function') {
    const next = await guestTokenRefresher();
    if (next?.token) return next.token;
  }
  throw new Error('Could not refresh guest session. Please continue as guest again.');
}

// --- Ephemeral In-Memory Cache Helpers (never touch localStorage / sessionStorage) ---

export function guestCacheGet(bucketName, key) {
  const bucket = guestStore[bucketName];
  if (!(bucket instanceof Map)) return null;
  return bucket.has(key) ? bucket.get(key) : null;
}

export function guestCacheSet(bucketName, key, value) {
  const bucket = guestStore[bucketName];
  if (!(bucket instanceof Map)) return;
  bucket.set(key, value);
}

export function guestCacheDelete(bucketName, key) {
  const bucket = guestStore[bucketName];
  if (!(bucket instanceof Map)) return;
  bucket.delete(key);
}

// --- Ephemeral In-Memory Learning Records for Active Guest Visit ---

export function getGuestActivities() {
  return [...guestStore.activities];
}

export function addGuestActivity({ skill, title, minutes = 5, score = 0 }) {
  const entry = {
    id: `guest_act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    skill: String(skill || 'ai_tutor'),
    title: String(title || 'Learning Activity').slice(0, 140),
    minutes: Math.max(1, Math.min(360, Math.round(Number(minutes) || 5))),
    score: Math.max(0, Math.min(100, Math.round(Number(score) || 0))),
    createdAt: new Date().toISOString(),
  };
  guestStore.activities = [entry, ...guestStore.activities].slice(0, 60);
  return entry;
}

export function getGuestMistakes() {
  return [...guestStore.mistakes];
}

export function addOrIncrementGuestMistake({ category, original, corrected, explanation = '' }, normKeyFn) {
  const cleanOriginal = String(original || '').trim().slice(0, 400);
  const cleanCorrected = String(corrected || '').trim().slice(0, 400);
  const cleanCategory = String(category || 'Grammar').trim().slice(0, 80);
  if (!cleanOriginal || !cleanCorrected) return null;

  const targetKey = typeof normKeyFn === 'function'
    ? normKeyFn(cleanCategory, cleanOriginal)
    : `${cleanCategory.toLowerCase()}::${cleanOriginal.toLowerCase()}`;

  const idx = guestStore.mistakes.findIndex((m) => {
    const key = typeof normKeyFn === 'function'
      ? normKeyFn(m.category, m.original)
      : `${String(m.category).toLowerCase()}::${String(m.original).toLowerCase()}`;
    return key === targetKey;
  });

  const nowIso = new Date().toISOString();
  if (idx >= 0) {
    const prev = guestStore.mistakes[idx];
    const nextCount = Math.min(1000, (Number(prev.occurrences) || 1) + 1);
    guestStore.mistakes[idx] = {
      ...prev,
      occurrences: nextCount,
      resolved: false,
      lastSeenAt: nowIso,
    };
    return { id: prev.id, deduplicated: true, occurrences: nextCount };
  }

  const item = {
    id: `guest_mk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    category: cleanCategory,
    original: cleanOriginal,
    corrected: cleanCorrected,
    explanation: String(explanation || '').slice(0, 500),
    occurrences: 1,
    resolved: false,
    lastSeenAt: nowIso,
    createdAt: nowIso,
  };
  guestStore.mistakes = [item, ...guestStore.mistakes].slice(0, 80);
  return { id: item.id, deduplicated: false, occurrences: 1 };
}

export function updateGuestMistake(mistakeId, patch = {}) {
  if (!mistakeId) return;
  guestStore.mistakes = guestStore.mistakes.map((m) =>
    m.id === mistakeId ? { ...m, ...patch } : m,
  );
}

export function getGuestVocabulary() {
  return [...guestStore.vocabulary];
}

export function addGuestVocabulary(entry) {
  if (!entry?.word || !entry?.meaning) return null;
  const item = {
    id: `guest_voc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    word: String(entry.word).trim().slice(0, 80),
    meaning: String(entry.meaning).trim().slice(0, 300),
    example: String(entry.example || '').trim().slice(0, 300),
    synonyms: Array.isArray(entry.synonyms) ? entry.synonyms.slice(0, 6).map(String) : [],
    antonyms: Array.isArray(entry.antonyms) ? entry.antonyms.slice(0, 6).map(String) : [],
    pronunciation: String(entry.pronunciation || '').trim().slice(0, 80),
    intervalDays: 1,
    repetitions: 0,
    easeFactor: 2.5,
    nextReviewAt: new Date().toISOString(),
    createdAt: new Date().toISOString(),
  };
  guestStore.vocabulary = [item, ...guestStore.vocabulary].slice(0, 120);
  return item;
}

export function updateGuestVocabularyReview(wordId, nextReview = {}) {
  if (!wordId) return;
  guestStore.vocabulary = guestStore.vocabulary.map((item) =>
    item.id === wordId ? { ...item, ...nextReview } : item,
  );
}

export function getGuestConversations(mode = null) {
  return guestStore.conversations.filter((item) => (!mode ? true : item.mode === mode));
}

export function addGuestConversation({ mode = 'tutor', title = 'Practice Session', language = 'English', summary = '' }) {
  const item = {
    id: `guest_conv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    mode,
    title: String(title || 'Practice Session').slice(0, 160),
    language: String(language || 'English').slice(0, 32),
    summary: String(summary || '').slice(0, 800),
    createdAt: new Date().toISOString(),
  };
  guestStore.conversations = [item, ...guestStore.conversations].slice(0, 40);
  return item.id;
}

export function getGuestStories() {
  return [...guestStore.stories];
}

export function saveGuestStory(story) {
  if (!story?.id) return null;
  const nowIso = new Date().toISOString();
  const entry = {
    ...story,
    lastSceneIndex: Number(story.lastSceneIndex) || 0,
    createdAt: story.createdAt || nowIso,
    updatedAt: nowIso,
  };
  guestStore.stories = [entry, ...guestStore.stories.filter((s) => s.id !== story.id)].slice(0, 20);
  return entry;
}

export function updateGuestStory(storyId, patch = {}) {
  const nowIso = new Date().toISOString();
  guestStore.stories = guestStore.stories.map((s) =>
    s.id === storyId ? { ...s, ...patch, updatedAt: nowIso } : s,
  );
}

export function deleteGuestStory(storyId) {
  guestStore.stories = guestStore.stories.filter((s) => s.id !== storyId);
}
