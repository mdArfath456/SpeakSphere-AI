import {
  checkMicrophoneSupport,
  isSpeechRecognitionAvailable,
  startSpeechRecognition,
} from '../lib/speech.js';
import {
  mapMediaError,
  normalizeAudioMimeType,
  pickBestRecorderMimeType,
  validateAudioPayload,
} from '../lib/audioUtils.js';

/**
 * Legacy browser Web Speech recognizer (kept for existing pages with improved diagnostics).
 */
export function createSpeechRecognizer() {
  let activeInstance = null;

  return {
    isSupported() {
      return isSpeechRecognitionAvailable();
    },
    start({ lang = 'en-IN', onResult, onError, onEnd } = {}) {
      this.stop();
      activeInstance = startSpeechRecognition({
        lang,
        onResult,
        onError,
        onEnd: () => {
          activeInstance = null;
          if (typeof onEnd === 'function') onEnd();
        },
      });
      return Boolean(activeInstance);
    },
    stop() {
      if (activeInstance && typeof activeInstance.stop === 'function') {
        try {
          activeInstance.stop();
        } catch {
          // Ignore stop race if already closed
        }
      }
      activeInstance = null;
    },
  };
}

/**
 * Safely queries current microphone permission state when supported by the browser.
 */
export async function getMicrophonePermissionState() {
  if (typeof navigator === 'undefined' || !navigator.permissions || typeof navigator.permissions.query !== 'function') {
    return 'unknown';
  }
  try {
    const status = await navigator.permissions.query({ name: 'microphone' });
    return status?.state || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Real MediaRecorder + getUserMedia audio recorder with MIME detection,
 * live audio-level metering for avatar animation, Blob creation, and strict cleanup.
 */
export function createAudioRecorder() {
  let mediaStream = null;
  let mediaRecorder = null;
  let chunks = [];
  let startedAt = 0;
  let activeMimeType = '';
  let audioCtx = null;
  let analyser = null;
  let rafId = null;
  let cancelled = false;

  function cleanupAudioGraph() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (audioCtx) {
      try {
        audioCtx.close().catch(() => {});
      } catch {
        // Ignore close race
      }
      audioCtx = null;
      analyser = null;
    }
    if (mediaStream) {
      mediaStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      mediaStream = null;
    }
  }

  function startLevelMeter(stream, onLevel) {
    if (typeof onLevel !== 'function') return;
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    try {
      audioCtx = new AudioContextClass();
      const source = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.72;
      source.connect(analyser);

      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        if (!analyser) return;
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          sum += data[i];
        }
        const avg = sum / Math.max(1, data.length);
        // Normalize 0..1 with slight lift for natural speech levels
        const normalized = Math.min(1, Math.max(0, avg / 95));
        onLevel(normalized);
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    } catch {
      // Non-fatal: recording still works even if AudioContext metering is blocked
    }
  }

  return {
    checkSupport: checkMicrophoneSupport,
    isRecording() {
      return Boolean(mediaRecorder && mediaRecorder.state === 'recording');
    },
    async start({ onLevel, onComplete, onError, maxDurationMs = 60_000 } = {}) {
      const support = checkMicrophoneSupport();
      if (!support.supported) {
        if (typeof onError === 'function') {
          onError({ code: 'unsupported', message: support.reason });
        }
        return false;
      }

      this.cancel();
      cancelled = false;
      chunks = [];

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch (err) {
        const mapped = mapMediaError(err, { isSecureContext: window.isSecureContext });
        if (typeof onError === 'function') onError(mapped);
        return false;
      }

      mediaStream = stream;
      const pickedMime = pickBestRecorderMimeType(
        typeof MediaRecorder.isTypeSupported === 'function'
          ? (type) => MediaRecorder.isTypeSupported(type)
          : null
      );

      let recorder;
      try {
        recorder = pickedMime ? new MediaRecorder(stream, { mimeType: pickedMime }) : new MediaRecorder(stream);
      } catch (err) {
        cleanupAudioGraph();
        const mapped = mapMediaError(err, { isSecureContext: window.isSecureContext });
        if (typeof onError === 'function') onError(mapped);
        return false;
      }

      mediaRecorder = recorder;
      activeMimeType = recorder.mimeType || pickedMime || 'audio/webm';
      startedAt = Date.now();

      const autoStopTimer = window.setTimeout(() => {
        if (mediaRecorder && mediaRecorder.state === 'recording') {
          try {
            mediaRecorder.stop();
          } catch {
            // Ignore auto-stop race
          }
        }
      }, maxDurationMs);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = (event) => {
        window.clearTimeout(autoStopTimer);
        cleanupAudioGraph();
        if (typeof onLevel === 'function') onLevel(0);
        const mapped = mapMediaError(event?.error || event, { isSecureContext: window.isSecureContext });
        if (typeof onError === 'function') onError(mapped);
      };

      recorder.onstop = () => {
        window.clearTimeout(autoStopTimer);
        const durationMs = Date.now() - startedAt;
        const mimeType = activeMimeType || recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: mimeType });
        chunks = [];
        mediaRecorder = null;
        cleanupAudioGraph();
        if (typeof onLevel === 'function') onLevel(0);

        if (cancelled) {
          return;
        }

        const validation = validateAudioPayload({ size: blob.size, mimeType, durationMs });
        if (!validation.ok) {
          if (typeof onError === 'function') {
            onError({ code: 'invalid-audio', message: validation.error });
          }
          return;
        }

        if (typeof onComplete === 'function') {
          onComplete({
            blob,
            mimeType: normalizeAudioMimeType(mimeType) || validation.mimeType,
            rawMimeType: mimeType,
            durationMs,
            sizeBytes: blob.size,
          });
        }
      };

      try {
        recorder.start(200);
        startLevelMeter(stream, onLevel);
        return true;
      } catch (err) {
        window.clearTimeout(autoStopTimer);
        cleanupAudioGraph();
        const mapped = mapMediaError(err, { isSecureContext: window.isSecureContext });
        if (typeof onError === 'function') onError(mapped);
        return false;
      }
    },
    stop() {
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        try {
          mediaRecorder.stop();
        } catch {
          cleanupAudioGraph();
        }
      } else {
        cleanupAudioGraph();
      }
    },
    cancel() {
      cancelled = true;
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        try {
          mediaRecorder.stop();
        } catch {
          // Ignore cancel error
        }
      }
      mediaRecorder = null;
      chunks = [];
      cleanupAudioGraph();
    },
  };
}

export { isSpeechRecognitionAvailable, checkMicrophoneSupport };
