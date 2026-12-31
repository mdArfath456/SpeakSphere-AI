import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ERROR_CATEGORIES, logAppError, toUserFriendlyError } from '../../lib/errorHandler.js';
import {
  AlertCircle,
  BookmarkCheck,
  BookmarkPlus,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ImageOff,
  Library,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import { AppShell } from '../../components/AppShell.jsx';
import { SpeakSphereLoader } from '../../components/loader/SpeakSphereLoader.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { isGuestUser } from '../../lib/guestSession.js';
import {
  evaluateComprehensionAnswers,
  resolveStoryStage,
  STORY_CATEGORIES,
  STORY_DIFFICULTIES,
  STORY_LANGUAGE_OPTIONS,
  STORY_LENGTHS,
  STORY_LEVELS,
  STORY_STAGE_OPTIONS,
  STORY_TOPIC_SUGGESTIONS,
} from '../../lib/storyWorld.js';
import { createVoicePlayer } from '../../services/textToSpeechService.js';
import { logVerifiedActivity, saveVocabularyWord } from '../../services/learningLabService.js';
import {
  deleteSavedStory,
  fetchCachedStoryImageBlobUrl,
  loadSavedStories,
  requestGeneratedStory,
  requestStoryImage,
  requestStorySummaryFeedback,
  saveStoryToLibrary,
  updateSavedStoryProgress,
} from '../../services/storyWorldClientService.js';

const SPEED_OPTIONS = [
  { label: '0.8×', value: 0.8 },
  { label: '0.95×', value: 0.95 },
  { label: '1.1×', value: 1.1 },
  { label: '1.25×', value: 1.25 },
];

const INITIAL_PROGRESS_STEPS = [
  { id: 'story', label: '1. Generating story', status: 'pending' },
  { id: 'scenes', label: '2. Preparing scenes', status: 'pending' },
  { id: 'prompts', label: '3. Creating image prompts', status: 'pending' },
  { id: 'images', label: '4. Generating illustrations', status: 'pending' },
  { id: 'saving', label: '5. Saving images', status: 'pending' },
  { id: 'ready', label: '6. Story ready', status: 'pending' },
];

export function StoryWorldPage() {
  const { user, profile, skillProfile } = useAuth();
  const defaultStage = useMemo(
    () => resolveStoryStage(profile?.educationStage, profile?.educationalCategory),
    [profile?.educationStage, profile?.educationalCategory],
  );

  // Navigation views
  const [view, setView] = useState('create'); // 'create' | 'read' | 'library'
  const [readerTab, setReaderTab] = useState('story'); // 'story' | 'quiz' | 'summary'

  // Story creation form state
  const [stageId, setStageId] = useState(defaultStage.id);
  const [level, setLevel] = useState(skillProfile?.readingLevel || defaultStage.defaultLevel);
  const [category, setCategory] = useState('Adventure');
  const [topic, setTopic] = useState('');
  const [length, setLength] = useState('medium');
  const [difficulty, setDifficulty] = useState('medium');
  const [language, setLanguage] = useState(profile?.preferredLanguage || 'English');

  // Active generation progress
  const [generating, setGenerating] = useState(false);
  const [progressSteps, setProgressSteps] = useState(INITIAL_PROGRESS_STEPS);
  const [globalError, setGlobalError] = useState('');
  const [notice, setNotice] = useState('');

  // Active story state
  const [activeStory, setActiveStory] = useState(null);
  const [sceneIndex, setSceneIndex] = useState(0);

  // Image state keyed by assetId ('cover' | 'scene-1' | ...)
  // Value: { status: 'loading' | 'ready' | 'error', url?: string, error?: string, paidKeyRequired?: boolean }
  const [imageMap, setImageMap] = useState({});
  const objectUrlsRef = useRef([]);
  const generationLockRef = useRef(false);

  // Audio narration state
  const playerRef = useRef(null);
  const progressTimerRef = useRef(null);
  const [audioState, setAudioState] = useState('idle'); // 'idle' | 'loading' | 'speaking' | 'paused'
  const [audioEngine, setAudioEngine] = useState('none'); // 'gemini-tts' | 'browser-tts' | 'none'
  const [audioSpeed, setAudioSpeed] = useState(0.95);
  const [audioProgress, setAudioProgress] = useState(0);
  const [audioError, setAudioError] = useState('');

  // Vocabulary save tracking
  const [savedWords, setSavedWords] = useState({});
  const [savingWord, setSavingWord] = useState('');

  // Comprehension & summary state
  const [answers, setAnswers] = useState({});
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizResult, setQuizResult] = useState(null);
  const [userSummary, setUserSummary] = useState('');
  const [summaryFeedback, setSummaryFeedback] = useState(null);
  const [summaryLoading, setSummaryLoading] = useState(false);

  // Library state
  const [libraryStories, setLibraryStories] = useState([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState('');

  const selectedStage = useMemo(
    () => STORY_STAGE_OPTIONS.find((s) => s.id === stageId) || STORY_STAGE_OPTIONS[2],
    [stageId],
  );

  const revokeAllObjectUrls = useCallback(() => {
    for (const url of objectUrlsRef.current) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup failure
      }
    }
    objectUrlsRef.current = [];
  }, []);

  const stopAudio = useCallback(() => {
    if (progressTimerRef.current) {
      clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
    playerRef.current?.stop();
    setAudioState('idle');
    setAudioProgress(0);
  }, []);

  useEffect(() => {
    return () => {
      stopAudio();
      revokeAllObjectUrls();
    };
  }, [stopAudio, revokeAllObjectUrls]);

  // Keep stage synced on initial profile hydration
  useEffect(() => {
    if (profile?.educationStage) {
      const matched = resolveStoryStage(profile.educationStage, profile.educationalCategory);
      setStageId(matched.id);
    }
    if (profile?.preferredLanguage) {
      setLanguage(profile.preferredLanguage);
    }
  }, [profile?.educationStage, profile?.educationalCategory, profile?.preferredLanguage]);

  const refreshLibrary = useCallback(async () => {
    if (!user?.uid) return;
    setLibraryLoading(true);
    try {
      const list = await loadSavedStories(user);
      setLibraryStories(list);
    } finally {
      setLibraryLoading(false);
    }
  }, [user]);

  useEffect(() => {
    if (view === 'library' || libraryStories.length === 0) {
      refreshLibrary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, view]);

  function setStepStatus(stepId, status) {
    setProgressSteps((prev) => prev.map((s) => (s.id === stepId ? { ...s, status } : s)));
  }

  function registerObjectUrl(url) {
    if (url) objectUrlsRef.current.push(url);
    return url;
  }

  const loadOrGenerateAsset = useCallback(async (story, { assetId, scene = null, isCover = false, forceRegenerate = false }) => {
    setImageMap((prev) => ({
      ...prev,
      [assetId]: { status: 'loading' },
    }));

    try {
      if (!forceRegenerate) {
        const cachedUrl = await fetchCachedStoryImageBlobUrl(story.id, assetId);
        if (cachedUrl) {
          registerObjectUrl(cachedUrl);
          setImageMap((prev) => ({
            ...prev,
            [assetId]: { status: 'ready', url: cachedUrl },
          }));
          return { ok: true, cached: true };
        }
      }

      await requestStoryImage({ story, scene, assetId, isCover, forceRegenerate });
      const blobUrl = await fetchCachedStoryImageBlobUrl(story.id, assetId);
      if (!blobUrl) {
        throw new Error('Illustration was created but could not be loaded. Please tap Retry.');
      }
      registerObjectUrl(blobUrl);
      setImageMap((prev) => ({
        ...prev,
        [assetId]: { status: 'ready', url: blobUrl },
      }));
      return { ok: true, cached: false };
    } catch (err) {
      logAppError({
        error: err,
        category: ERROR_CATEGORIES.AI_API,
        feature: 'storyworld-load-asset',
      });
      const friendly = toUserFriendlyError(err, 'Illustration could not be generated.');
      setImageMap((prev) => ({
        ...prev,
        [assetId]: {
          status: 'error',
          error: friendly,
          paidKeyRequired: Boolean(err?.paidKeyRequired),
        },
      }));
      return { ok: false, error: friendly, paidKeyRequired: Boolean(err?.paidKeyRequired) };
    }
  }, []);

  // Load cached cover + scene images only (used when reopening a saved story)
  const loadCachedAssetsOnly = useCallback(async (story) => {
    const assetIds = ['cover', ...(story.scenes || []).map((s) => s.sceneId)];
    const initialMap = {};
    assetIds.forEach((id) => {
      initialMap[id] = { status: 'loading' };
    });
    setImageMap(initialMap);

    await Promise.all(
      assetIds.map(async (assetId) => {
        const cachedUrl = await fetchCachedStoryImageBlobUrl(story.id, assetId);
        if (cachedUrl) {
          registerObjectUrl(cachedUrl);
          setImageMap((prev) => ({ ...prev, [assetId]: { status: 'ready', url: cachedUrl } }));
        } else {
          setImageMap((prev) => ({
            ...prev,
            [assetId]: {
              status: 'missing',
              error: 'This illustration has not been generated yet.',
              paidKeyRequired: false,
            },
          }));
        }
      }),
    );
  }, []);

  function resetReaderState(nextStory, startSceneIdx = 0) {
    stopAudio();
    revokeAllObjectUrls();
    setActiveStory(nextStory);
    setSceneIndex(Math.max(0, Math.min((nextStory.scenes?.length || 1) - 1, startSceneIdx)));
    setReaderTab('story');
    setAnswers(nextStory.savedAnswers || {});
    setUserSummary(nextStory.userSummary || '');
    setSummaryFeedback(nextStory.summaryFeedback || null);
    setSavedWords({});
    setAudioError('');
    setGlobalError('');
    setNotice('');

    if (typeof nextStory.comprehensionScore === 'number' && nextStory.savedAnswers) {
      const evaluated = evaluateComprehensionAnswers(
        nextStory.comprehensionQuestions,
        nextStory.savedAnswers,
      );
      setQuizResult(evaluated);
      setQuizSubmitted(true);
    } else {
      setQuizResult(null);
      setQuizSubmitted(false);
    }
  }

  async function handleGenerateStory(e) {
    e.preventDefault();
    if (generationLockRef.current || generating) return;

    const cleanTopic = topic.trim();
    if (cleanTopic.length < 3) {
      setGlobalError('Please enter a story topic (at least 3 characters) or pick a suggestion below.');
      return;
    }

    generationLockRef.current = true;
    setGenerating(true);
    setGlobalError('');
    setNotice('');
    setProgressSteps([
      { id: 'story', label: '1. Generating story', status: 'active' },
      { id: 'scenes', label: '2. Preparing scenes', status: 'pending' },
      { id: 'prompts', label: '3. Creating image prompts', status: 'pending' },
      { id: 'images', label: '4. Generating illustrations', status: 'pending' },
      { id: 'saving', label: '5. Saving images', status: 'pending' },
      { id: 'ready', label: '6. Story ready', status: 'pending' },
    ]);

    try {
      const response = await requestGeneratedStory({
        stageId: selectedStage.id,
        stageLabel: selectedStage.label,
        ageGroup: selectedStage.ageGroup,
        level,
        category,
        topic: cleanTopic,
        length,
        difficulty,
        language,
      });

      const story = response?.story;
      if (!story || !Array.isArray(story.scenes) || story.scenes.length < 2) {
        throw new Error('Could not prepare story scenes. Please try again.');
      }

      setStepStatus('story', 'done');
      setStepStatus('scenes', 'active');

      // Keep generated story in temporary guest session memory or verified cloud library
      if (user?.emailVerified || isGuestUser(user)) {
        try {
          await saveStoryToLibrary(user, story);
          refreshLibrary();
        } catch (saveErr) {
          logAppError({ error: saveErr, category: ERROR_CATEGORIES.DATABASE, feature: 'storyworld-save-library', level: 'warn' });
        }
      }

      resetReaderState(story, 0);
      setStepStatus('scenes', 'done');
      setStepStatus('prompts', 'active');

      const hasScenePrompts = Boolean(story.coverImagePrompt) && story.scenes.every((s) => Boolean(s.imagePrompt));
      setStepStatus('prompts', hasScenePrompts ? 'done' : 'warning');
      setStepStatus('images', 'active');

      // Generate cover + scene illustrations sequentially so we stop cleanly on Free Tier / paid-key errors
      let failedCount = 0;
      let paidBlocked = false;
      const coverOutcome = await loadOrGenerateAsset(story, { assetId: 'cover', isCover: true });
      if (!coverOutcome.ok) {
        failedCount += 1;
        if (coverOutcome.paidKeyRequired) paidBlocked = true;
      }

      for (const s of story.scenes) {
        if (paidBlocked) {
          setImageMap((prev) => ({
            ...prev,
            [s.sceneId]: {
              status: 'error',
              error: 'AI image generation requires a paid Gemini API key (Free Tier limit: 0).',
              paidKeyRequired: true,
            },
          }));
          failedCount += 1;
          continue;
        }
        const sceneOutcome = await loadOrGenerateAsset(story, {
          assetId: s.sceneId,
          scene: s,
          isCover: false,
        });
        if (!sceneOutcome.ok) {
          failedCount += 1;
          if (sceneOutcome.paidKeyRequired) paidBlocked = true;
        }
      }

      setStepStatus('images', failedCount === 0 ? 'done' : 'warning');
      setStepStatus('saving', failedCount === 0 ? 'done' : 'warning');
      setStepStatus('ready', 'done');

      setView('read');
      if (failedCount > 0) {
        setNotice(
          `Your story is ready! ${failedCount} illustration(s) could not finish — tap Retry Illustration on any missing scene.`,
        );
      } else {
        setNotice('Your illustrated AI story is ready!');
      }
    } catch (err) {
      logAppError({
        error: err,
        category: ERROR_CATEGORIES.AI_API,
        feature: 'storyworld-generate',
      });
      setGlobalError(toUserFriendlyError(err, 'Could not generate your story right now. Please retry.'));
      setProgressSteps(INITIAL_PROGRESS_STEPS);
    } finally {
      setGenerating(false);
      generationLockRef.current = false;
    }
  }

  async function handleOpenSavedStory(story) {
    resetReaderState(story, Number(story.lastSceneIndex) || 0);
    setView('read');
    await loadCachedAssetsOnly(story);
  }

  async function handleDeleteStory(storyId) {
    if (!user?.emailVerified && !isGuestUser(user)) return;
    try {
      await deleteSavedStory(user, storyId);
      setLibraryStories((prev) => prev.filter((item) => item.id !== storyId));
      setConfirmDeleteId('');
      if (activeStory?.id === storyId) {
        stopAudio();
        revokeAllObjectUrls();
        setActiveStory(null);
        setView('library');
      }
      setNotice(isGuestUser(user) ? 'Story removed from temporary session.' : 'Story deleted from your library.');
    } catch (err) {
      logAppError({
        error: err,
        category: ERROR_CATEGORIES.DATABASE,
        feature: 'storyworld-delete',
      });
      setGlobalError(toUserFriendlyError(err, 'Could not delete story right now.'));
    }
  }

  function handleSceneChange(nextIdx) {
    if (!activeStory?.scenes?.length) return;
    const bounded = Math.max(0, Math.min(activeStory.scenes.length - 1, nextIdx));
    stopAudio();
    setSceneIndex(bounded);
    if ((user?.emailVerified || isGuestUser(user)) && activeStory.id) {
      updateSavedStoryProgress(user, activeStory.id, { lastSceneIndex: bounded }).catch(() => {});
    }
  }

  function startEstimatedProgress(text, speed) {
    if (progressTimerRef.current) clearInterval(progressTimerRef.current);
    const words = String(text || '').trim().split(/\s+/).filter(Boolean).length || 20;
    const estimatedMs = Math.max(3000, ((words / 145) * 60_000) / Math.max(0.65, speed));
    const start = Date.now();
    progressTimerRef.current = setInterval(() => {
      const pct = Math.min(96, Math.round(((Date.now() - start) / estimatedMs) * 100));
      setAudioProgress(pct);
    }, 250);
  }

  async function handlePlayNarration() {
    const currentScene = activeStory?.scenes?.[sceneIndex];
    if (!currentScene?.narration) return;
    setAudioError('');

    if (audioState === 'paused' && playerRef.current) {
      playerRef.current.resume();
      return;
    }

    stopAudio();
    const player = createVoicePlayer({
      onStateChange: (nextState) => {
        setAudioState(nextState);
        if (nextState === 'speaking') {
          startEstimatedProgress(currentScene.narration, audioSpeed);
        } else if (nextState === 'idle') {
          if (progressTimerRef.current) {
            clearInterval(progressTimerRef.current);
            progressTimerRef.current = null;
          }
          setAudioProgress((prev) => (prev > 15 ? 100 : 0));
        } else if (nextState === 'paused') {
          if (progressTimerRef.current) {
            clearInterval(progressTimerRef.current);
            progressTimerRef.current = null;
          }
        }
      },
      onEngineChange: (engine) => setAudioEngine(engine),
      onError: (msg) => setAudioError(msg),
    });
    playerRef.current = player;

    await player.play(currentScene.narration, {
      mode: 'gemini',
      geminiVoice: 'Zephyr',
      lang: 'en-IN',
      rate: audioSpeed,
    });
  }

  function handlePauseNarration() {
    playerRef.current?.pause();
  }

  function handleReplayNarration() {
    setAudioProgress(0);
    if (playerRef.current) {
      playerRef.current.replay();
    } else {
      handlePlayNarration();
    }
  }

  async function handleSaveVocab(vocabItem) {
    if (!vocabItem?.word) return;
    const guestMode = isGuestUser(user);
    if (!guestMode && !user?.emailVerified) {
      setNotice('Sign in with a verified email account to save vocabulary words.');
      return;
    }
    setSavingWord(vocabItem.word);
    setGlobalError('');
    try {
      await saveVocabularyWord(user, {
        word: vocabItem.word,
        meaning: vocabItem.definition || 'From AI StoryWorld',
        example: vocabItem.example || '',
      });
      setSavedWords((prev) => ({ ...prev, [vocabItem.word]: true }));
      setNotice(
        guestMode
          ? `Added "${vocabItem.word}" to your temporary Guest Vocabulary Deck.`
          : `Saved "${vocabItem.word}" to your Vocabulary Deck!`,
      );
    } catch (err) {
      logAppError({
        error: err,
        category: ERROR_CATEGORIES.DATABASE,
        feature: 'storyworld-save-vocab',
      });
      setGlobalError(toUserFriendlyError(err, 'Could not save vocabulary word right now.'));
    } finally {
      setSavingWord('');
    }
  }

  function handleSubmitQuiz(e) {
    e.preventDefault();
    if (!activeStory?.comprehensionQuestions?.length) return;
    const result = evaluateComprehensionAnswers(activeStory.comprehensionQuestions, answers);
    setQuizResult(result);
    setQuizSubmitted(true);

    if (user?.emailVerified || isGuestUser(user)) {
      updateSavedStoryProgress(user, activeStory.id, {
        comprehensionScore: result.score,
        savedAnswers: answers,
        completedAt: new Date().toISOString(),
      }).catch(() => {});
      logVerifiedActivity(user, {
        skill: 'reading',
        title: `StoryWorld: ${activeStory.title}`.slice(0, 140),
        minutes: activeStory.estimatedMinutes || 4,
        score: result.score,
      }).catch(() => {});
    }
  }

  async function handleGetSummaryFeedback(e) {
    e.preventDefault();
    if (!activeStory) return;
    setSummaryLoading(true);
    setGlobalError('');
    try {
      const missed = (quizResult?.results || [])
        .filter((r) => !r.isCorrect)
        .map((r) => activeStory.comprehensionQuestions.find((q) => q.id === r.id)?.question)
        .filter(Boolean);

      const feedback = await requestStorySummaryFeedback({
        storyTitle: activeStory.title,
        storySummary: activeStory.summary,
        userSummary: userSummary.trim(),
        comprehensionScore: quizResult?.score ?? 0,
        missedQuestions: missed,
        level: activeStory.level,
        ageGroup: activeStory.ageGroup,
        language: activeStory.language || language,
      });

      setSummaryFeedback(feedback);
      if (user?.emailVerified || isGuestUser(user)) {
        updateSavedStoryProgress(user, activeStory.id, {
          userSummary: userSummary.trim(),
          summaryFeedback: feedback,
        }).catch(() => {});
      }
    } catch (err) {
      logAppError({
        error: err,
        category: ERROR_CATEGORIES.AI_API,
        feature: 'storyworld-summary-feedback',
      });
      setGlobalError(toUserFriendlyError(err, 'Could not generate reading feedback right now.'));
    } finally {
      setSummaryLoading(false);
    }
  }

  const currentScene = activeStory?.scenes?.[sceneIndex] || null;
  const coverState = activeStory ? imageMap.cover : null;
  const sceneImageState = currentScene ? imageMap[currentScene.sceneId] : null;
  const allVocab = useMemo(
    () => (activeStory?.scenes || []).flatMap((s) => s.vocabulary || []),
    [activeStory],
  );

  function renderIllustrationSlot(imgState, { alt, onRetry, isCover = false }) {
    if (!imgState || imgState.status === 'loading') {
      return (
        <div className="sw-image-skeleton" role="status" aria-live="polite">
          <SpeakSphereLoader
            variant="inline"
            message={isCover ? 'Creating story cover illustration...' : 'Generating scene illustration...'}
          />
        </div>
      );
    }

    if (imgState.status === 'ready' && imgState.url) {
      return <img src={imgState.url} alt={alt} />;
    }

    const isMissing = imgState.status === 'missing';
    return (
      <div className="sw-image-error" role={isMissing ? 'status' : 'alert'}>
        <ImageOff size={26} aria-hidden="true" />
        <strong>
          {imgState.paidKeyRequired
            ? 'Paid Gemini image key needed'
            : isMissing
              ? 'Illustration not generated yet'
              : 'Illustration unavailable'}
        </strong>
        <p>{imgState.error || 'Could not load this illustration.'}</p>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRetry}>
          {isMissing ? <Sparkles size={14} aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />}
          <span>{isMissing ? 'Generate Illustration' : 'Retry Illustration'}</span>
        </button>
      </div>
    );
  }

  return (
    <AppShell title="AI StoryWorld">
      <div className="sw-page">
        <div className="sw-top-bar">
          <div>
            <h1 className="page-title">AI StoryWorld</h1>
            <p className="page-subtitle">
              Create original, age-appropriate stories with scene illustrations, read-aloud narration, vocabulary saving, and comprehension checks.
            </p>
          </div>

          <div className="sw-view-tabs" role="tablist" aria-label="StoryWorld views">
            <button
              type="button"
              role="tab"
              aria-selected={view === 'create'}
              className={`sw-view-tab ${view === 'create' ? 'is-active' : ''}`}
              onClick={() => setView('create')}
            >
              <Sparkles size={15} aria-hidden="true" />
              <span>Create Story</span>
            </button>
            {activeStory && (
              <button
                type="button"
                role="tab"
                aria-selected={view === 'read'}
                className={`sw-view-tab ${view === 'read' ? 'is-active' : ''}`}
                onClick={() => setView('read')}
              >
                <BookOpen size={15} aria-hidden="true" />
                <span>Reader</span>
              </button>
            )}
            <button
              type="button"
              role="tab"
              aria-selected={view === 'library'}
              className={`sw-view-tab ${view === 'library' ? 'is-active' : ''}`}
              onClick={() => setView('library')}
            >
              <Library size={15} aria-hidden="true" />
              <span>Saved ({libraryStories.length})</span>
            </button>
          </div>
        </div>

        {globalError && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>{globalError}</span>
          </div>
        )}
        {notice && (
          <div className="alert alert-success" role="status">
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>{notice}</span>
          </div>
        )}

        {/* CREATE STORY VIEW */}
        {view === 'create' && (
          <div className="sw-creator-grid">
            <form className="sw-card" style={{ display: 'flex', flexDirection: 'column', gap: 20 }} onSubmit={handleGenerateStory}>
              <div>
                <h2 className="sw-section-title">Design Your Story</h2>
                <p className="sw-section-sub">Every story and scene is generated freshly for your level and chosen topic.</p>
              </div>

              <div className="sw-form-grid">
                <div className="field-group">
                  <label className="field-label" htmlFor="sw-stage">Class / Stage &amp; Age Group</label>
                  <select
                    id="sw-stage"
                    className="field-input"
                    value={stageId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setStageId(nextId);
                      const found = STORY_STAGE_OPTIONS.find((s) => s.id === nextId);
                      if (found) setLevel(found.defaultLevel);
                    }}
                    disabled={generating}
                  >
                    {STORY_STAGE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.label} ({opt.ageGroup})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="sw-level">English Reading Level</label>
                  <select
                    id="sw-level"
                    className="field-input"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                    disabled={generating}
                  >
                    {STORY_LEVELS.map((lv) => (
                      <option key={lv} value={lv}>{lv}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field-group">
                <span className="field-label">Story Category</span>
                <div className="sw-category-grid" role="group" aria-label="Story category">
                  {STORY_CATEGORIES.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      className={`sw-category-btn ${category === cat ? 'is-active' : ''}`}
                      onClick={() => setCategory(cat)}
                      disabled={generating}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field-group">
                <label className="field-label" htmlFor="sw-topic">What should your story be about?</label>
                <textarea
                  id="sw-topic"
                  className="field-textarea"
                  rows={2}
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="Example: A curious student discovering how a village telescope tracks monsoon clouds"
                  disabled={generating}
                />
                <div className="sw-suggestion-list" style={{ marginTop: 8 }}>
                  {STORY_TOPIC_SUGGESTIONS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      className="sw-suggestion-btn"
                      onClick={() => {
                        setCategory(item.category);
                        setTopic(item.topic);
                      }}
                      disabled={generating}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="sw-form-grid-3">
                <div className="field-group">
                  <label className="field-label" htmlFor="sw-length">Story Length</label>
                  <select
                    id="sw-length"
                    className="field-input"
                    value={length}
                    onChange={(e) => setLength(e.target.value)}
                    disabled={generating}
                  >
                    {STORY_LENGTHS.map((l) => (
                      <option key={l.id} value={l.id}>{l.label}</option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="sw-difficulty">Difficulty</label>
                  <select
                    id="sw-difficulty"
                    className="field-input"
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    disabled={generating}
                  >
                    {STORY_DIFFICULTIES.map((d) => (
                      <option key={d.id} value={d.id}>{d.label}</option>
                    ))}
                  </select>
                </div>

                <div className="field-group">
                  <label className="field-label" htmlFor="sw-lang">Vocabulary Hints</label>
                  <select
                    id="sw-lang"
                    className="field-input"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    disabled={generating}
                  >
                    {STORY_LANGUAGE_OPTIONS.map((lang) => (
                      <option key={lang} value={lang}>{lang}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  Tailored for <strong>{selectedStage.label}</strong> · {selectedStage.ageGroup} · {level}
                </span>
                <button type="submit" className="btn btn-primary btn-lg" disabled={generating}>
                  {generating ? (
                    <>
                      <Loader2 size={17} className="sw-spin" aria-hidden="true" />
                      <span>Generating Story...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={17} aria-hidden="true" />
                      <span>Generate AI Story</span>
                    </>
                  )}
                </button>
              </div>
            </form>

            <aside className="sw-card-soft sw-progress-card">
              <div>
                <h2 className="sw-section-title">Generation Progress</h2>
                <p className="sw-section-sub">
                  {generating
                    ? 'Building your original story and matching illustrations step by step.'
                    : 'Each step updates only after the real server work completes.'}
                </p>
              </div>

              <ul className="sw-progress-steps" aria-live="polite">
                {progressSteps.map((step) => (
                  <li
                    key={step.id}
                    className={`sw-progress-step ${
                      step.status === 'active'
                        ? 'is-active'
                        : step.status === 'done'
                          ? 'is-done'
                          : step.status === 'warning'
                            ? 'is-warning'
                            : ''
                    }`}
                  >
                    {step.status === 'active' && <Loader2 size={16} className="sw-spin" aria-hidden="true" />}
                    {step.status === 'done' && <CheckCircle2 size={16} aria-hidden="true" />}
                    {step.status === 'warning' && <AlertCircle size={16} aria-hidden="true" />}
                    {step.status === 'pending' && <Clock size={16} aria-hidden="true" />}
                    <span>{step.label}</span>
                  </li>
                ))}
              </ul>

              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                Your saved stories are stored privately in your account, and generated illustrations are cached so reopening a story reuses them without extra regeneration.
              </div>
            </aside>
          </div>
        )}

        {/* INTERACTIVE READER VIEW */}
        {view === 'read' && activeStory && (
          <>
            <header className="sw-hero-card">
              <div className="sw-cover-wrap">
                {renderIllustrationSlot(coverState, {
                  alt: `Cover illustration for ${activeStory.title}`,
                  isCover: true,
                  onRetry: () => loadOrGenerateAsset(activeStory, { assetId: 'cover', isCover: true, forceRegenerate: true }),
                })}
              </div>
              <div className="sw-hero-body">
                <div className="sw-meta-line">
                  <span className="sw-ai-tag">
                    <Sparkles size={12} aria-hidden="true" />
                    AI-Generated Story
                  </span>
                  <span>{activeStory.category}</span>
                  <span>{activeStory.stageLabel} ({activeStory.ageGroup})</span>
                  <span>{activeStory.level}</span>
                  <span>{activeStory.estimatedMinutes} min read</span>
                </div>
                <h2 className="sw-story-title">{activeStory.title}</h2>
                <p className="sw-section-sub" style={{ lineHeight: 1.6 }}>{activeStory.summary}</p>
                <div className="sw-view-tabs" style={{ alignSelf: 'flex-start', marginTop: 6 }} role="tablist" aria-label="Story sections">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={readerTab === 'story'}
                    className={`sw-view-tab ${readerTab === 'story' ? 'is-active' : ''}`}
                    onClick={() => setReaderTab('story')}
                  >
                    Scenes ({activeStory.scenes.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={readerTab === 'quiz'}
                    className={`sw-view-tab ${readerTab === 'quiz' ? 'is-active' : ''}`}
                    onClick={() => setReaderTab('quiz')}
                  >
                    Comprehension ({activeStory.comprehensionQuestions?.length || 0})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={readerTab === 'summary'}
                    className={`sw-view-tab ${readerTab === 'summary' ? 'is-active' : ''}`}
                    onClick={() => setReaderTab('summary')}
                  >
                    Summary &amp; Lesson
                  </button>
                </div>
              </div>
            </header>

            {readerTab === 'story' && currentScene && (
              <div className="sw-reader-layout">
                <section className="sw-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div className="sw-scene-nav-bar">
                    <div>
                      <span className="field-label">Scene {sceneIndex + 1} of {activeStory.scenes.length}</span>
                      <h3 style={{ margin: '4px 0 0', fontSize: '1.25rem', color: 'var(--text-primary)' }}>
                        {currentScene.title}
                      </h3>
                    </div>
                    <div className="sw-scene-pills" aria-label="Jump to scene">
                      {activeStory.scenes.map((s, idx) => (
                        <button
                          key={s.sceneId}
                          type="button"
                          className={`sw-scene-step-btn ${idx === sceneIndex ? 'is-active' : ''}`}
                          onClick={() => handleSceneChange(idx)}
                          aria-label={`Go to scene ${idx + 1}`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sw-scene-media">
                    {renderIllustrationSlot(sceneImageState, {
                      alt: `Illustration for scene ${sceneIndex + 1}: ${currentScene.title}`,
                      onRetry: () => loadOrGenerateAsset(activeStory, {
                        assetId: currentScene.sceneId,
                        scene: currentScene,
                        isCover: false,
                        forceRegenerate: true,
                      }),
                    })}
                  </div>

                  {/* Audio Narration Bar */}
                  <div className="sw-audio-bar">
                    <div className="sw-audio-controls">
                      <div className="sw-audio-buttons">
                        {audioState === 'speaking' ? (
                          <button type="button" className="btn btn-primary btn-sm" onClick={handlePauseNarration}>
                            <Pause size={14} aria-hidden="true" />
                            <span>Pause</span>
                          </button>
                        ) : (
                          <button type="button" className="btn btn-primary btn-sm" onClick={handlePlayNarration} disabled={audioState === 'loading'}>
                            {audioState === 'loading' ? <Loader2 size={14} className="sw-spin" aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
                            <span>{audioState === 'paused' ? 'Resume' : audioState === 'loading' ? 'Preparing...' : 'Listen'}</span>
                          </button>
                        )}
                        <button type="button" className="btn btn-secondary btn-sm" onClick={handleReplayNarration} disabled={audioState === 'loading'}>
                          <RotateCcw size={14} aria-hidden="true" />
                          <span>Replay</span>
                        </button>
                        {(audioState === 'speaking' || audioState === 'paused') && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={stopAudio}>
                            <Square size={13} aria-hidden="true" />
                            <span>Stop</span>
                          </button>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <label htmlFor="sw-speed" style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Speed</label>
                        <select
                          id="sw-speed"
                          className="field-input"
                          style={{ padding: '5px 8px', width: 'auto', fontSize: '0.82rem' }}
                          value={audioSpeed}
                          onChange={(e) => setAudioSpeed(Number(e.target.value))}
                        >
                          {SPEED_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                          ))}
                        </select>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                          <Volume2 size={13} aria-hidden="true" />
                          {audioEngine === 'gemini-tts'
                            ? 'AI Voice (Server TTS)'
                            : audioEngine === 'browser-tts'
                              ? 'Browser Speech'
                              : 'Voice Ready'}
                        </span>
                      </div>
                    </div>

                    <div className="sw-progress-track" aria-hidden="true">
                      <div className="sw-progress-fill" style={{ width: `${audioProgress}%` }} />
                    </div>
                    {audioError && <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{audioError}</p>}
                  </div>

                  <p className="sw-narration-text">{currentScene.narration}</p>

                  <div className="sw-scene-nav-bar" style={{ paddingTop: 4 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={sceneIndex === 0}
                      onClick={() => handleSceneChange(sceneIndex - 1)}
                    >
                      <ChevronLeft size={16} aria-hidden="true" />
                      <span>Previous Scene</span>
                    </button>

                    {sceneIndex < activeStory.scenes.length - 1 ? (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => handleSceneChange(sceneIndex + 1)}
                      >
                        <span>Next Scene</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={() => setReaderTab('quiz')}
                      >
                        <span>Go to Comprehension Check</span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </section>

                <aside style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                  <div className="sw-card">
                    <h3 className="sw-section-title">Scene Vocabulary</h3>
                    <p className="sw-section-sub" style={{ marginBottom: 14 }}>Save useful words straight to your Vocabulary Deck.</p>
                    <div className="sw-vocab-list">
                      {(currentScene.vocabulary || []).length === 0 ? (
                        <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>No highlighted words for this scene.</p>
                      ) : (
                        currentScene.vocabulary.map((item) => {
                          const isSaved = Boolean(savedWords[item.word]);
                          return (
                            <div key={item.word} className="sw-vocab-item">
                              <div className="sw-vocab-header">
                                <span className="sw-vocab-word">{item.word}</span>
                                <button
                                  type="button"
                                  className="btn btn-secondary btn-sm"
                                  onClick={() => handleSaveVocab(item)}
                                  disabled={isSaved || savingWord === item.word}
                                >
                                  {isSaved ? <BookmarkCheck size={14} aria-hidden="true" /> : <BookmarkPlus size={14} aria-hidden="true" />}
                                  <span>{isSaved ? 'Saved' : 'Save'}</span>
                                </button>
                              </div>
                              <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-primary)' }}>{item.definition}</p>
                              {item.example && (
                                <p style={{ margin: 0, fontSize: '0.82rem', fontStyle: 'italic', color: 'var(--text-secondary)' }}>
                                  &ldquo;{item.example}&rdquo;
                                </p>
                              )}
                              {item.nativeHint && (
                                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--violet-600)' }}>
                                  {activeStory.language || language}: {item.nativeHint}
                                </p>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {(activeStory.characters || []).length > 0 && (
                    <div className="sw-card">
                      <h3 className="sw-section-title" style={{ marginBottom: 10 }}>Main Characters</h3>
                      <ul className="sw-character-list">
                        {activeStory.characters.map((ch) => (
                          <li key={ch.name} className="sw-character-item">
                            <strong>{ch.name}</strong> — {ch.role}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </aside>
              </div>
            )}

            {readerTab === 'quiz' && (
              <form className="sw-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }} onSubmit={handleSubmitQuiz}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
                  <div>
                    <h3 className="sw-section-title">Comprehension Check</h3>
                    <p className="sw-section-sub">Answer the questions based on the story you just read.</p>
                  </div>
                  {quizSubmitted && quizResult && (
                    <div className="sw-ai-tag" style={{ fontSize: '0.9rem', padding: '6px 12px' }}>
                      Score: {quizResult.score}% ({quizResult.correctCount}/{quizResult.totalCount})
                    </div>
                  )}
                </div>

                {(activeStory.comprehensionQuestions || []).map((q, idx) => {
                  const resItem = quizResult?.results?.find((r) => r.id === q.id);
                  return (
                    <div key={q.id} className="sw-question-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <span className="field-label">
                          Question {idx + 1} · {q.type === 'true_false' ? 'True / False' : q.type === 'short_answer' ? 'Short Answer' : 'Multiple Choice'}
                        </span>
                      </div>
                      <p style={{ margin: 0, fontWeight: 600, color: 'var(--text-primary)' }}>{q.question}</p>

                      {(q.type === 'mcq' || q.type === 'true_false') ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                          {q.options.map((opt, optIdx) => {
                            const selected = Number(answers[q.id]) === optIdx;
                            let cls = 'sw-option-btn';
                            if (quizSubmitted) {
                              if (optIdx === q.answerIndex) cls += ' is-correct';
                              else if (selected) cls += ' is-wrong';
                            } else if (selected) {
                              cls += ' is-selected';
                            }
                            return (
                              <button
                                key={opt}
                                type="button"
                                className={cls}
                                disabled={quizSubmitted}
                                onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <textarea
                          className="field-textarea"
                          rows={2}
                          value={answers[q.id] || ''}
                          onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                          placeholder="Write your short answer in your own words..."
                          disabled={quizSubmitted}
                        />
                      )}

                      {quizSubmitted && resItem && (
                        <div
                          className={`alert ${resItem.isCorrect ? 'alert-success' : 'alert-info'}`}
                          style={{ margin: 0, fontSize: '0.86rem' }}
                        >
                          <div>
                            <strong>{resItem.isCorrect ? 'Great job!' : resItem.partial ? 'Good start!' : 'Let’s review:'}</strong>{' '}
                            {q.explanation || `Suggested answer: ${q.correctAnswer}`}
                            {q.type === 'short_answer' && q.correctAnswer && (
                              <div style={{ marginTop: 4 }}><strong>Sample answer:</strong> {q.correctAnswer}</div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}

                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  {!quizSubmitted ? (
                    <button type="submit" className="btn btn-primary">
                      Check Answers
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => {
                          setQuizSubmitted(false);
                          setQuizResult(null);
                          setAnswers({});
                        }}
                      >
                        Try Quiz Again
                      </button>
                      <button type="button" className="btn btn-primary" onClick={() => setReaderTab('summary')}>
                        Continue to Summary &amp; Feedback
                      </button>
                    </>
                  )}
                </div>
              </form>
            )}

            {readerTab === 'summary' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <div className="sw-summary-grid">
                  <div className="sw-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <h3 className="sw-section-title">Story Summary</h3>
                    <p style={{ margin: 0, lineHeight: 1.7, color: 'var(--text-primary)' }}>{activeStory.summary}</p>
                    <div className="sw-card-soft" style={{ padding: 14 }}>
                      <strong style={{ fontSize: '0.86rem', color: 'var(--violet-600)' }}>Main Lesson / Takeaway</strong>
                      <p style={{ margin: '4px 0 0', fontSize: '0.92rem', color: 'var(--text-primary)' }}>{activeStory.lesson}</p>
                    </div>
                  </div>

                  <div className="sw-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <h3 className="sw-section-title">Key Events</h3>
                    <ol style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 8, color: 'var(--text-primary)', fontSize: '0.92rem', lineHeight: 1.55 }}>
                      {(activeStory.keyEvents || []).map((ev, i) => (
                        <li key={i}>{ev}</li>
                      ))}
                    </ol>
                  </div>
                </div>

                {allVocab.length > 0 && (
                  <div className="sw-card">
                    <h3 className="sw-section-title" style={{ marginBottom: 12 }}>New Vocabulary from This Story</h3>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))', gap: 10 }}>
                      {allVocab.map((v, i) => (
                        <div key={`${v.word}-${i}`} className="sw-vocab-item">
                          <span className="sw-vocab-word">{v.word}</span>
                          <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>{v.definition}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <form className="sw-card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }} onSubmit={handleGetSummaryFeedback}>
                  <h3 className="sw-section-title">Personalized AI Reading Feedback</h3>
                  <p className="sw-section-sub">Write a 1–3 sentence summary in your own words to get tailored encouragement and tips.</p>
                  <textarea
                    className="field-textarea"
                    rows={3}
                    value={userSummary}
                    onChange={(e) => setUserSummary(e.target.value)}
                    placeholder="What happened in the story, and what did you learn?"
                  />
                  <div>
                    <button type="submit" className="btn btn-primary" disabled={summaryLoading}>
                      {summaryLoading ? (
                        <>
                          <Loader2 size={15} className="sw-spin" aria-hidden="true" />
                          <span>Preparing feedback...</span>
                        </>
                      ) : (
                        <span>Get Personalized Feedback</span>
                      )}
                    </button>
                  </div>

                  {summaryFeedback && (
                    <div className="sw-card-soft" style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
                      <p style={{ margin: 0, color: 'var(--text-primary)' }}><strong>Overview:</strong> {summaryFeedback.overallFeedback}</p>
                      <p style={{ margin: 0, color: 'var(--text-primary)' }}><strong>Strengths:</strong> {summaryFeedback.strengths}</p>
                      <p style={{ margin: 0, color: 'var(--text-primary)' }}><strong>Improved summary:</strong> {summaryFeedback.improvedSummary}</p>
                      <p style={{ margin: 0, color: 'var(--text-secondary)' }}><strong>Vocabulary tip:</strong> {summaryFeedback.vocabularyTip}</p>
                      <p style={{ margin: 0, color: 'var(--violet-600)' }}><strong>{activeStory.language || language} tip:</strong> {summaryFeedback.nativeTip}</p>
                    </div>
                  )}
                </form>
              </div>
            )}
          </>
        )}

        {/* SAVED STORIES LIBRARY */}
        {view === 'library' && (
          <section className="sw-card" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <h2 className="sw-section-title">Your Saved Stories</h2>
                <p className="sw-section-sub">Reopen any saved story instantly — cached illustrations are reused automatically.</p>
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setView('create')}>
                <Sparkles size={14} aria-hidden="true" />
                <span>Create New Story</span>
              </button>
            </div>

            {libraryLoading ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)' }}>
                <Loader2 size={16} className="sw-spin" aria-hidden="true" />
                <span>Loading saved stories...</span>
              </div>
            ) : libraryStories.length === 0 ? (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--text-secondary)' }}>
                <p style={{ margin: '0 0 12px' }}>You haven&apos;t created any AI StoryWorld stories yet.</p>
                <button type="button" className="btn btn-primary" onClick={() => setView('create')}>
                  Create Your First Story
                </button>
              </div>
            ) : (
              <div className="sw-library-grid">
                {libraryStories.map((st) => (
                  <article key={st.id} className="sw-library-card">
                    <div className="sw-meta-line">
                      <span className="sw-ai-tag">{st.category}</span>
                      <span>{st.level}</span>
                      <span>{st.scenes?.length || 0} scenes</span>
                    </div>
                    <h3 style={{ margin: 0, fontSize: '1.08rem', color: 'var(--text-primary)' }}>{st.title}</h3>
                    <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--text-secondary)', lineHeight: 1.55 }}>
                      {st.summary?.slice(0, 140)}{st.summary?.length > 140 ? '…' : ''}
                    </p>
                    {typeof st.comprehensionScore === 'number' && (
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#166534' }}>
                        Quiz score: {st.comprehensionScore}%
                      </span>
                    )}
                    <div className="sw-library-actions">
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => handleOpenSavedStory(st)}>
                        Open Story
                      </button>

                      {confirmDeleteId === st.id ? (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => handleDeleteStory(st.id)}>
                            Confirm
                          </button>
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmDeleteId('')}>
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => setConfirmDeleteId(st.id)}
                          aria-label={`Delete ${st.title}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </AppShell>
  );
}
