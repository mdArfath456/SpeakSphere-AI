import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyStoryImageError,
  sanitizeSvgMarkup,
  shouldUseRasterImageModel,
} from './storyWorldService.js';

test('classifyStoryImageError detects Free Tier limit: 0 as paidKeyRequired instead of generic rate limit', () => {
  const err = Object.assign(
    new Error('429 Rate limit exceeded for model gemini-3.1-flash-lite-image (limit: 0 requests per day on Free Tier).'),
    { status: 429 },
  );
  const out = classifyStoryImageError(err);
  assert.equal(out.code, 'STORY_IMAGE_PAID_KEY_REQUIRED');
  assert.equal(out.paidKeyRequired, true);
  assert.equal(out.status, 402);
  assert.match(out.message, /Free Tier/i);
});

test('classifyStoryImageError handles auth, normal quota, timeout, and secret redaction', () => {
  const authErr = classifyStoryImageError(Object.assign(new Error('PERMISSION_DENIED AIzaSyABCDEF1234567890123456789'), { status: 403 }));
  assert.equal(authErr.code, 'STORY_IMAGE_PAID_KEY_REQUIRED');
  assert.equal(authErr.paidKeyRequired, true);
  assert.doesNotMatch(authErr.message, /AIza/);

  const quotaErr = classifyStoryImageError(Object.assign(new Error('429 Too many requests per minute'), { status: 429 }));
  assert.equal(quotaErr.code, 'STORY_IMAGE_QUOTA_EXCEEDED');
  assert.equal(Boolean(quotaErr.paidKeyRequired), false);

  const timeoutErr = classifyStoryImageError(Object.assign(new Error('Request timed out'), { status: 504 }));
  assert.equal(timeoutErr.code, 'STORY_IMAGE_TIMEOUT');
});

test('shouldUseRasterImageModel defaults to false without dedicated paid image key', () => {
  const origKey = process.env.STORY_IMAGE_GEMINI_API_KEY;
  const origProvider = process.env.STORY_IMAGE_PROVIDER;
  delete process.env.STORY_IMAGE_GEMINI_API_KEY;
  delete process.env.STORY_IMAGE_PROVIDER;

  assert.equal(shouldUseRasterImageModel(), false);

  process.env.STORY_IMAGE_PROVIDER = 'gemini-raster';
  assert.equal(shouldUseRasterImageModel(), true);

  process.env.STORY_IMAGE_PROVIDER = 'svg';
  assert.equal(shouldUseRasterImageModel(), false);

  if (origKey !== undefined) process.env.STORY_IMAGE_GEMINI_API_KEY = origKey;
  else delete process.env.STORY_IMAGE_GEMINI_API_KEY;
  if (origProvider !== undefined) process.env.STORY_IMAGE_PROVIDER = origProvider;
  else delete process.env.STORY_IMAGE_PROVIDER;
});

test('sanitizeSvgMarkup strips scripts, event handlers, external URLs, and injects viewBox/xmlns', () => {
  const dirty = [
    '```svg',
    '<svg onclick="alert(1)">',
    '<script>alert("xss")</script>',
    '<foreignObject><div>bad</div></foreignObject>',
    '<image href="https://evil.example/a.png" />',
    '<rect width="800" height="600" fill="#fde68a" onload="evil()" />',
    '<circle cx="200" cy="180" r="70" fill="#f59e0b" />',
    '<path d="M0 400 Q200 320 400 400 T800 400 L800 600 L0 600 Z" fill="#15803d" />',
    '<ellipse cx="520" cy="440" rx="60" ry="30" fill="#7c3aed" />',
    '<text>NO TEXT ALLOWED</text>',
    '</svg>',
    '```',
  ].join('\n');

  const res = sanitizeSvgMarkup(dirty, { width: 800, height: 600 });
  assert.equal(res.ok, true);
  assert.match(res.svg, /xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(res.svg, /viewBox="0 0 800 600"/);
  assert.doesNotMatch(res.svg, /<script/i);
  assert.doesNotMatch(res.svg, /<foreignObject/i);
  assert.doesNotMatch(res.svg, /<image/i);
  assert.doesNotMatch(res.svg, /<text/i);
  assert.doesNotMatch(res.svg, /onclick|onload/i);
  assert.doesNotMatch(res.svg, /evil\.example/i);

  // Rejects empty/too-simple SVG
  assert.equal(sanitizeSvgMarkup('<svg><rect width="10" height="10"/></svg>').ok, false);
});
