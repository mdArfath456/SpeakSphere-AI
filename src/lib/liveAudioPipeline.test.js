import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  resampleFloat32,
  float32ToInt16Pcm,
  int16PcmBytesToFloat32,
  computeRmsLevel,
  detectVoiceActivity,
  bytesToBase64,
  base64ToBytes,
  mapLiveErrorMessage,
  computeReconnectDelayMs,
  isNonRetryableLiveCode,
  mapLiveErrorCodeToState,
} from './liveAudioPipeline.js';
import {
  sanitizeLiveVoice,
  sanitizeLiveLanguage,
  buildLiveTutorSystemInstruction,
  classifyLiveError,
} from '../../server/live/liveVoiceService.js';

describe('Gemini Live Audio Pipeline (PCM16)', () => {
  it('downsamples 48kHz audio accurately to 16kHz target length', () => {
    const input = new Float32Array(4800);
    for (let i = 0; i < input.length; i += 1) input[i] = Math.sin(i * 0.05);
    const out = resampleFloat32(input, 48000, 16000);
    assert.equal(out.length, 1600);
  });

  it('round-trips Float32 -> PCM16 little-endian -> Float32 faithfully', () => {
    const src = new Float32Array([-1, -0.5, 0, 0.5, 0.99]);
    const pcm16 = float32ToInt16Pcm(src);
    const restored = int16PcmBytesToFloat32(new Uint8Array(pcm16.buffer));
    assert.equal(restored.length, src.length);
    for (let i = 0; i < src.length; i += 1) {
      assert.ok(Math.abs(restored[i] - src[i]) < 0.002);
    }
  });

  it('encodes and decodes base64 byte buffers cleanly', () => {
    const sample = new Uint8Array([0, 12, 127, 128, 255, 42]);
    const b64 = bytesToBase64(sample);
    const back = base64ToBytes(b64);
    assert.deepEqual(Array.from(back), Array.from(sample));
  });

  it('computes RMS level and voice activity detection accurately', () => {
    const silence = new Float32Array(128);
    const speech = new Float32Array(128).fill(0.25);
    assert.equal(computeRmsLevel(silence), 0);
    assert.equal(detectVoiceActivity(computeRmsLevel(silence)), false);
    assert.ok(computeRmsLevel(speech) > 0.5);
    assert.equal(detectVoiceActivity(computeRmsLevel(speech)), true);
  });

  it('maps microphone permission and device errors clearly', () => {
    assert.ok(mapLiveErrorMessage({ name: 'NotAllowedError' }).toLowerCase().includes('permission'));
    assert.ok(mapLiveErrorMessage({ name: 'NotFoundError' }).toLowerCase().includes('no microphone'));
  });
});

describe('Gemini Live Voice Service', () => {
  it('validates allowed voices and languages safely', () => {
    assert.equal(sanitizeLiveVoice('Kore'), 'Kore');
    assert.equal(sanitizeLiveVoice('UnknownVoice'), 'Zephyr');
    assert.equal(sanitizeLiveLanguage('Telugu'), 'Telugu');
    assert.equal(sanitizeLiveLanguage('Invalid'), 'English');
  });

  it('builds conversational tutor instructions with multilingual switching and curriculum context', () => {
    const prompt = buildLiveTutorSystemInstruction({
      displayName: 'Ananya',
      educationStage: 'Classes 9–10',
      programme: 'Secondary School',
      level: 'Intermediate',
      topic: 'Travel & Directions',
      language: 'Hindi',
      explainInMyLanguage: true,
    });
    assert.ok(prompt.includes('Ananya'));
    assert.ok(prompt.includes('Classes 9–10'));
    assert.ok(prompt.includes('Travel & Directions'));
    assert.ok(prompt.includes('Hindi'));
    assert.ok(prompt.includes('Never output markdown'));
  });

  it('classifies Live API auth, quota, and unavailable model errors cleanly', () => {
    assert.equal(classifyLiveError({ message: 'API_KEY_INVALID' }).code, 'LIVE_AUTH_FAILED');
    assert.equal(classifyLiveError({ message: 'RESOURCE_EXHAUSTED quota' }).code, 'LIVE_QUOTA_EXCEEDED');
    assert.equal(classifyLiveError({ message: 'model not found' }).code, 'LIVE_MODEL_UNAVAILABLE');
    assert.equal(classifyLiveError({ message: 'Policy violation' }, { closeCode: 1008, keySource: 'custom' }).code, 'LIVE_MODEL_UNAVAILABLE');
    assert.ok(classifyLiveError({ message: '403 permission denied' }, { keySource: 'custom' }).message.includes('CUSTOM_GEMINI_API_KEY'));
    assert.equal(classifyLiveError({ message: 'bad field' }, { closeCode: 1007 }).code, 'LIVE_INVALID_CONFIG');
    assert.equal(classifyLiveError({ message: 'internal error' }, { closeCode: 1011 }).code, 'LIVE_SERVER_ERROR');
    assert.ok(!classifyLiveError({ message: 'failed with AQ.TEST_TOKEN_9876543210' }).message.includes('AQ.TEST_TOKEN_9876543210'));
  });

  it('computes bounded exponential backoff delays and distinguishes retryable vs fatal error codes', () => {
    const d1 = computeReconnectDelayMs(1, { jitterMs: 0 });
    const d2 = computeReconnectDelayMs(2, { jitterMs: 0 });
    const d3 = computeReconnectDelayMs(3, { jitterMs: 0 });
    const d10 = computeReconnectDelayMs(10, { jitterMs: 0 });
    assert.equal(d1, 1000);
    assert.equal(d2, 2000);
    assert.equal(d3, 4000);
    assert.equal(d10, 12000);

    assert.equal(isNonRetryableLiveCode('LIVE_AUTH_FAILED'), true);
    assert.equal(isNonRetryableLiveCode('LIVE_QUOTA_EXCEEDED'), true);
    assert.equal(isNonRetryableLiveCode('LIVE_MODEL_UNAVAILABLE'), true);
    assert.equal(isNonRetryableLiveCode('LIVE_KEY_MISSING'), true);
    assert.equal(isNonRetryableLiveCode('LIVE_SESSION_EXPIRED'), false);
    assert.equal(isNonRetryableLiveCode('LIVE_CONNECTION_ERROR'), false);
    assert.equal(isNonRetryableLiveCode('FIREBASE_AUTH_EXPIRED'), false);

    assert.equal(mapLiveErrorCodeToState('LIVE_SESSION_EXPIRED'), 'session_expired');
    assert.equal(mapLiveErrorCodeToState('LIVE_AUTH_FAILED'), 'auth_failed');
    assert.equal(mapLiveErrorCodeToState('LIVE_QUOTA_EXCEEDED'), 'quota_exceeded');
    assert.equal(mapLiveErrorCodeToState('LIVE_CONNECTION_ERROR'), 'connection_lost');
    assert.equal(mapLiveErrorCodeToState('UNKNOWN_CODE'), 'error');
  });
});
