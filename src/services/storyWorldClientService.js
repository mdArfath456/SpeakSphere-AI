import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase/config.js';
import { callAiEndpoint, getActiveAuthToken } from '../lib/apiClient.js';
import { buildApiUrl } from '../lib/apiConfig.js';
import {
  deleteGuestStory,
  getGuestStories,
  isGuestUser,
  saveGuestStory,
  updateGuestStory,
} from '../lib/guestSession.js';
import { sanitizeStoryAssetId } from '../lib/storyWorld.js';
import {
  ERROR_CATEGORIES,
  classifyAppError,
  fetchWithTimeout,
  logAppError,
} from '../lib/errorHandler.js';

/**
 * Generates a fresh original multi-scene story via the authenticated backend route.
 */
export async function requestGeneratedStory(params) {
  return callAiEndpoint('/api/ai/storyworld/generate', params);
}

/**
 * Generates (or loads cached) illustration for the story cover or a specific scene.
 */
export async function requestStoryImage({ story, scene = null, assetId, isCover = false, forceRegenerate = false }) {
  const initialToken = await getActiveAuthToken(false);
  if (!initialToken) {
    throw new Error('Please sign in or continue as guest first to generate illustrations.');
  }

  const doPost = async (forceRefresh = false) => {
    const token = forceRefresh ? await getActiveAuthToken(true) : initialToken;
    return fetchWithTimeout(
      buildApiUrl('/api/ai/storyworld/image'),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          storyId: story.id,
          assetId,
          story,
          scene,
          isCover,
          forceRegenerate,
        }),
      },
      45_000,
    );
  };

  let resp = await doPost(false);
  if (resp.status === 401) {
    resp = await doPost(true);
  }
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const classified = classifyAppError(
      { message: data?.error, code: data?.code, status: resp.status },
      { category: ERROR_CATEGORIES.AI, status: resp.status, fallback: 'Could not generate illustration right now.' },
    );
    logAppError({
      error: { message: data?.error || classified.message, code: data?.code },
      category: classified.category,
      feature: 'storyworld-image',
      status: resp.status,
      level: 'warn',
    });
    const err = new Error(classified.message);
    err.code = data?.code || classified.code || 'STORY_IMAGE_FAILED';
    err.status = resp.status;
    err.paidKeyRequired = Boolean(data?.paidKeyRequired);
    throw err;
  }
  return data;
}

/**
 * Fetches an authenticated owner-scoped cached image as an object URL.
 * Returns null if not cached on the server (HTTP 404).
 */
export async function fetchCachedStoryImageBlobUrl(storyId, assetId) {
  const safeStoryId = sanitizeStoryAssetId(storyId);
  const safeAssetId = sanitizeStoryAssetId(assetId);
  const initialToken = await getActiveAuthToken(false);
  if (!initialToken || !safeStoryId || !safeAssetId) return null;

  const doGet = async (forceRefresh = false) => {
    const token = forceRefresh ? await getActiveAuthToken(true) : initialToken;
    return fetchWithTimeout(
      buildApiUrl(`/api/ai/storyworld/images/${encodeURIComponent(safeStoryId)}/${encodeURIComponent(safeAssetId)}`),
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` },
      },
      15_000,
    );
  };

  let resp = await doGet(false);
  if (resp.status === 401) {
    resp = await doGet(true);
  }
  if (resp.status === 404 || !resp.ok) return null;

  const blob = await resp.blob();
  if (!blob || blob.size < 100 || (blob.type && !blob.type.startsWith('image/'))) return null;
  return URL.createObjectURL(blob);
}

/**
 * Requests personalized AI reading feedback for a completed story.
 */
export async function requestStorySummaryFeedback(payload) {
  return callAiEndpoint('/api/ai/storyworld/summary-feedback', payload);
}

/**
 * Saves story metadata & structured scenes to Firestore `storyWorldStories` (no raw image blobs).
 */
export async function saveStoryToLibrary(user, story) {
  const safeStoryId = sanitizeStoryAssetId(story?.id);
  if (!user?.uid || !safeStoryId) return null;
  if (isGuestUser(user)) {
    return saveGuestStory({ ...story, id: safeStoryId });
  }
  if (!user.emailVerified) return null;

  const ref = doc(db, 'storyWorldStories', safeStoryId);
  const payload = {
    ownerId: user.uid,
    storyId: safeStoryId,
    title: String(story.title || 'Untitled Story').slice(0, 140),
    topic: String(story.topic || '').slice(0, 220),
    category: String(story.category || 'Adventure').slice(0, 40),
    stageId: String(story.stageId || 'classes-6-8').slice(0, 40),
    stageLabel: String(story.stageLabel || 'Classes 6–8').slice(0, 60),
    ageGroup: String(story.ageGroup || '11–14 years').slice(0, 40),
    level: String(story.level || 'Intermediate').slice(0, 32),
    difficulty: String(story.difficulty || 'medium').slice(0, 20),
    length: String(story.length || 'medium').slice(0, 20),
    language: String(story.language || 'English').slice(0, 32),
    estimatedMinutes: Math.max(1, Math.min(20, Math.round(Number(story.estimatedMinutes) || 4))),
    summary: String(story.summary || '').slice(0, 1000),
    lesson: String(story.lesson || '').slice(0, 500),
    artStyle: String(story.artStyle || '').slice(0, 280),
    coverImagePrompt: String(story.coverImagePrompt || '').slice(0, 620),
    characters: Array.isArray(story.characters) ? story.characters.slice(0, 6) : [],
    scenes: Array.isArray(story.scenes) ? story.scenes.slice(0, 6) : [],
    keyEvents: Array.isArray(story.keyEvents) ? story.keyEvents.slice(0, 8) : [],
    comprehensionQuestions: Array.isArray(story.comprehensionQuestions)
      ? story.comprehensionQuestions.slice(0, 8)
      : [],
    lastSceneIndex: 0,
    aiGenerated: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  await setDoc(ref, payload);
  return { id: safeStoryId, ...payload, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
}

/**
 * Updates reading progress / comprehension score on a saved story.
 */
export async function updateSavedStoryProgress(user, storyId, patch) {
  const safeStoryId = sanitizeStoryAssetId(storyId);
  if (!user?.uid || !safeStoryId) return;
  if (isGuestUser(user)) {
    updateGuestStory(safeStoryId, patch);
    return;
  }
  if (!user.emailVerified) return;

  const allowed = {};
  if (typeof patch.lastSceneIndex === 'number') {
    allowed.lastSceneIndex = Math.max(0, Math.min(6, Math.round(patch.lastSceneIndex)));
  }
  if (typeof patch.comprehensionScore === 'number') {
    allowed.comprehensionScore = Math.max(0, Math.min(100, Math.round(patch.comprehensionScore)));
  }
  if (typeof patch.userSummary === 'string') {
    allowed.userSummary = patch.userSummary.slice(0, 1000);
  }
  if (patch.summaryFeedback && typeof patch.summaryFeedback === 'object') {
    allowed.summaryFeedback = patch.summaryFeedback;
  }
  if (patch.savedAnswers && typeof patch.savedAnswers === 'object') {
    allowed.savedAnswers = patch.savedAnswers;
  }
  if (patch.completedAt) {
    allowed.completedAt = String(patch.completedAt).slice(0, 40);
  }

  if (Object.keys(allowed).length === 0) return;

  await updateDoc(doc(db, 'storyWorldStories', safeStoryId), {
    ...allowed,
    updatedAt: serverTimestamp(),
  });
}

/**
 * Loads the authenticated user's saved AI StoryWorld library (newest first).
 */
export async function loadSavedStories(user, maxItems = 20) {
  if (!user?.uid) return [];
  if (isGuestUser(user)) {
    return getGuestStories().slice(0, maxItems);
  }
  try {
    const q = query(
      collection(db, 'storyWorldStories'),
      where('ownerId', '==', user.uid),
      limit(maxItems),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }))
      .sort((a, b) => {
        const ta = a.updatedAt?.toMillis ? a.updatedAt.toMillis() : (Date.parse(a.updatedAt) || 0);
        const tb = b.updatedAt?.toMillis ? b.updatedAt.toMillis() : (Date.parse(b.updatedAt) || 0);
        return tb - ta;
      });
  } catch (err) {
    logAppError({ error: err, category: ERROR_CATEGORIES.DATABASE, feature: 'storyworld-load-library', level: 'warn' });
    return [];
  }
}

/**
 * Deletes a saved story from Firestore and removes its cached server-side illustrations.
 */
export async function deleteSavedStory(user, storyId) {
  const safeStoryId = sanitizeStoryAssetId(storyId);
  if (!user?.uid || !safeStoryId) return;

  if (isGuestUser(user)) {
    deleteGuestStory(safeStoryId);
  } else {
    if (!user.emailVerified) return;
    await deleteDoc(doc(db, 'storyWorldStories', safeStoryId));
  }

  try {
    const token = await getActiveAuthToken();
    if (!token) return;
    await fetch(buildApiUrl(`/api/ai/storyworld/assets/${encodeURIComponent(safeStoryId)}`), {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch {
    // Non-fatal if cache dir was already absent
  }
}
