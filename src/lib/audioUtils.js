export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/flac',
];

export const RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/wav',
];

export const MAX_AUDIO_BYTES = 7_500_000;
export const MIN_AUDIO_BYTES = 256;
export const MIN_RECORDING_MS = 350;

/**
 * Strips codec suffixes and maps common browser aliases to canonical audio MIME types.
 */
export function normalizeAudioMimeType(rawMime) {
  const base = String(rawMime || '')
    .toLowerCase()
    .split(';')[0]
    .trim();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/mp3' || base === 'audio/x-mp3') return 'audio/mpeg';
  if (base === 'audio/wave' || base === 'audio/x-wav') return 'audio/wav';
  if (base === 'audio/x-webm') return 'audio/webm';
  return base;
}

export function isSupportedAudioMimeType(rawMime) {
  const normalized = normalizeAudioMimeType(rawMime);
  return ALLOWED_AUDIO_MIME_TYPES.includes(normalized);
}

/**
 * Picks the best supported MIME type for MediaRecorder without throwing if unavailable.
 */
export function pickBestRecorderMimeType(isTypeSupportedFn) {
  if (typeof isTypeSupportedFn !== 'function') return '';
  for (const candidate of RECORDER_MIME_CANDIDATES) {
    try {
      if (isTypeSupportedFn(candidate)) {
        return candidate;
      }
    } catch {
      // Continue trying fallback candidates
    }
  }
  return '';
}

/**
 * Converts getUserMedia / MediaRecorder errors into honest, specific user guidance.
 */
export function mapMediaError(err, { isSecureContext = true } = {}) {
  if (!isSecureContext) {
    return {
      code: 'insecure-context',
      message: 'Microphone recording requires HTTPS (or localhost). Please open the app over HTTPS or use text input below.',
    };
  }
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      code: 'permission-denied',
      message: 'Microphone permission was denied. Allow microphone access in your browser address bar settings, then tap Record again — or switch to text input anytime.',
    };
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return {
      code: 'no-microphone',
      message: 'No microphone was detected on this device. Connect a headset or microphone, or switch to text input below.',
    };
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'device-busy',
      message: 'Your microphone is busy or blocked by another app (such as a video call). Close other apps using the mic and try again.',
    };
  }
  if (name === 'OverconstrainedError') {
    return {
      code: 'overconstrained',
      message: 'Your microphone could not match the requested audio settings. Please try again or use text input.',
    };
  }
  if (name === 'SecurityError') {
    return {
      code: 'security-error',
      message: 'Browser security rules blocked microphone access in this context (HTTPS or iframe permissions policy). You can use text input below.',
    };
  }
  if (name === 'NotSupportedError') {
    return {
      code: 'unsupported-format',
      message: 'This browser does not support recording audio in a compatible format. Try Chrome, Edge, or Safari, or type your reply below.',
    };
  }
  if (name === 'AbortError') {
    return {
      code: 'aborted',
      message: 'Microphone startup was interrupted. Please tap Record again.',
    };
  }
  return {
    code: 'unknown-mic-error',
    message: err?.message
      ? `Microphone error: ${err.message}. You can switch to text input anytime.`
      : 'Could not start microphone recording. Check browser mic permissions or switch to text input.',
  };
}

/**
 * Converts Web Speech API error codes into accurate diagnostic messages.
 */
export function mapSpeechRecognitionError(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission was denied for browser speech recognition. Allow mic access in browser settings or switch to Live Voice Tutor (Gemini STT) or text input.';
    case 'audio-capture':
      return 'No microphone was detected or audio capture failed. Check your mic connection and try again, or use text input.';
    case 'no-speech':
      return 'No speech was detected. Try speaking slightly louder and closer to the microphone.';
    case 'network':
      return 'Browser speech recognition could not reach its network service. Try again or use text input.';
    case 'language-not-supported':
      return 'This browser does not support speech recognition for the selected language. Switch to English or use text input.';
    case 'aborted':
      return 'Listening stopped before audio finished. Tap the microphone to try again.';
    default:
      return code
        ? `Speech recognition error (${code}). You can try again or switch to text input anytime.`
        : 'Speech recognition is unavailable right now. You can switch to text input anytime.';
  }
}

/**
 * Validates a recorded audio Blob metadata before sending to the server.
 */
export function validateAudioPayload({ size = 0, mimeType = '', durationMs = null } = {}) {
  if (durationMs !== null && durationMs < MIN_RECORDING_MS) {
    return {
      ok: false,
      error: 'Recording was too short. Hold the mic for at least a second and speak your sentence clearly.',
    };
  }
  if (!size || size < MIN_AUDIO_BYTES) {
    return {
      ok: false,
      error: 'The captured audio clip is empty. Check that your microphone is not muted and try again.',
    };
  }
  if (size > MAX_AUDIO_BYTES) {
    return {
      ok: false,
      error: 'Audio clip is too large (max ~7.5 MB). Please record a shorter reply under 60 seconds.',
    };
  }
  const normalized = normalizeAudioMimeType(mimeType);
  if (normalized && !ALLOWED_AUDIO_MIME_TYPES.includes(normalized)) {
    return {
      ok: false,
      error: `Recorded audio format (${normalized}) is not supported for transcription. Please use text input or another browser.`,
    };
  }
  return {
    ok: true,
    mimeType: normalized || 'audio/webm',
  };
}

export function formatConversationTimer(totalSeconds = 0) {
  const safe = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}
