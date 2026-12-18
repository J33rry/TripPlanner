// The sound side of a voice chat: microphone in, Gemini's speech out.

const SPEECH_RATE = 24000;

function toBase64(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}

/** Little-endian 16-bit samples, as Gemini sends them, to floats. */
function toSamples(base64) {
  const binary = atob(base64);
  const view = new DataView(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) view.setUint8(i, binary.charCodeAt(i));
  return Float32Array.from({ length: binary.length >> 1 }, (_, i) => view.getInt16(i * 2, true) / 32768);
}

/** Starts the microphone; `onChunk(base64, level)` gets 50 ms at a time. Resolves to a function that stops it. */
export async function openMic(context, onChunk, workletUrl = "/voice/mic-worklet.js") {
  if (!navigator.mediaDevices?.getUserMedia || !context.audioWorklet) {
    throw new DOMException("This browser can’t record audio here.", "NotSupportedError");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const stopStream = () => stream.getTracks().forEach((track) => track.stop());
  try {
    await context.audioWorklet.addModule(workletUrl);
    const source = context.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(context, "roam-mic");
    node.port.onmessage = ({ data }) => onChunk(toBase64(data.samples), data.level);
    source.connect(node).connect(context.destination); // silent, but it keeps the worklet running
    return () => {
      node.port.onmessage = null;
      source.disconnect();
      node.disconnect();
      stopStream();
    };
  } catch (error) {
    stopStream();
    throw error;
  }
}

/** Plays speech chunks back to back; `onIdle()` runs when the last one finishes. */
export function createPlayer(context, onIdle) {
  const playing = new Set();
  let nextStart = 0;
  return {
    get active() {
      return playing.size > 0;
    },
    play(base64) {
      const samples = toSamples(base64);
      if (!samples.length) return;
      const buffer = context.createBuffer(1, samples.length, SPEECH_RATE);
      buffer.copyToChannel(samples, 0);
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(context.destination);
      source.onended = () => {
        if (playing.delete(source) && !playing.size) onIdle();
      };
      nextStart = Math.max(nextStart, context.currentTime + 0.03);
      source.start(nextStart);
      nextStart += buffer.duration;
      playing.add(source);
    },
    stop() {
      for (const source of playing) {
        source.onended = null;
        source.stop();
      }
      playing.clear();
      nextStart = 0;
    },
  };
}

/** Two soft rising notes: "go ahead, I'm listening". */
export function chime(context) {
  [660, 880].forEach((frequency, index) => {
    const at = context.currentTime + index * 0.09;
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.value = frequency;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.06, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    tone.connect(gain).connect(context.destination);
    tone.start(at);
    tone.stop(at + 0.18);
  });
}
