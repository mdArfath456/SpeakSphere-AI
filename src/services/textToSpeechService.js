import {
  isSpeechSynthesisAvailable,
  listSpeechVoices,
  pauseSpeaking,
  resumeSpeaking,
  speakText,
  stopSpeaking,
} from '../lib/speech.js';
import { synthesizeTutorSpeech } from './aiConversationService.js';

const SPEED_PRESETS = {
  slow: 0.82,
  normal: 0.96,
  fast: 1.12,
};

const ttsBlobCache = new Map();

function base64ToAudioBlob(base64, mimeType = 'audio/wav') {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

/**
 * Legacy helper kept for existing pages.
 */
export function speakWithAvatarCallbacks(
  text,
  { speed = 'normal', lang = 'en-IN', onStart, onEnd, onStateChange } = {}
) {
  if (!isSpeechSynthesisAvailable() || !text) {
    if (typeof onStateChange === 'function') onStateChange('idle');
    return false;
  }

  const rate = typeof speed === 'number' ? speed : SPEED_PRESETS[speed] || SPEED_PRESETS.normal;
  if (typeof onStart === 'function') onStart();
  if (typeof onStateChange === 'function') onStateChange('speaking');

  return speakText(text, {
    rate,
    lang,
    onEnd: () => {
      if (typeof onStateChange === 'function') onStateChange('idle');
      if (typeof onEnd === 'function') onEnd();
    },
  });
}

export function stopSpeechPlayback(onStateChange) {
  stopSpeaking();
  if (typeof onStateChange === 'function') onStateChange('idle');
}

/**
 * Phase 2 Voice Player controller:
 * Uses Gemini 3.8 Flash Lite TTS (/api/ai/tts) as primary natural voice,
 * plays real WAV audio through HTMLAudioElement synced tightly to avatar speaking state,
 * and gracefully falls back to browser Web Speech synthesis when needed.
 */
export function createVoicePlayer({ onStateChange, onEngineChange, onError } = {}) {
  let audioEl = null;
  let currentObjectUrl = null;
  let lastText = '';
  let lastOptions = {};
  let activeEngine = 'none';
  let currentVolume = 0.9;
  let isMuted = false;
  let playToken = 0;

  function setState(state) {
    if (typeof onStateChange === 'function') onStateChange(state);
  }

  function setEngine(engine) {
    activeEngine = engine;
    if (typeof onEngineChange === 'function') onEngineChange(engine);
  }

  function releaseAudioUrl() {
    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }
  }

  function stopInternal() {
    playToken += 1;
    if (audioEl) {
      try {
        audioEl.pause();
        audioEl.currentTime = 0;
        audioEl.onplay = null;
        audioEl.onpause = null;
        audioEl.onended = null;
        audioEl.onerror = null;
      } catch {
        // Ignore stop race
      }
      audioEl = null;
    }
    releaseAudioUrl();
    stopSpeaking();
    setState('idle');
  }

  function playWithBrowserTts(text, { rate = 0.96, lang = 'en-IN', browserVoiceURI = '' } = {}, token) {
    if (token !== playToken) return false;
    if (!isSpeechSynthesisAvailable()) {
      setEngine('none');
      setState('idle');
      if (typeof onError === 'function') {
        onError('Text-to-speech is not available in this browser.');
      }
      return false;
    }

    setEngine('browser-tts');
    const started = speakText(text, {
      rate,
      volume: isMuted ? 0 : currentVolume,
      lang,
      voiceURI: browserVoiceURI,
      onStart: () => {
        if (token === playToken) setState('speaking');
      },
      onPause: () => {
        if (token === playToken) setState('paused');
      },
      onResume: () => {
        if (token === playToken) setState('speaking');
      },
      onEnd: () => {
        if (token === playToken) setState('idle');
      },
      onError: () => {
        if (token === playToken) setState('idle');
      },
    });
    if (!started) {
      setState('idle');
    }
    return started;
  }

  return {
    async play(text, options = {}) {
      const clean = String(text || '').trim();
      if (!clean) return false;

      stopInternal();
      const token = playToken;
      lastText = clean;
      lastOptions = { ...options };

      const {
        mode = 'gemini',
        geminiVoice = 'Kore',
        browserVoiceURI = '',
        lang = 'en-IN',
        rate = 0.96,
      } = options;

      if (isMuted) {
        setState('idle');
        return false;
      }

      if (mode === 'browser' && browserVoiceURI) {
        return playWithBrowserTts(clean, { rate, lang, browserVoiceURI }, token);
      }

      if (mode === 'gemini') {
        setState('loading');
        try {
          const cacheKey = `${geminiVoice}:${clean.slice(0, 600)}`;
          let blob = ttsBlobCache.get(cacheKey) || null;
          if (!blob) {
            const result = await synthesizeTutorSpeech({
              text: clean,
              voice: geminiVoice,
              language: lang,
            });
            if (token !== playToken) return false;
            if (result?.audioBase64) {
              blob = base64ToAudioBlob(result.audioBase64, result.mimeType || 'audio/wav');
              ttsBlobCache.set(cacheKey, blob);
              if (ttsBlobCache.size > 20) {
                const oldest = ttsBlobCache.keys().next().value;
                if (oldest) ttsBlobCache.delete(oldest);
              }
            }
          }
          if (token !== playToken) return false;

          if (blob) {
            const url = URL.createObjectURL(blob);
            currentObjectUrl = url;
            const player = new Audio(url);
            player.volume = isMuted ? 0 : currentVolume;
            player.muted = isMuted;
            player.playbackRate = Math.max(0.65, Math.min(1.5, Number(rate) || 1));
            audioEl = player;

            player.onplay = () => {
              if (token === playToken) {
                setEngine('gemini-tts');
                setState('speaking');
              }
            };
            player.onpause = () => {
              if (token === playToken && !player.ended) {
                setState('paused');
              }
            };
            player.onended = () => {
              if (token === playToken) {
                releaseAudioUrl();
                audioEl = null;
                setState('idle');
              }
            };
            player.onerror = () => {
              if (token === playToken) {
                releaseAudioUrl();
                audioEl = null;
                playWithBrowserTts(clean, { rate, lang, browserVoiceURI }, token);
              }
            };

            try {
              await player.play();
              return true;
            } catch (playErr) {
              if (playErr?.name === 'NotAllowedError') {
                setEngine('gemini-tts');
                setState('paused');
                if (typeof onError === 'function') {
                  onError('Browser autoplay paused audio. Tap Play or Replay to hear audio.');
                }
                return false;
              }
              return playWithBrowserTts(clean, { rate, lang, browserVoiceURI }, token);
            }
          }
        } catch (err) {
          if (token !== playToken) return false;
          if (typeof onError === 'function') {
            onError(`Using browser voice fallback (${err?.message || 'server TTS unavailable'}).`);
          }
        }
      }

      return playWithBrowserTts(clean, { rate, lang, browserVoiceURI }, token);
    },
    pause() {
      if (audioEl && !audioEl.paused) {
        audioEl.pause();
        setState('paused');
        return true;
      }
      if (activeEngine === 'browser-tts') {
        pauseSpeaking();
        setState('paused');
        return true;
      }
      return false;
    },
    resume() {
      if (audioEl && audioEl.paused) {
        audioEl.play().then(() => setState('speaking')).catch(() => setState('paused'));
        return true;
      }
      if (activeEngine === 'browser-tts') {
        resumeSpeaking();
        setState('speaking');
        return true;
      }
      return false;
    },
    replay() {
      if (!lastText) return false;
      if (audioEl) {
        audioEl.currentTime = 0;
        audioEl.play().then(() => setState('speaking')).catch(() => {
          this.play(lastText, lastOptions);
        });
        return true;
      }
      return this.play(lastText, lastOptions);
    },
    stop() {
      stopInternal();
    },
    setVolume(vol) {
      const clamped = Math.max(0, Math.min(1, Number(vol)));
      currentVolume = clamped;
      if (audioEl) {
        audioEl.volume = isMuted ? 0 : clamped;
      }
    },
    setMuted(muted) {
      isMuted = Boolean(muted);
      if (audioEl) {
        audioEl.muted = isMuted;
        audioEl.volume = isMuted ? 0 : currentVolume;
      }
      if (isMuted && activeEngine === 'browser-tts') {
        stopSpeaking();
        setState('idle');
      }
    },
    getVoices: listSpeechVoices,
    destroy() {
      stopInternal();
    },
  };
}

export { isSpeechSynthesisAvailable, listSpeechVoices, SPEED_PRESETS };
