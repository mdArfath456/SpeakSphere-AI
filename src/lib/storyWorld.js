export const STORY_CATEGORIES = [
  'Adventure',
  'Mystery',
  'Friendship',
  'Animals',
  'Science & Discovery',
  'Fantasy',
  'Everyday Life',
  'Travel',
  'Moral Stories',
  'Problem Solving',
];

export const STORY_STAGE_OPTIONS = [
  { id: 'classes-1-2', label: 'Classes 1–2', ageGroup: '6–8 years', defaultLevel: 'Beginner' },
  { id: 'classes-3-5', label: 'Classes 3–5', ageGroup: '8–11 years', defaultLevel: 'Elementary' },
  { id: 'classes-6-8', label: 'Classes 6–8', ageGroup: '11–14 years', defaultLevel: 'Elementary' },
  { id: 'classes-9-10', label: 'Classes 9–10', ageGroup: '14–16 years', defaultLevel: 'Intermediate' },
  { id: 'classes-11-12', label: 'Classes 11–12', ageGroup: '16–18 years', defaultLevel: 'Intermediate' },
  { id: 'intermediate', label: 'Intermediate / College', ageGroup: '16–22 years', defaultLevel: 'Upper Intermediate' },
  { id: 'adult', label: 'Adult Learner', ageGroup: '22+ years', defaultLevel: 'Upper Intermediate' },
];

export const STORY_LEVELS = [
  'Beginner',
  'Elementary',
  'Intermediate',
  'Upper Intermediate',
  'Advanced',
];

export const STORY_LENGTHS = [
  { id: 'short', label: 'Short (3 scenes)', sceneCount: 3, sentencesPerScene: '3–4', estimatedMinutes: 3 },
  { id: 'medium', label: 'Medium (4 scenes)', sceneCount: 4, sentencesPerScene: '4–6', estimatedMinutes: 5 },
  { id: 'long', label: 'Long (5 scenes)', sceneCount: 5, sentencesPerScene: '5–7', estimatedMinutes: 8 },
];

export const STORY_DIFFICULTIES = [
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'difficult', label: 'Challenging' },
];

export const STORY_TOPIC_SUGGESTIONS = [
  { label: 'Library robot helper', category: 'Science & Discovery', topic: 'A small helper robot learning how to organize a rainy-day village library' },
  { label: 'Mountain compass mystery', category: 'Mystery', topic: 'Two classmates discovering a brass compass that points toward a hidden observatory' },
  { label: 'New kid in cricket team', category: 'Friendship', topic: 'Helping a shy new student feel welcome during an inter-school cricket practice' },
  { label: 'Night-sky owl rescue', category: 'Animals', topic: 'A gentle barn owl rescued after a monsoon storm with help from neighbors' },
  { label: 'Floating spice market', category: 'Travel', topic: 'An unexpected afternoon exploring a bustling coastal boat market and learning local phrases' },
  { label: 'Clockwork lantern maker', category: 'Fantasy', topic: 'An apprentice who builds paper lanterns that glow brighter when people share honest stories' },
  { label: 'Solar water purifier', category: 'Problem Solving', topic: 'A student team designing a simple solar water cleaner for their community garden' },
  { label: 'Missed morning bus', category: 'Everyday Life', topic: 'Turning a missed morning bus into a helpful act of kindness that saves the day' },
];

export const STORY_LANGUAGE_OPTIONS = [
  'English',
  'Telugu',
  'Hindi',
  'Tamil',
  'Kannada',
  'Malayalam',
  'Marathi',
];

export const STORY_ASSET_ID_RE = /^[a-zA-Z0-9_-]{1,80}$/;

export function sanitizeStoryAssetId(rawId) {
  const clean = String(rawId || '').trim();
  return STORY_ASSET_ID_RE.test(clean) ? clean : '';
}

export function resolveStoryStage(rawStage = '', educationalCategory = '') {
  const text = `${rawStage} ${educationalCategory}`.toLowerCase();
  if (/classes-1-2|1\s*[–-]\s*2|class\s*[12]\b/.test(text)) return STORY_STAGE_OPTIONS[0];
  if (/classes-3-5|3\s*[–-]\s*5|class\s*[345]\b/.test(text)) return STORY_STAGE_OPTIONS[1];
  if (/classes-6-8|6\s*[–-]\s*8|class\s*[678]\b/.test(text)) return STORY_STAGE_OPTIONS[2];
  if (/classes-9-10|9\s*[–-]\s*10|class\s*(9|10)\b/.test(text)) return STORY_STAGE_OPTIONS[3];
  if (/classes-11-12|11\s*[–-]\s*12|class\s*(11|12)\b/.test(text)) return STORY_STAGE_OPTIONS[4];
  if (/adult|workplace|working|professional|job|graduate/.test(text)) return STORY_STAGE_OPTIONS[6];
  if (/intermediate|college|undergrad|engineer|postgrad|ug\b|pg\b/.test(text)) return STORY_STAGE_OPTIONS[5];
  const exact = STORY_STAGE_OPTIONS.find((opt) => opt.id === rawStage);
  return exact || STORY_STAGE_OPTIONS[2];
}

export function getStoryLengthSpec(lengthId) {
  return STORY_LENGTHS.find((l) => l.id === lengthId) || STORY_LENGTHS[1];
}

export function validateStoryInput(raw = {}) {
  const topic = String(raw.topic || '').trim().replace(/\s+/g, ' ').slice(0, 220);
  if (topic.length < 3) {
    return { ok: false, error: 'Please enter a story topic (at least 3 characters).' };
  }

  const stageObj = resolveStoryStage(raw.stageId || raw.stageLabel || '');
  const ageGroup = String(raw.ageGroup || stageObj.ageGroup).trim().slice(0, 40) || stageObj.ageGroup;
  const level = STORY_LEVELS.includes(raw.level) ? raw.level : stageObj.defaultLevel;
  const category = STORY_CATEGORIES.includes(raw.category) ? raw.category : 'Adventure';
  const lengthSpec = getStoryLengthSpec(raw.length);
  const difficulty = STORY_DIFFICULTIES.some((d) => d.id === raw.difficulty) ? raw.difficulty : 'medium';
  const language = STORY_LANGUAGE_OPTIONS.includes(raw.language) ? raw.language : 'English';

  return {
    ok: true,
    value: {
      topic,
      stageId: stageObj.id,
      stageLabel: stageObj.label,
      ageGroup,
      level,
      category,
      length: lengthSpec.id,
      sceneCount: lengthSpec.sceneCount,
      sentencesPerScene: lengthSpec.sentencesPerScene,
      estimatedMinutes: lengthSpec.estimatedMinutes,
      difficulty,
      language,
    },
  };
}

function cleanText(value, maxLen = 1200) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Validates and normalizes structured story JSON returned by Gemini.
 * Rejects malformed or empty stories instead of fabricating fake content.
 */
export function normalizeGeneratedStory(raw, meta = {}) {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Story generator returned an invalid structure.' };
  }

  const title = cleanText(raw.title, 140);
  const summary = cleanText(raw.summary, 900);
  const lesson = cleanText(raw.lesson, 400);
  const artStyle = cleanText(
    raw.artStyle || 'warm luminous storybook digital illustration, soft painterly lighting, cohesive color palette',
    260,
  );
  const coverImagePrompt = cleanText(raw.coverImagePrompt, 600);

  if (!title || !summary) {
    return { ok: false, error: 'Generated story is missing a title or summary.' };
  }

  const characters = Array.isArray(raw.characters)
    ? raw.characters
        .map((c) => ({
          name: cleanText(c?.name, 60),
          role: cleanText(c?.role, 80),
          visualDescription: cleanText(c?.visualDescription, 280),
        }))
        .filter((c) => c.name)
        .slice(0, 6)
    : [];

  const scenesRaw = Array.isArray(raw.scenes) ? raw.scenes : [];
  const scenes = scenesRaw
    .map((s, idx) => {
      const sceneTitle = cleanText(s?.title, 120) || `Scene ${idx + 1}`;
      const narration = cleanText(s?.narration, 1800);
      const imagePrompt = cleanText(s?.imagePrompt, 600);
      const vocabulary = Array.isArray(s?.vocabulary)
        ? s.vocabulary
            .map((v) => ({
              word: cleanText(v?.word, 60),
              definition: cleanText(v?.definition, 240),
              example: cleanText(v?.example, 240),
              nativeHint: cleanText(v?.nativeHint, 180),
            }))
            .filter((v) => v.word && v.definition)
            .slice(0, 5)
        : [];

      return {
        sceneId: `scene-${idx + 1}`,
        sceneNumber: idx + 1,
        title: sceneTitle,
        narration,
        imagePrompt: imagePrompt || `${sceneTitle}. ${narration.slice(0, 180)}`,
        vocabulary,
      };
    })
    .filter((s) => s.narration.length >= 25)
    .slice(0, 6);

  if (scenes.length < 2) {
    return { ok: false, error: 'Generated story did not include enough complete scenes.' };
  }

  const keyEvents = Array.isArray(raw.keyEvents)
    ? raw.keyEvents.map((e) => cleanText(e, 200)).filter(Boolean).slice(0, 8)
    : scenes.map((s) => s.title);

  const questionsRaw = Array.isArray(raw.comprehensionQuestions) ? raw.comprehensionQuestions : [];
  const comprehensionQuestions = questionsRaw
    .map((q, idx) => {
      const rawType = String(q?.type || 'mcq').toLowerCase().trim();
      const type = rawType === 'true_false' || rawType === 'short_answer' ? rawType : 'mcq';
      const prompt = cleanText(q?.question || q?.prompt, 320);
      const explanation = cleanText(q?.explanation, 360);
      if (!prompt) return null;

      if (type === 'mcq') {
        const options = Array.isArray(q?.options)
          ? q.options.map((o) => cleanText(o, 180)).filter(Boolean).slice(0, 4)
          : [];
        if (options.length < 2) return null;
        const answerIndex = Number.isInteger(Number(q?.answerIndex))
          ? Math.max(0, Math.min(options.length - 1, Number(q.answerIndex)))
          : 0;
        return {
          id: `q-${idx + 1}`,
          type,
          question: prompt,
          options,
          answerIndex,
          correctAnswer: options[answerIndex],
          explanation,
        };
      }

      if (type === 'true_false') {
        const boolVal = String(q?.correctAnswer ?? q?.answer ?? 'true').toLowerCase().startsWith('t');
        return {
          id: `q-${idx + 1}`,
          type,
          question: prompt,
          options: ['True', 'False'],
          answerIndex: boolVal ? 0 : 1,
          correctAnswer: boolVal ? 'True' : 'False',
          explanation,
        };
      }

      return {
        id: `q-${idx + 1}`,
        type: 'short_answer',
        question: prompt,
        options: [],
        correctAnswer: cleanText(q?.correctAnswer || q?.sampleAnswer, 320),
        keywords: Array.isArray(q?.keywords)
          ? q.keywords.map((k) => cleanText(k, 40).toLowerCase()).filter(Boolean).slice(0, 8)
          : [],
        explanation,
      };
    })
    .filter(Boolean)
    .slice(0, 8);

  const safeId = sanitizeStoryAssetId(raw.id || meta.storyId) || `story-${Date.now()}`;
  const totalWords = scenes.reduce((acc, s) => acc + s.narration.split(/\s+/).filter(Boolean).length, 0);
  const computedMinutes = Math.max(1, Math.min(20, Math.round(totalWords / 110) || meta.estimatedMinutes || 4));

  return {
    ok: true,
    story: {
      id: safeId,
      title,
      topic: cleanText(meta.topic || title, 220),
      category: meta.category || 'Adventure',
      stageId: meta.stageId || 'classes-6-8',
      stageLabel: meta.stageLabel || 'Classes 6–8',
      ageGroup: meta.ageGroup || '11–14 years',
      level: meta.level || 'Intermediate',
      difficulty: meta.difficulty || 'medium',
      length: meta.length || 'medium',
      language: meta.language || 'English',
      estimatedMinutes: computedMinutes,
      summary,
      lesson: lesson || 'Curiosity, kindness, and thoughtful choices help us overcome challenges.',
      artStyle,
      coverImagePrompt: coverImagePrompt || `${title}. ${summary.slice(0, 220)}`,
      characters,
      scenes,
      keyEvents,
      comprehensionQuestions,
      aiGenerated: true,
    },
  };
}

/**
 * Builds a consistent, age-appropriate, strictly text-free prompt for cover or scene illustration.
 */
export function buildIllustrationPrompt({ story, scene = null, isCover = false }) {
  const charGuide = Array.isArray(story?.characters) && story.characters.length > 0
    ? story.characters
        .map((c) => `${c.name}${c.visualDescription ? ` (${c.visualDescription})` : ''}`)
        .join('; ')
    : '';

  const ageMood = /6–8|8–11/.test(story?.ageGroup || '')
    ? 'bright, warm, friendly children’s picture-book mood, safe and expressive characters'
    : /11–14|14–16/.test(story?.ageGroup || '')
      ? 'polished young-adult graphic novel / illustrated novel atmosphere, vibrant and imaginative'
      : 'refined editorial storybook illustration, atmospheric cinematic lighting, sophisticated composition';

  const subject = isCover
    ? `Book cover illustration for the story "${story?.title || 'Original Story'}". Focus scene: ${story?.coverImagePrompt || story?.summary || ''}`
    : `Illustration specifically depicting Scene ${scene?.sceneNumber || 1} ("${scene?.title || ''}"): ${scene?.imagePrompt || scene?.narration || ''}`;

  return [
    subject,
    charGuide ? `Keep character appearances strictly consistent: ${charGuide}.` : '',
    `Art style: ${story?.artStyle || 'warm painterly storybook illustration'}.`,
    `Audience tone: ${ageMood}.`,
    'CRITICAL RULES: Absolutely no text, no words, no letters, no numbers, no speech bubbles, no watermarks, no borders, no captions inside the image.',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Evaluates learner answers for MCQ, True/False, and Short Answer comprehension questions.
 */
export function evaluateComprehensionAnswers(questions = [], answers = {}) {
  const list = Array.isArray(questions) ? questions : [];
  if (list.length === 0) {
    return { results: [], correctCount: 0, totalCount: 0, score: 0 };
  }

  let earned = 0;
  const results = list.map((q) => {
    const rawAnswer = answers[q.id];
    if (q.type === 'mcq' || q.type === 'true_false') {
      const pickedIdx = Number(rawAnswer);
      const answered = Number.isInteger(pickedIdx) && pickedIdx >= 0;
      const isCorrect = answered && pickedIdx === q.answerIndex;
      if (isCorrect) earned += 1;
      return {
        id: q.id,
        type: q.type,
        answered,
        isCorrect,
        correctAnswer: q.correctAnswer,
        explanation: q.explanation || '',
      };
    }

    // Short answer: credit meaningful response matching key concepts or strong sentence length
    const text = String(rawAnswer || '').trim();
    const answered = text.length > 0;
    const lower = text.toLowerCase();
    const keywords = Array.isArray(q.keywords) ? q.keywords : [];
    const matchedKeywords = keywords.filter((kw) => kw && lower.includes(kw));
    const isCorrect = answered && (
      matchedKeywords.length >= Math.max(1, Math.ceil(keywords.length * 0.4))
      || (keywords.length === 0 && text.split(/\s+/).length >= 5)
    );
    if (isCorrect) earned += 1;
    else if (answered && text.split(/\s+/).length >= 5) earned += 0.5;

    return {
      id: q.id,
      type: q.type,
      answered,
      isCorrect,
      partial: answered && !isCorrect && text.split(/\s+/).length >= 5,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation || '',
    };
  });

  const score = Math.round((earned / list.length) * 100);
  return {
    results,
    correctCount: Math.round(earned * 10) / 10,
    totalCount: list.length,
    score,
  };
}
