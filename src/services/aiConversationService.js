import { callAiEndpoint } from '../lib/apiClient.js';
import { blobToBase64 } from '../lib/speech.js';
import { validateAudioPayload } from '../lib/audioUtils.js';

/**
 * Shared avatar/voice session states for real-time AI voice conversations and avatars.
 */
export const CONVERSATION_STATES = {
  IDLE: 'idle',
  LISTENING: 'listening',
  THINKING: 'thinking',
  SPEAKING: 'speaking',
  PAUSED: 'paused',
};

export const GEMINI_TTS_VOICES = [
  { id: 'Kore', label: 'Kore (Warm Tutor)' },
  { id: 'Zephyr', label: 'Zephyr (Bright & Clear)' },
  { id: 'Puck', label: 'Puck (Friendly Energetic)' },
  { id: 'Charon', label: 'Charon (Calm Deep)' },
  { id: 'Fenrir', label: 'Fenrir (Confident Steady)' },
];

export function sendTutorMessage(payload) {
  return callAiEndpoint('/api/ai/tutor', payload);
}

export function sendVoiceConversationTurn(payload) {
  return callAiEndpoint('/api/ai/voice-turn', payload);
}

export function synthesizeTutorSpeech({ text, voice = 'Kore', language = 'English', style }) {
  return callAiEndpoint('/api/ai/tts', { text, voice, language, style });
}

export async function transcribeAudioBlob({ blob, mimeType, durationMs = null, language = 'English' }) {
  const validation = validateAudioPayload({
    size: blob?.size || 0,
    mimeType: mimeType || blob?.type || '',
    durationMs,
  });
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const audioBase64 = await blobToBase64(blob);
  return callAiEndpoint('/api/ai/transcribe', {
    audioBase64,
    mimeType: validation.mimeType,
    language,
  });
}

export function sendSimulatorTurn(payload) {
  return callAiEndpoint('/api/ai/simulator', payload);
}

export function evaluateSimulatorSession(payload) {
  return callAiEndpoint('/api/ai/simulator-eval', payload);
}

export function sendDebateTurn(payload) {
  return callAiEndpoint('/api/ai/debate', payload);
}

export function sendStoryWorldTurn(payload) {
  return callAiEndpoint('/api/ai/storyworld', payload);
}

/**
 * Prepares a normalized turn descriptor ready for voice & AI avatar playback pipelines.
 */
export function createVoiceAvatarTurn({ speaker = 'ai', text = '', emotion = 'encouraging', state = CONVERSATION_STATES.SPEAKING }) {
  return {
    speaker,
    text: String(text || '').trim(),
    emotion,
    state,
    timestamp: new Date().toISOString(),
  };
}
