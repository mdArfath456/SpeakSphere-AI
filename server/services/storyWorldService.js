import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { callLsrwGemini, getLsrwGeminiConfig, sanitizeLsrwError } from './lsrwGeminiService.js';
import {
  buildIllustrationPrompt,
  normalizeGeneratedStory,
  sanitizeStoryAssetId,
  validateStoryInput,
} from '../../src/lib/storyWorld.js';
import {
  deleteGuestStoryAssets,
  findGuestStoryImage,
  saveGuestStoryImage,
} from './guestSessionService.js';

export const STORY_IMAGE_MODEL = String(process.env.STORY_IMAGE_MODEL || '').trim() || 'gemini-3.1-flash-lite-image';
export const STORY_ASSET_ROOT = path.resolve(process.cwd(), 'story-assets');
const STORY_IMAGE_TIMEOUT_MS = 60_000;
const PAID_BLOCK_COOLDOWN_MS = 30 * 60 * 1000;

const ALLOWED_IMAGE_MIME = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/svg+xml', 'svg'],
]);

const EXT_TO_MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
};

let cachedImageClient = null;
let cachedImageKey = '';
let rasterBlockedUntil = 0;

/**
 * Determines whether to attempt Gemini raster image generation.
 * Defaults to Free-Tier-safe AI SVG storybook artwork unless a dedicated
 * STORY_IMAGE_GEMINI_API_KEY or STORY_IMAGE_PROVIDER=gemini-raster is configured.
 */
export function shouldUseRasterImageModel() {
  if (Date.now() < rasterBlockedUntil) return false;
  const provider = String(process.env.STORY_IMAGE_PROVIDER || '').trim().toLowerCase();
  if (provider === 'svg' || provider === 'vector') return false;
  const dedicatedImageKey = String(process.env.STORY_IMAGE_GEMINI_API_KEY || '').trim();
  if (dedicatedImageKey) return true;
  if (provider === 'gemini-raster') return true;
  return false;
}

export function resetRasterCooldownForTests() {
  rasterBlockedUntil = 0;
}

/**
 * Isolated image generation client. Strictly never reads VOICE_GEMINI_API_KEY.
 */
function getStoryImageClient() {
  const dedicatedImageKey = String(process.env.STORY_IMAGE_GEMINI_API_KEY || '').trim();
  const platformKey = String(process.env.GEMINI_API_KEY || '').trim();
  const lsrwKey = getLsrwGeminiConfig().apiKey;
  const apiKey = dedicatedImageKey || platformKey || lsrwKey;
  if (!apiKey) return { client: null, keySource: 'none' };
  const keySource = dedicatedImageKey ? 'story-image' : platformKey ? 'platform' : 'lsrw';
  if (!cachedImageClient || cachedImageKey !== apiKey) {
    cachedImageClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        timeout: STORY_IMAGE_TIMEOUT_MS,
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });
    cachedImageKey = apiKey;
  }
  return { client: cachedImageClient, keySource };
}

function getSafeStoryDir(uid, storyId) {
  const safeUid = sanitizeStoryAssetId(uid);
  const safeStoryId = sanitizeStoryAssetId(storyId);
  if (!safeUid || !safeStoryId) return null;
  const resolved = path.resolve(STORY_ASSET_ROOT, safeUid, safeStoryId);
  if (!resolved.startsWith(`${STORY_ASSET_ROOT}${path.sep}`)) return null;
  return resolved;
}

function ensureAssetRoot() {
  fs.mkdirSync(STORY_ASSET_ROOT, { recursive: true });
}

export function findCachedStoryImage({ uid, storyId, assetId, isGuest = false }) {
  const safeStoryId = sanitizeStoryAssetId(storyId);
  const safeAssetId = sanitizeStoryAssetId(assetId);
  if (!safeStoryId || !safeAssetId) return null;

  if (isGuest || String(uid || '').startsWith('guest_')) {
    return findGuestStoryImage({ uid, storyId: safeStoryId, assetId: safeAssetId });
  }

  const dir = getSafeStoryDir(uid, safeStoryId);
  if (!dir) return null;

  for (const ext of Object.keys(EXT_TO_MIME)) {
    const candidate = path.resolve(dir, `${safeAssetId}.${ext}`);
    if (!candidate.startsWith(`${dir}${path.sep}`)) continue;
    if (fs.existsSync(candidate)) {
      return {
        filePath: candidate,
        mimeType: EXT_TO_MIME[ext],
        ext,
        renderMode: ext === 'svg' ? 'svg' : 'raster',
      };
    }
  }
  return null;
}

export function saveStoryImageToCache({ uid, storyId, assetId, mimeType, buffer, isGuest = false }) {
  const safeStoryId = sanitizeStoryAssetId(storyId);
  const safeAssetId = sanitizeStoryAssetId(assetId);
  const ext = ALLOWED_IMAGE_MIME.get(mimeType);
  if (!safeStoryId || !safeAssetId || !ext || !Buffer.isBuffer(buffer) || buffer.length < 100) {
    throw new Error('Could not store generated story image safely.');
  }

  if (isGuest || String(uid || '').startsWith('guest_')) {
    return saveGuestStoryImage({
      uid,
      storyId: safeStoryId,
      assetId: safeAssetId,
      mimeType,
      ext,
      buffer,
    });
  }

  const dir = getSafeStoryDir(uid, safeStoryId);
  if (!dir) {
    throw new Error('Could not store generated story image safely.');
  }
  ensureAssetRoot();
  fs.mkdirSync(dir, { recursive: true });

  // Remove stale variants with different extension before saving
  for (const otherExt of Object.keys(EXT_TO_MIME)) {
    const stalePath = path.resolve(dir, `${safeAssetId}.${otherExt}`);
    if (stalePath.startsWith(`${dir}${path.sep}`) && fs.existsSync(stalePath)) {
      try {
        fs.unlinkSync(stalePath);
      } catch {
        // Ignore cleanup failure
      }
    }
  }

  const target = path.resolve(dir, `${safeAssetId}.${ext}`);
  if (!target.startsWith(`${dir}${path.sep}`)) {
    throw new Error('Invalid image cache path.');
  }
  fs.writeFileSync(target, buffer);
  return { filePath: target, mimeType, ext };
}

export function deleteCachedStoryAssets({ uid, storyId, isGuest = false }) {
  const safeStoryId = sanitizeStoryAssetId(storyId);
  if (!safeStoryId) return false;
  if (isGuest || String(uid || '').startsWith('guest_')) {
    return deleteGuestStoryAssets({ uid, storyId: safeStoryId });
  }
  const dir = getSafeStoryDir(uid, safeStoryId);
  if (!dir || !fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

/**
 * Strictly sanitizes AI-generated SVG markup against XSS, external loads, and malformed payloads.
 * Returns `{ ok: true, svg }` or `{ ok: false, error }`.
 */
export function sanitizeSvgMarkup(rawOutput, { width = 800, height = 600 } = {}) {
  if (!rawOutput || typeof rawOutput !== 'string') {
    return { ok: false, error: 'Empty SVG output.' };
  }

  const unfenced = rawOutput
    .trim()
    .replace(/^```(?:svg|xml|html)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const startIdx = unfenced.search(/<svg\b/i);
  const endIdx = unfenced.toLowerCase().lastIndexOf('</svg>');
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) {
    return { ok: false, error: 'Output did not contain a complete <svg> illustration.' };
  }

  let svg = unfenced.slice(startIdx, endIdx + 6);

  // Strip comments, doctype, entity declarations, and executable/external embedding tags
  svg = svg
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<!(?:DOCTYPE|ENTITY)[^>]*>/gi, '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed|style|link|meta|audio|video|image|feImage|text)\b[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|foreignObject|iframe|object|embed|style|link|meta|audio|video|image|feImage|text)\b[^>]*\/?>/gi, '');

  // Strip all event-handler attributes (on*)
  svg = svg.replace(/\s+on[a-z0-9_-]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Strip unsafe URL protocols in href / xlink:href / src / filter / fill / clip-path
  svg = svg.replace(/\s+(?:xlink:)?href\s*=\s*(["'])\s*(?!#)[\s\S]*?\1/gi, '');
  svg = svg.replace(/\s+src\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
  svg = svg.replace(/url\(\s*['"]?\s*(?!#)[^)]*\)/gi, 'none');
  svg = svg.replace(/(?:javascript|vbscript|data)\s*:/gi, '');

  // Ensure proper xmlns and viewBox on root <svg>
  const openTagMatch = svg.match(/^<svg\b[^>]*>/i);
  if (!openTagMatch) {
    return { ok: false, error: 'Invalid root SVG tag.' };
  }
  let openTag = openTagMatch[0];
  if (!/\bxmlns\s*=/i.test(openTag)) {
    openTag = openTag.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/\bviewBox\s*=/i.test(openTag)) {
    openTag = openTag.replace(/^<svg\b/i, `<svg viewBox="0 0 ${width} ${height}"`);
  }
  if (!/\bpreserveAspectRatio\s*=/i.test(openTag)) {
    openTag = openTag.replace(/^<svg\b/i, '<svg preserveAspectRatio="xMidYMid slice"');
  }
  svg = `${openTag}${svg.slice(openTagMatch[0].length)}`;

  // Verify the SVG has real vector shapes (not blank)
  const shapeCount = (svg.match(/<\s*(?:path|rect|circle|ellipse|polygon|polyline|line)\b/gi) || []).length;
  if (shapeCount < 4) {
    return { ok: false, error: 'Generated SVG illustration was too simple.' };
  }
  if (svg.length < 200 || svg.length > 180_000) {
    return { ok: false, error: 'Generated SVG illustration size was out of bounds.' };
  }

  return { ok: true, svg };
}

function makeStoryId() {
  return `st_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Generates a full original multi-scene story using Gemini (LSRW engine).
 */
export async function generateFullStory(rawInput) {
  const validated = validateStoryInput(rawInput);
  if (!validated.ok) {
    const err = new Error(validated.error);
    err.status = 400;
    err.code = 'STORY_INVALID_INPUT';
    throw err;
  }

  const meta = validated.value;
  const storyId = makeStoryId();

  const systemInstruction = `You are a master children's and young-adult English fiction author and language educator for SpeakSphere AI.
Create a 100% ORIGINAL, heartwarming, vivid, age-appropriate story tailored strictly to the learner's profile.

Target learner:
- Stage: ${meta.stageLabel} (${meta.ageGroup})
- English reading level: ${meta.level}
- Difficulty: ${meta.difficulty}
- Category: ${meta.category}
- Topic requested by learner: "${meta.topic}"
- Preferred feedback/glossary language: ${meta.language}

Strict requirements:
1. Content MUST match the requested topic and category creatively. Do NOT reuse generic templates.
2. Keep every scene completely safe, respectful, positive, and age-appropriate for ${meta.ageGroup}.
3. Produce EXACTLY ${meta.sceneCount} sequential story scenes that form a complete story arc (beginning, development, climax/turning point, resolution).
4. Each scene narration must be ${meta.sentencesPerScene} clear, well-crafted sentences matching ${meta.level} English.
5. Define 1–3 main characters with detailed, consistent visual descriptions (clothing colors, hair, age, accessories) so every illustration keeps the same look.
6. Define one cohesive "artStyle" matching ${meta.ageGroup} and ${meta.category}.
7. Each scene MUST include a concrete, visual "imagePrompt" describing the exact action, setting, and characters in that specific scene (no text/letters in images).
8. Also include a "coverImagePrompt" summarizing the iconic moment of the story for the cover illustration.
9. Each scene MUST include 2–3 useful vocabulary words taken directly from that scene's narration, with clear definition, example sentence, and short "nativeHint" in ${meta.language}.
10. Include 4 comprehension questions: 2 "mcq" (4 distinct options, 0-based answerIndex), 1 "true_false", and 1 "short_answer" (with sample correctAnswer + 3–5 keywords).
11. Provide 3–5 concise "keyEvents", a clear "summary", and a thoughtful "lesson" (main takeaway).

Return valid JSON only matching the requested schema.`;

  const responseSchema = {
    type: 'object',
    properties: {
      title: { type: 'string' },
      summary: { type: 'string' },
      lesson: { type: 'string' },
      artStyle: { type: 'string' },
      coverImagePrompt: { type: 'string' },
      characters: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            role: { type: 'string' },
            visualDescription: { type: 'string' },
          },
          required: ['name', 'role', 'visualDescription'],
        },
      },
      scenes: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            narration: { type: 'string' },
            imagePrompt: { type: 'string' },
            vocabulary: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  word: { type: 'string' },
                  definition: { type: 'string' },
                  example: { type: 'string' },
                  nativeHint: { type: 'string' },
                },
                required: ['word', 'definition', 'example', 'nativeHint'],
              },
            },
          },
          required: ['title', 'narration', 'imagePrompt', 'vocabulary'],
        },
      },
      keyEvents: {
        type: 'array',
        items: { type: 'string' },
      },
      comprehensionQuestions: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            type: { type: 'string' },
            question: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            answerIndex: { type: 'integer' },
            correctAnswer: { type: 'string' },
            keywords: { type: 'array', items: { type: 'string' } },
            explanation: { type: 'string' },
          },
          required: ['type', 'question', 'explanation'],
        },
      },
    },
    required: [
      'title',
      'summary',
      'lesson',
      'artStyle',
      'coverImagePrompt',
      'characters',
      'scenes',
      'keyEvents',
      'comprehensionQuestions',
    ],
  };

  const result = await callLsrwGemini({
    systemInstruction,
    input: `Create an original ${meta.category} story about: ${meta.topic}. Target ${meta.sceneCount} scenes for ${meta.stageLabel} (${meta.ageGroup}).`,
    responseSchema,
    jsonMode: true,
    thinkingLevel: 'low',
    timeoutMs: 45000,
    label: 'storyworld-generate',
  });

  const normalized = normalizeGeneratedStory(result.data, { ...meta, storyId });
  if (!normalized.ok) {
    const err = new Error(normalized.error);
    err.status = 502;
    err.code = 'STORY_INVALID_RESPONSE';
    throw err;
  }

  return {
    story: normalized.story,
    model: result.model,
    latencyMs: result.latencyMs,
  };
}

export function classifyStoryImageError(err) {
  const status = Number(err?.status ?? err?.statusCode ?? 0) || 0;
  const raw = sanitizeLsrwError(err?.message || err?.error?.message || String(err || 'Image generation failed'));
  const lower = raw.toLowerCase();

  // Detect Free Tier zero-quota limits (returned as HTTP 429 by Gemini API) before generic rate-limit handling
  if (
    lower.includes('limit: 0')
    || (lower.includes('free tier') && (status === 429 || lower.includes('rate limit') || lower.includes('quota')))
    || lower.includes('upgrade your tier')
  ) {
    const out = new Error(
      `AI raster image generation is disabled on the Free Tier for ${STORY_IMAGE_MODEL} (limit: 0).`,
    );
    out.status = 402;
    out.code = 'STORY_IMAGE_PAID_KEY_REQUIRED';
    out.paidKeyRequired = true;
    return out;
  }

  if (
    status === 401
    || status === 403
    || lower.includes('billing')
    || lower.includes('paid')
    || lower.includes('api_key_invalid')
    || lower.includes('permission_denied')
    || lower.includes('unauthenticated')
  ) {
    const out = new Error(
      'AI raster illustration generation requires a valid paid Gemini API key.',
    );
    out.status = status === 403 ? 403 : 401;
    out.code = 'STORY_IMAGE_PAID_KEY_REQUIRED';
    out.paidKeyRequired = true;
    return out;
  }

  if (status === 429 || lower.includes('quota') || lower.includes('resource_exhausted') || lower.includes('rate limit')) {
    const out = new Error('Illustration quota or rate limit was reached. Please wait a moment and tap Retry.');
    out.status = 429;
    out.code = 'STORY_IMAGE_QUOTA_EXCEEDED';
    return out;
  }

  if (status === 404 || lower.includes('not_found') || lower.includes('model')) {
    const out = new Error(`Image model "${STORY_IMAGE_MODEL}" is currently unavailable for this API key.`);
    out.status = 404;
    out.code = 'STORY_IMAGE_MODEL_UNAVAILABLE';
    out.paidKeyRequired = true;
    return out;
  }

  if (lower.includes('timeout') || lower.includes('timed out') || status === 504) {
    const out = new Error('Illustration generation timed out. Please tap Retry.');
    out.status = 504;
    out.code = 'STORY_IMAGE_TIMEOUT';
    return out;
  }

  const out = new Error(raw || 'Could not generate illustration right now. Please tap Retry.');
  out.status = status >= 400 && status <= 599 ? status : 502;
  out.code = 'STORY_IMAGE_FAILED';
  return out;
}

function runWithImageTimeout(promise, timeoutMs = STORY_IMAGE_TIMEOUT_MS) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Illustration generation timed out after ${Math.round(timeoutMs / 1000)}s.`);
      err.status = 504;
      err.code = 'STORY_IMAGE_TIMEOUT';
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

function extractImageBlock(interaction) {
  if (interaction?.output_image?.data) {
    return interaction.output_image;
  }
  if (Array.isArray(interaction?.steps)) {
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        const found = step.content.find((b) => b?.type === 'image' && b?.data);
        if (found) return found;
      }
    }
  }
  if (Array.isArray(interaction?.outputs)) {
    const found = interaction.outputs.find((o) => o?.type === 'image' && o?.data);
    if (found) return found;
  }
  return null;
}

/**
 * Generates a rich, story-specific, character-consistent SVG storybook illustration
 * directly via the existing Free Tier Gemini text model (`LSRW_GEMINI_API_KEY` / `GEMINI_API_KEY`).
 */
async function generateStorySvgIllustration({ story, scene = null, isCover = false }) {
  const width = isCover ? 1280 : 800;
  const height = isCover ? 720 : 600;
  const visualPrompt = buildIllustrationPrompt({ story, scene, isCover });

  const systemInstruction = `You are a gifted children's book vector illustrator creating a lush, charming, layered SVG illustration.
Output ONLY raw valid SVG markup starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"> and ending with </svg>.
Do NOT include markdown fences, commentary, or explanations.

Artistic requirements:
- Depict the EXACT requested scene, setting, props, lighting, and characters faithfully.
- Use cohesive, warm, inviting storybook colors with <defs> linearGradient/radialGradient sky, background depth layers, soft ground shadows, rim highlights, and atmospheric lighting.
- Compose foreground, midground, and background clearly with 25–60 crisp vector shapes (<path>, <circle>, <ellipse>, <rect>, <polygon>, <polyline>, <line>).
- Keep every character's clothing colors, hair, species, and accessories strictly consistent with the character visual descriptions.
- Make the illustration expressive, balanced, and age-appropriate for ${story?.ageGroup || 'children and learners'}.

Strict safety & technical rules:
- Absolutely NO <text>, NO words, NO letters, NO numbers, NO speech bubbles.
- NO <script>, NO <style>, NO <image>, NO <foreignObject>, NO external URLs, NO event attributes.`;

  const input = [
    `Story title: ${String(story?.title || '').slice(0, 140)}`,
    `Category: ${String(story?.category || 'Adventure').slice(0, 40)}`,
    scene ? `Scene ${scene.sceneNumber || 1}: ${scene.title || ''}` : 'Cover illustration',
    scene?.narration ? `Scene narration: ${String(scene.narration).slice(0, 600)}` : '',
    `Scene visual brief: ${visualPrompt}`,
    `Canvas: viewBox="0 0 ${width} ${height}"`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const result = await callLsrwGemini({
    systemInstruction,
    input,
    jsonMode: false,
    thinkingLevel: 'low',
    timeoutMs: 35000,
    label: isCover ? 'storyworld-svg-cover' : `storyworld-svg-${scene?.sceneId || 'scene'}`,
  });

  const sanitized = sanitizeSvgMarkup(result.text, { width, height });
  if (!sanitized.ok) {
    const err = new Error(sanitized.error);
    err.status = 502;
    err.code = 'STORY_IMAGE_INVALID_SVG';
    throw err;
  }

  return {
    buffer: Buffer.from(sanitized.svg, 'utf-8'),
    mimeType: 'image/svg+xml',
    model: result.model,
    promptUsed: visualPrompt,
    renderMode: 'svg',
  };
}

/**
 * Generates and caches a single story cover or scene illustration server-side.
 * Uses Gemini raster image model when a dedicated paid key / raster provider is enabled,
 * and seamlessly generates custom, scene-specific AI SVG storybook artwork on the Free Tier key.
 * Never returns unrelated stock or generic placeholder images.
 */
export async function generateAndCacheStoryImage({
  uid,
  storyId,
  assetId,
  story,
  scene = null,
  isCover = false,
  forceRegenerate = false,
  isGuest = false,
}) {
  const safeStoryId = sanitizeStoryAssetId(storyId);
  const safeAssetId = sanitizeStoryAssetId(assetId);
  if (!safeStoryId || !safeAssetId) {
    const err = new Error('Invalid story or scene identifier.');
    err.status = 400;
    err.code = 'STORY_IMAGE_INVALID_ID';
    throw err;
  }

  if (!forceRegenerate) {
    const cached = findCachedStoryImage({ uid, storyId: safeStoryId, assetId: safeAssetId, isGuest });
    if (cached) {
      return {
        cached: true,
        assetId: safeAssetId,
        storyId: safeStoryId,
        mimeType: cached.mimeType,
        renderMode: cached.renderMode,
        url: `/api/ai/storyworld/images/${safeStoryId}/${safeAssetId}`,
      };
    }
  }

  const startedAt = Date.now();

  // Attempt raster image generation ONLY when explicitly enabled or dedicated paid key is supplied
  if (shouldUseRasterImageModel()) {
    const { client, keySource } = getStoryImageClient();
    if (client) {
      const prompt = buildIllustrationPrompt({ story, scene, isCover });
      const aspectRatio = isCover ? '16:9' : '4:3';
      try {
        const interaction = await runWithImageTimeout(
          client.interactions.create({
            model: STORY_IMAGE_MODEL,
            input: prompt,
            response_format: {
              type: 'image',
              aspect_ratio: aspectRatio,
            },
            store: false,
          }),
          STORY_IMAGE_TIMEOUT_MS,
        );

        const imageBlock = extractImageBlock(interaction);
        if (imageBlock?.data) {
          const mimeType = ALLOWED_IMAGE_MIME.has(imageBlock.mime_type)
            ? imageBlock.mime_type
            : 'image/png';
          const buffer = Buffer.from(imageBlock.data, 'base64');
          if (buffer.length >= 100 && buffer.length <= 8 * 1024 * 1024) {
            saveStoryImageToCache({ uid, storyId: safeStoryId, assetId: safeAssetId, mimeType, buffer, isGuest });
            console.info(
              `[STORYWORLD_IMAGE] mode=raster model=${STORY_IMAGE_MODEL} keySource=${keySource} asset=${safeAssetId} durationMs=${Date.now() - startedAt} bytes=${buffer.length} status=ok`,
            );
            return {
              cached: false,
              assetId: safeAssetId,
              storyId: safeStoryId,
              mimeType,
              renderMode: 'raster',
              url: `/api/ai/storyworld/images/${safeStoryId}/${safeAssetId}`,
              model: STORY_IMAGE_MODEL,
              promptUsed: prompt,
            };
          }
        }
      } catch (err) {
        const classified = classifyStoryImageError(err);
        if (classified.paidKeyRequired) {
          rasterBlockedUntil = Date.now() + PAID_BLOCK_COOLDOWN_MS;
          console.info(
            `[STORYWORLD_IMAGE] raster unavailable (${classified.code}); switching to custom AI SVG storybook artwork`,
          );
        } else {
          throw classified;
        }
      }
    }
  }

  // Free-Tier-compatible path: generate custom, scene-specific AI SVG storybook artwork via Gemini
  try {
    const svgResult = await generateStorySvgIllustration({ story, scene, isCover });
    saveStoryImageToCache({
      uid,
      storyId: safeStoryId,
      assetId: safeAssetId,
      mimeType: svgResult.mimeType,
      buffer: svgResult.buffer,
      isGuest,
    });

    console.info(
      `[STORYWORLD_IMAGE] mode=svg model=${svgResult.model} asset=${safeAssetId} durationMs=${Date.now() - startedAt} bytes=${svgResult.buffer.length} status=ok`,
    );

    return {
      cached: false,
      assetId: safeAssetId,
      storyId: safeStoryId,
      mimeType: svgResult.mimeType,
      renderMode: 'svg',
      url: `/api/ai/storyworld/images/${safeStoryId}/${safeAssetId}`,
      model: svgResult.model,
      promptUsed: svgResult.promptUsed,
    };
  } catch (err) {
    const status = Number(err?.status) >= 400 && Number(err?.status) < 600 ? Number(err.status) : 502;
    const out = new Error(sanitizeLsrwError(err?.message || 'Could not generate illustration right now. Please tap Retry.'));
    out.status = status;
    out.code = err?.code || 'STORY_IMAGE_FAILED';
    console.warn(
      `[STORYWORLD_IMAGE] mode=svg asset=${safeAssetId} durationMs=${Date.now() - startedAt} status=error code=${out.code}`,
    );
    throw out;
  }
}

/**
 * Generates personalized reading summary & comprehension feedback for the completed story.
 */
export async function generateStorySummaryFeedback({
  storyTitle = '',
  storySummary = '',
  userSummary = '',
  comprehensionScore = 0,
  missedQuestions = [],
  level = 'Intermediate',
  ageGroup = '11–14 years',
  language = 'English',
}) {
  const safeUserSummary = String(userSummary || '').trim().slice(0, 1000);
  const missedList = Array.isArray(missedQuestions)
    ? missedQuestions.slice(0, 5).map((q) => `- ${String(q).slice(0, 200)}`).join('\n')
    : '';

  const systemInstruction = `You are a warm, encouraging English reading coach giving personalized feedback for a completed story.
Audience: ${ageGroup} learner at ${level} English level.
Feedback/native tip language: ${language}.
Return valid JSON only with encouraging, accurate, age-appropriate feedback.`;

  const responseSchema = {
    type: 'object',
    properties: {
      overallFeedback: { type: 'string' },
      strengths: { type: 'string' },
      nextStepTip: { type: 'string' },
      improvedSummary: { type: 'string' },
      vocabularyTip: { type: 'string' },
      nativeTip: { type: 'string' },
    },
    required: ['overallFeedback', 'strengths', 'nextStepTip', 'improvedSummary', 'vocabularyTip', 'nativeTip'],
  };

  const input = [
    `Story: ${String(storyTitle || '').slice(0, 140)}`,
    `Story summary: ${String(storySummary || '').slice(0, 800)}`,
    `Comprehension quiz score: ${Math.max(0, Math.min(100, Math.round(Number(comprehensionScore) || 0)))}%`,
    missedList ? `Questions needing review:\n${missedList}` : 'The learner answered all questions well.',
    safeUserSummary ? `Learner's own summary:\n${safeUserSummary}` : 'The learner did not write a personal summary yet.',
  ].join('\n\n');

  const result = await callLsrwGemini({
    systemInstruction,
    input,
    responseSchema,
    jsonMode: true,
    thinkingLevel: 'minimal',
    timeoutMs: 30000,
    label: 'storyworld-summary-feedback',
  });

  return result.data;
}
