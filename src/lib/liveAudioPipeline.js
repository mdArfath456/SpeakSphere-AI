/**
 * Pure, unit-testable audio utilities and real-time browser PCM streaming pipeline
 * for Google Gemini Live API (16 kHz PCM16 input, 24 kHz PCM16 gapless output).
 */

export const LIVE_INPUT_SAMPLE_RATE = 16000;
export const LIVE_OUTPUT_SAMPLE_RATE = 24000;

/**
 * Downsamples or resamples a mono Float32Array from inputRate to outputRate using linear interpolation.
 */
export function resampleFloat32(samples, inputRate, outputRate = LIVE_INPUT_SAMPLE_RATE) {
  if (!(samples instanceof Float32Array) || samples.length === 0) {
    return new Float32Array(0);
  }
  if (!Number.isFinite(inputRate) || inputRate <= 0 || inputRate === outputRate) {
    return samples;
  }
  const ratio = inputRate / outputRate;
  const targetLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(targetLength);

  for (let i = 0; i < targetLength; i += 1) {
    const srcIdx = i * ratio;
    const low = Math.floor(srcIdx);
    const high = Math.min(samples.length - 1, low + 1);
    const weight = srcIdx - low;
    result[i] = samples[low] * (1 - weight) + samples[high] * weight;
  }
  return result;
}

/**
 * Converts Float32 audio samples (-1..1) into signed 16-bit PCM little-endian Int16Array.
 */
export function float32ToInt16Pcm(float32Samples) {
  const out = new Int16Array(float32Samples.length);
  for (let i = 0; i < float32Samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, float32Samples[i]));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

/**
 * Converts signed 16-bit little-endian PCM bytes into normalized Float32Array (-1..1).
 */
export function int16PcmBytesToFloat32(bytes) {
  const safeBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const sampleCount = Math.floor(safeBytes.length / 2);
  const view = new DataView(safeBytes.buffer, safeBytes.byteOffset, sampleCount * 2);
  const out = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    out[i] = view.getInt16(i * 2, true) / 32768;
  }
  return out;
}

/**
 * Computes normalized RMS audio level (0..1) suitable for waveforms and voice activity detection.
 */
export function computeRmsLevel(float32Samples) {
  if (!float32Samples || float32Samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < float32Samples.length; i += 1) {
    const s = float32Samples[i];
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / float32Samples.length);
  return Math.max(0, Math.min(1, rms * 3.2));
}

/**
 * Simple energy-based voice activity detection helper used alongside Gemini server-side VAD
 * for responsive visual feedback.
 */
export function detectVoiceActivity(rmsLevel, threshold = 0.08) {
  return Number(rmsLevel) >= threshold;
}

/**
 * Encodes an ArrayBuffer or Uint8Array to base64 without stack overflow on large buffers.
 */
export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    const slice = arr.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/**
 * Decodes a base64 string into a Uint8Array.
 */
export function base64ToBytes(base64) {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Maps browser microphone / WebSocket errors to clear, actionable messages for learners.
 */
export function mapLiveErrorMessage(err) {
  const name = err?.name || '';
  const raw = String(err?.message || '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'Microphone permission was denied. Please allow microphone access in your browser settings and try again.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'No microphone was detected. Please connect a microphone or headset and try again.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Your microphone is currently in use by another app. Close it and click Start Conversation again.';
  }
  if (name === 'SecurityError' || raw.toLowerCase().includes('secure context')) {
    return 'Live microphone access requires HTTPS or localhost.';
  }
  return raw || 'Could not start live voice audio. Please check your microphone and network connection.';
}

const NON_RETRYABLE_LIVE_CODES = new Set([
  'LIVE_AUTH_FAILED',
  'LIVE_QUOTA_EXCEEDED',
  'LIVE_MODEL_UNAVAILABLE',
  'LIVE_INVALID_CONFIG',
  'LIVE_KEY_MISSING',
  'LIVE_RATE_LIMITED',
  'AUTH_REQUIRED',
  'AUTH_TIMEOUT',
]);

/**
 * Returns true when a Gemini Live error code must NOT trigger automatic reconnect retries
 * (e.g. rejected API keys, exhausted quotas, or unsupported models).
 */
export function isNonRetryableLiveCode(code) {
  return NON_RETRYABLE_LIVE_CODES.has(String(code || '').trim());
}

/**
 * Computes exponential backoff delay (ms) with bounded jitter for recoverable disconnects.
 */
export function computeReconnectDelayMs(attempt = 1, { baseMs = 1000, maxMs = 12000, jitterMs = 350, randomFn = Math.random } = {}) {
  const safeAttempt = Math.max(1, Math.min(8, Math.floor(Number(attempt) || 1)));
  const exp = Math.min(maxMs, baseMs * (2 ** (safeAttempt - 1)));
  const jitter = Math.max(0, Math.round(jitterMs * Math.max(0, Math.min(1, Number(randomFn()) || 0))));
  return exp + jitter;
}

/**
 * Maps a backend Live Voice error code into a clear UI status state.
 */
export function mapLiveErrorCodeToState(code) {
  const clean = String(code || '').trim();
  if (clean === 'LIVE_AUTH_FAILED' || clean === 'AUTH_REQUIRED' || clean === 'AUTH_TIMEOUT' || clean === 'FIREBASE_AUTH_EXPIRED') {
    return 'auth_failed';
  }
  if (clean === 'LIVE_QUOTA_EXCEEDED' || clean === 'LIVE_RATE_LIMITED') {
    return 'quota_exceeded';
  }
  if (clean === 'LIVE_SESSION_EXPIRED' || clean === 'LIVE_IDLE_TIMEOUT') {
    return 'session_expired';
  }
  if (clean === 'LIVE_DISCONNECTED' || clean === 'LIVE_CONNECTION_ERROR' || clean === 'LIVE_TIMEOUT' || clean === 'LIVE_SERVER_ERROR') {
    return 'connection_lost';
  }
  return 'error';
}

/**
 * Creates a continuous low-latency microphone capture pipeline that streams 16 kHz PCM16 base64 chunks.
 * Uses AudioWorklet when available, falling back cleanly to ScriptProcessorNode only on older browsers.
 */
export async function createLiveMicStream({ onPcmChunk, onLevel }) {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    const err = new Error('Your browser does not support continuous microphone streaming.');
    err.name = 'NotSupportedError';
    throw err;
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    stream.getTracks().forEach((track) => {
      try { track.stop(); } catch { /* ignore */ }
    });
    const err = new Error('Web Audio API is not supported in this browser.');
    err.name = 'NotSupportedError';
    throw err;
  }

  // Always use the device's native sample rate to avoid NotSupportedError or silent capture
  // on Firefox, Safari, and Bluetooth headsets; resampleFloat32 converts cleanly to 16 kHz PCM.
  const audioCtx = new AudioCtx();
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume().catch(() => {});
  }

  const source = audioCtx.createMediaStreamSource(stream);
  const silentSink = audioCtx.createGain();
  silentSink.gain.value = 0;
  silentSink.connect(audioCtx.destination);

  let node = null;
  let muted = false;
  let stopped = false;

  const handleSamples = (float32Samples) => {
    if (stopped || !float32Samples || float32Samples.length === 0) return;
    const resampled = resampleFloat32(float32Samples, audioCtx.sampleRate, LIVE_INPUT_SAMPLE_RATE);
    const level = muted ? 0 : computeRmsLevel(resampled);
    onLevel?.(level);
    if (muted) return;
    const pcm16 = float32ToInt16Pcm(resampled);
    const b64 = bytesToBase64(new Uint8Array(pcm16.buffer));
    onPcmChunk?.(b64, level);
  };

  if (audioCtx.audioWorklet) {
    try {
      await audioCtx.audioWorklet.addModule('/pcm-capture-processor.js');
      const workletNode = new AudioWorkletNode(audioCtx, 'pcm-capture-processor');
      workletNode.port.onmessage = (event) => {
        if (event.data instanceof Float32Array) {
          handleSamples(event.data);
        }
      };
      workletNode.onprocessorerror = () => {
        // Ignore transient worklet frame errors without tearing down the call
      };
      source.connect(workletNode);
      workletNode.connect(silentSink);
      node = workletNode;
    } catch {
      // Fallback below if worklet cannot load (e.g. strict CSP or older browser)
    }
  }

  if (!node) {
    const scriptNode = audioCtx.createScriptProcessor(2048, 1, 1);
    scriptNode.onaudioprocess = (event) => {
      handleSamples(event.inputBuffer.getChannelData(0));
    };
    source.connect(scriptNode);
    scriptNode.connect(silentSink);
    node = scriptNode;
  }

  return {
    setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      if (muted) onLevel?.(0);
    },
    isMuted() {
      return muted;
    },
    stop() {
      if (stopped) return;
      stopped = true;
      try { node?.disconnect(); } catch { /* ignore */ }
      try { source?.disconnect(); } catch { /* ignore */ }
      try { silentSink?.disconnect(); } catch { /* ignore */ }
      stream.getTracks().forEach((track) => {
        try { track.stop(); } catch { /* ignore */ }
      });
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
      onLevel?.(0);
    },
  };
}

/**
 * Creates a gapless 24 kHz PCM16 playback queue with instant barge-in interruption
 * and real AnalyserNode waveform levels.
 */
export function createLiveAudioPlayer({ onLevel, onPlayingChange } = {}) {
  let audioCtx = null;
  let gainNode = null;
  let analyser = null;
  let rafId = null;
  let nextStartTime = 0;
  let volume = 0.9;
  let muted = false;
  let activeSources = new Set();
  let playing = false;

  function ensureContext() {
    if (!audioCtx || audioCtx.state === 'closed') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      // Native AudioContext rate avoids NotSupportedError across browsers;
      // ctx.createBuffer(1, len, 24000) resamples Gemini PCM output automatically with exact pitch.
      audioCtx = new AudioCtx();
      gainNode = audioCtx.createGain();
      gainNode.gain.value = muted ? 0 : volume;
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      gainNode.connect(analyser);
      analyser.connect(audioCtx.destination);
      nextStartTime = audioCtx.currentTime;
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function stopMeter() {
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    onLevel?.(0);
  }

  function startMeter() {
    if (rafId !== null || !analyser) return;
    const data = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (!playing || !analyser) {
        rafId = null;
        onLevel?.(0);
        return;
      }
      analyser.getByteTimeDomainData(data);
      let sumSq = 0;
      for (let i = 0; i < data.length; i += 1) {
        const norm = (data[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const level = Math.max(0, Math.min(1, Math.sqrt(sumSq / data.length) * 3.5));
      onLevel?.(level);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
  }

  function setPlayingState(next) {
    if (playing === next) return;
    playing = next;
    onPlayingChange?.(playing);
    if (playing) startMeter();
    else stopMeter();
  }

  return {
    unlock() {
      ensureContext();
    },
    enqueueBase64Pcm(base64Chunk) {
      if (!base64Chunk) return;
      const ctx = ensureContext();
      const bytes = base64ToBytes(base64Chunk);
      const float32 = int16PcmBytesToFloat32(bytes);
      if (float32.length === 0) return;

      const buffer = ctx.createBuffer(1, float32.length, LIVE_OUTPUT_SAMPLE_RATE);
      buffer.copyToChannel(float32, 0);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(gainNode);

      const now = ctx.currentTime;
      // Add minimal 40ms cushion when starting fresh to prevent clicks/underruns
      if (nextStartTime < now + 0.01) {
        nextStartTime = now + 0.04;
      }
      const startAt = nextStartTime;
      nextStartTime += buffer.duration;

      activeSources.add(source);
      setPlayingState(true);

      source.onended = () => {
        activeSources.delete(source);
        if (activeSources.size === 0) {
          setPlayingState(false);
        }
      };

      source.start(startAt);
    },
    interruptAndClear() {
      for (const src of activeSources) {
        try { src.onended = null; src.stop(); } catch { /* ignore */ }
      }
      activeSources.clear();
      if (audioCtx && audioCtx.state !== 'closed') {
        nextStartTime = audioCtx.currentTime;
      } else {
        nextStartTime = 0;
      }
      setPlayingState(false);
    },
    setVolume(nextVol) {
      volume = Math.max(0, Math.min(1, Number(nextVol) || 0));
      if (gainNode && audioCtx) {
        gainNode.gain.setTargetAtTime(muted ? 0 : volume, audioCtx.currentTime, 0.02);
      }
    },
    setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      if (gainNode && audioCtx) {
        gainNode.gain.setTargetAtTime(muted ? 0 : volume, audioCtx.currentTime, 0.02);
      }
    },
    isPlaying() {
      return playing;
    },
    destroy() {
      this.interruptAndClear();
      stopMeter();
      if (audioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
      audioCtx = null;
      gainNode = null;
      analyser = null;
    },
  };
}
