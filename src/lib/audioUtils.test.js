import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAudioMimeType,
  isSupportedAudioMimeType,
  pickBestRecorderMimeType,
  mapMediaError,
  mapSpeechRecognitionError,
  validateAudioPayload,
  formatConversationTimer,
} from './audioUtils.js';

test('normalizeAudioMimeType strips codecs and normalizes aliases', () => {
  assert.equal(normalizeAudioMimeType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(normalizeAudioMimeType('AUDIO/X-M4A; codecs=mp4a'), 'audio/mp4');
  assert.equal(normalizeAudioMimeType('audio/mp3'), 'audio/mpeg');
  assert.equal(normalizeAudioMimeType('audio/x-wav'), 'audio/wav');
  assert.equal(normalizeAudioMimeType('audio/ogg; codecs=opus'), 'audio/ogg');
});

test('isSupportedAudioMimeType allows supported formats and rejects others', () => {
  assert.equal(isSupportedAudioMimeType('audio/webm;codecs=opus'), true);
  assert.equal(isSupportedAudioMimeType('audio/mp4'), true);
  assert.equal(isSupportedAudioMimeType('audio/wav'), true);
  assert.equal(isSupportedAudioMimeType('video/avi'), false);
  assert.equal(isSupportedAudioMimeType('text/plain'), false);
});

test('pickBestRecorderMimeType chooses first supported candidate safely', () => {
  const picked = pickBestRecorderMimeType((m) => m === 'audio/mp4' || m === 'audio/ogg');
  assert.equal(picked, 'audio/mp4');
  assert.equal(pickBestRecorderMimeType(() => false), '');
  assert.equal(pickBestRecorderMimeType(undefined), '');
});

test('mapMediaError provides specific actionable diagnostics', () => {
  assert.equal(mapMediaError({}, { isSecureContext: false }).code, 'insecure-context');
  assert.equal(mapMediaError({ name: 'NotAllowedError' }).code, 'permission-denied');
  assert.equal(mapMediaError({ name: 'NotFoundError' }).code, 'no-microphone');
  assert.equal(mapMediaError({ name: 'NotReadableError' }).code, 'device-busy');
  assert.equal(mapMediaError({ name: 'SecurityError' }).code, 'security-error');
  assert.equal(mapMediaError({ name: 'NotSupportedError' }).code, 'unsupported-format');
});

test('mapSpeechRecognitionError does not swallow real Web Speech error codes', () => {
  assert.match(mapSpeechRecognitionError('not-allowed'), /permission was denied/i);
  assert.match(mapSpeechRecognitionError('audio-capture'), /No microphone/i);
  assert.match(mapSpeechRecognitionError('no-speech'), /No speech/i);
  assert.match(mapSpeechRecognitionError('network'), /network service/i);
});

test('validateAudioPayload validates size, duration, and MIME type', () => {
  assert.equal(validateAudioPayload({ size: 2048, mimeType: 'audio/webm;codecs=opus', durationMs: 1200 }).ok, true);
  assert.equal(validateAudioPayload({ size: 2048, mimeType: 'audio/webm', durationMs: 150 }).ok, false);
  assert.equal(validateAudioPayload({ size: 50, mimeType: 'audio/webm', durationMs: 1000 }).ok, false);
  assert.equal(validateAudioPayload({ size: 8_000_000, mimeType: 'audio/webm', durationMs: 5000 }).ok, false);
  assert.equal(validateAudioPayload({ size: 2048, mimeType: 'application/octet-stream', durationMs: 1000 }).ok, false);
});

test('formatConversationTimer formats MM:SS accurately', () => {
  assert.equal(formatConversationTimer(0), '00:00');
  assert.equal(formatConversationTimer(9), '00:09');
  assert.equal(formatConversationTimer(65), '01:05');
  assert.equal(formatConversationTimer(600), '10:00');
  assert.equal(formatConversationTimer(-5), '00:00');
});
