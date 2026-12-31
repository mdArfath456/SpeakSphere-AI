/**
 * Adapter module delegating strictly to the isolated Voice Gemini Live service
 * (VOICE_GEMINI_API_KEY, VOICE_GEMINI_LIVE_MODEL, VOICE_GEMINI_TIMEOUT_MS).
 * Never reads LSRW_GEMINI_API_KEY.
 */
export {
  DEFAULT_VOICE_LIVE_MODEL as DEFAULT_GEMINI_LIVE_MODEL,
  ALLOWED_LIVE_VOICES,
  ALLOWED_LIVE_LANGUAGES,
  getVoiceGeminiConfig as getGeminiLiveConfig,
  getVoiceGeminiClient as getLiveGeminiClient,
  sanitizeLiveVoice,
  sanitizeLiveLanguage,
  buildLiveTutorSystemInstruction,
  classifyVoiceLiveError as classifyLiveError,
  connectVoiceLiveSession as connectGeminiLiveSession,
  saveVoiceResumeState,
  getVoiceResumeState,
  clearVoiceResumeState,
  getVoiceMetrics,
  resetVoiceCaches,
} from '../services/voiceGeminiService.js';
