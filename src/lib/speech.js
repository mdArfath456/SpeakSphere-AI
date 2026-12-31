import { mapSpeechRecognitionError } from './audioUtils.js';

export function isSpeechSynthesisAvailable() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isSpeechRecognitionAvailable() {
  return typeof window !== 'undefined' && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function checkMicrophoneSupport() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { supported: false, reason: 'Voice recording is only available in a browser.' };
  }
  if (!window.isSecureContext) {
    return {
      supported: false,
      reason: 'Microphone recording requires HTTPS (or localhost). Please switch to HTTPS or use text input below.',
    };
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    return {
      supported: false,
      reason: 'This browser does not expose microphone recording (getUserMedia). Try Chrome, Edge, or Safari, or use text input.',
    };
  }
  if (typeof window.MediaRecorder === 'undefined') {
    return {
      supported: false,
      reason: 'This browser does not support MediaRecorder audio capture. Please update your browser or type your reply below.',
    };
  }
  return { supported: true, reason: '' };
}

export function listSpeechVoices() {
  if (!isSpeechSynthesisAvailable()) return [];
  try {
    return window.speechSynthesis.getVoices().filter((v) => v && v.name);
  } catch {
    return [];
  }
}

export function speakText(
  text,
  { rate = 0.96, volume = 1, lang = 'en-IN', voiceURI = '', onStart, onPause, onResume, onEnd, onError } = {}
) {
  if (!isSpeechSynthesisAvailable() || !text) return false;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = rate;
    utterance.volume = Math.max(0, Math.min(1, Number(volume)));

    if (voiceURI) {
      const matched = listSpeechVoices().find((v) => v.voiceURI === voiceURI);
      if (matched) {
        utterance.voice = matched;
        utterance.lang = matched.lang || lang;
      }
    } else {
      const voices = listSpeechVoices();
      const preferred =
        voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(lang.toLowerCase())) ||
        voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('en'));
      if (preferred) utterance.voice = preferred;
    }

    utterance.onstart = () => {
      if (typeof onStart === 'function') onStart();
    };
    utterance.onpause = () => {
      if (typeof onPause === 'function') onPause();
    };
    utterance.onresume = () => {
      if (typeof onResume === 'function') onResume();
    };
    utterance.onend = () => {
      if (typeof onEnd === 'function') onEnd();
    };
    utterance.onerror = (event) => {
      if (typeof onError === 'function') onError(event);
      if (typeof onEnd === 'function') onEnd();
    };
    window.speechSynthesis.speak(utterance);
    return true;
  } catch (err) {
    if (typeof onError === 'function') onError(err);
    return false;
  }
}

export function pauseSpeaking() {
  if (isSpeechSynthesisAvailable()) {
    try {
      window.speechSynthesis.pause();
    } catch {
      // Ignore unsupported pause
    }
  }
}

export function resumeSpeaking() {
  if (isSpeechSynthesisAvailable()) {
    try {
      window.speechSynthesis.resume();
    } catch {
      // Ignore unsupported resume
    }
  }
}

export function stopSpeaking() {
  if (isSpeechSynthesisAvailable()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore cancel race
    }
  }
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    if (!blob) {
      reject(new Error('No audio data available to convert.'));
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      if (!base64) {
        reject(new Error('Could not encode audio recording.'));
        return;
      }
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read recorded audio data.'));
    reader.readAsDataURL(blob);
  });
}

export function startSpeechRecognition({ lang = 'en-IN', onResult, onError, onEnd }) {
  if (typeof window !== 'undefined' && !window.isSecureContext) {
    if (typeof onError === 'function') {
      onError('Voice input requires HTTPS (or localhost). Please type your response below.');
    }
    return null;
  }

  const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
  if (!Recognition) {
    if (typeof onError === 'function') {
      onError('Browser speech recognition is not supported here. Try Live Voice Tutor (MediaRecorder + Gemini STT) or type your response below.');
    }
    return null;
  }

  try {
    const recognition = new Recognition();
    recognition.lang = lang;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (typeof onResult === 'function') onResult(transcript);
    };
    recognition.onerror = (event) => {
      if (typeof onError === 'function') {
        onError(mapSpeechRecognitionError(event?.error));
      }
    };
    recognition.onend = () => {
      if (typeof onEnd === 'function') onEnd();
    };
    recognition.start();
    return recognition;
  } catch (err) {
    if (typeof onError === 'function') {
      onError(err?.message || 'Microphone permission unavailable. Please use the text box instead.');
    }
    return null;
  }
}
