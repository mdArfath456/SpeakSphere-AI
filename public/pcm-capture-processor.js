/**
 * Low-latency AudioWorkletProcessor that collects mono Float32 microphone samples
 * in ~100ms chunks on the dedicated audio rendering thread and forwards them to the main thread.
 */
class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._bufferSize = 1600; // ~100ms @ 16kHz (or ~33ms @ 48kHz) — low-latency streaming chunk
    this._buffer = new Float32Array(this._bufferSize);
    this._offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channelData = input[0];

    for (let i = 0; i < channelData.length; i += 1) {
      this._buffer[this._offset] = channelData[i];
      this._offset += 1;
      if (this._offset >= this._bufferSize) {
        this.port.postMessage(this._buffer.slice());
        this._offset = 0;
      }
    }
    return true;
  }
}

registerProcessor('pcm-capture-processor', PcmCaptureProcessor);
