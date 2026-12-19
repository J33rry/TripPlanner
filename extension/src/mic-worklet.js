// Turns microphone audio into what Gemini Live takes (16 kHz, 16-bit, mono),
// averaging down from whatever rate the device records at.
const TARGET_RATE = 16000;
const CHUNK_SAMPLES = 800; // 50 ms

class MicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / TARGET_RATE;
    this.phase = 0;
    this.sum = 0;
    this.summed = 0;
    this.energy = 0;
    this.filled = 0;
    this.chunk = new Int16Array(CHUNK_SAMPLES);
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.sum += sample;
      this.summed += 1;
      this.phase += 1;
      if (this.phase < this.step) continue;
      this.phase -= this.step;
      const value = Math.max(-1, Math.min(1, this.sum / this.summed));
      this.sum = 0;
      this.summed = 0;
      this.energy += value * value;
      this.chunk[this.filled++] = value * 32767;
      if (this.filled === CHUNK_SAMPLES) this.flush();
    }
    return true;
  }

  flush() {
    const level = Math.sqrt(this.energy / CHUNK_SAMPLES);
    this.port.postMessage({ samples: this.chunk.buffer, level }, [this.chunk.buffer]);
    this.chunk = new Int16Array(CHUNK_SAMPLES);
    this.filled = 0;
    this.energy = 0;
  }
}

registerProcessor("roam-mic", MicProcessor);
