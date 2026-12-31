import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildIllustrationPrompt,
  evaluateComprehensionAnswers,
  normalizeGeneratedStory,
  resolveStoryStage,
  sanitizeStoryAssetId,
  STORY_CATEGORIES,
  validateStoryInput,
} from './storyWorld.js';

test('STORY_CATEGORIES covers all 10 required StoryWorld genres', () => {
  for (const cat of [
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
  ]) {
    assert.ok(STORY_CATEGORIES.includes(cat), `Missing category: ${cat}`);
  }
});

test('sanitizeStoryAssetId blocks path traversal and unsafe characters', () => {
  assert.equal(sanitizeStoryAssetId('scene-1'), 'scene-1');
  assert.equal(sanitizeStoryAssetId('st_abc123_def4'), 'st_abc123_def4');
  assert.equal(sanitizeStoryAssetId('../secret'), '');
  assert.equal(sanitizeStoryAssetId('foo/bar'), '');
  assert.equal(sanitizeStoryAssetId('foo.png'), '');
});

test('validateStoryInput enforces topic length and maps stage, age group, and length', () => {
  assert.equal(validateStoryInput({ topic: 'a' }).ok, false);
  const res = validateStoryInput({
    stageId: 'classes-1-2',
    category: 'Animals',
    topic: 'A brave little sparrow learning to cross the river',
    length: 'short',
    difficulty: 'easy',
    language: 'Telugu',
  });
  assert.equal(res.ok, true);
  assert.equal(res.value.stageLabel, 'Classes 1–2');
  assert.equal(res.value.ageGroup, '6–8 years');
  assert.equal(res.value.sceneCount, 3);
  assert.equal(res.value.language, 'Telugu');
});

test('resolveStoryStage maps curriculum labels reliably', () => {
  assert.equal(resolveStoryStage('Classes 9–10').ageGroup, '14–16 years');
  assert.equal(resolveStoryStage('Engineering').id, 'intermediate');
  assert.equal(resolveStoryStage('Working professional').id, 'adult');
});

test('normalizeGeneratedStory validates structured story output and rejects incomplete responses', () => {
  assert.equal(normalizeGeneratedStory({}).ok, false);
  assert.equal(normalizeGeneratedStory({ title: 'Test', summary: 'Sum', scenes: [{ narration: 'Only one scene is present here.' }] }).ok, false);

  const normalized = normalizeGeneratedStory(
    {
      title: 'The Rainy Library Helper',
      summary: 'A small robot helps students keep books dry during a storm.',
      lesson: 'Small acts of care protect what a community loves.',
      artStyle: 'warm watercolor storybook illustration',
      coverImagePrompt: 'A friendly teal helper robot holding an umbrella near a cozy village library.',
      characters: [{ name: 'Pip', role: 'Helper robot', visualDescription: 'Small round teal metal body with warm yellow eyes' }],
      scenes: [
        {
          title: 'Rain on the Tin Roof',
          narration: 'Heavy monsoon raindrops tapped loudly on the village library roof while Maya stacked picture books carefully.',
          imagePrompt: 'Maya and small teal robot Pip stacking books beside a sunlit rainy window.',
          vocabulary: [{ word: 'monsoon', definition: 'seasonal heavy rain', example: 'The monsoon cooled the fields.', nativeHint: 'వర్షాకాలం' }],
        },
        {
          title: 'A Clever Cover',
          narration: 'Pip noticed a tiny leak above the fairy-tale shelf and quickly rolled out a bright waterproof tarp to protect every page.',
          imagePrompt: 'Small teal robot Pip covering wooden bookshelves with a bright yellow tarp.',
          vocabulary: [{ word: 'protect', definition: 'to keep safe from harm', example: 'We protect our books.', nativeHint: 'రక్షించడం' }],
        },
      ],
      keyEvents: ['Storm starts', 'Pip spots the leak and saves the books'],
      comprehensionQuestions: [
        {
          type: 'mcq',
          question: 'Where did the story happen?',
          options: ['Village library', 'Train station', 'Beach', 'Market'],
          answerIndex: 0,
          explanation: 'They were protecting books in the village library.',
        },
        {
          type: 'true_false',
          question: 'Pip ignored the leak.',
          correctAnswer: 'False',
          explanation: 'Pip quickly covered the shelf with a tarp.',
        },
        {
          type: 'short_answer',
          question: 'How did Pip protect the books?',
          correctAnswer: 'Pip covered them with a waterproof tarp.',
          keywords: ['tarp', 'cover', 'waterproof'],
          explanation: 'Pip rolled out a tarp over the shelf.',
        },
      ],
    },
    { storyId: 'st_test_1', category: 'Science & Discovery', stageLabel: 'Classes 3–5', ageGroup: '8–11 years', level: 'Elementary' },
  );

  assert.equal(normalized.ok, true);
  assert.equal(normalized.story.scenes.length, 2);
  assert.equal(normalized.story.comprehensionQuestions.length, 3);
  assert.equal(normalized.story.aiGenerated, true);

  const imgPrompt = buildIllustrationPrompt({ story: normalized.story, scene: normalized.story.scenes[0], isCover: false });
  assert.match(imgPrompt, /no text/i);
  assert.match(imgPrompt, /Pip/);
  assert.match(imgPrompt, /Scene 1/);

  const evaluation = evaluateComprehensionAnswers(normalized.story.comprehensionQuestions, {
    'q-1': 0,
    'q-2': 1,
    'q-3': 'Pip used a waterproof tarp to cover the books.',
  });
  assert.equal(evaluation.score, 100);
  assert.equal(evaluation.correctCount, 3);
});
