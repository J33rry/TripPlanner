// Listens for "Hey Roam" with Chrome's own speech recognition while the side
// panel is open.

// Speech recognisers don't know the name, so its sound-alikes count too.
const WAKE = /\b(?:hey|hay|hi|ok|okay)[\s,]+(?:roam|rome|rom|rohm|roem|rhom)\b/i;
const RESTART_MS = 400;
const RETRY_MS = 5000;

const recognizer = () => globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition || null;
export const wakeWordSupported = () => Boolean(recognizer());

/** Starts listening and returns a function that stops. `onBlocked()` runs if the microphone isn't allowed. */
export function listenForWake(onWake, onBlocked) {
  const Recognition = recognizer();
  let stopped = !Recognition;
  let active = null;
  let timer = null;

  const listen = () => {
    if (stopped) return;
    const recognition = new Recognition();
    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    let wait = RESTART_MS;
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (stopped || !WAKE.test(event.results[i][0].transcript)) continue;
        stopped = true;
        recognition.abort();
        onWake();
        return;
      }
    };
    recognition.onerror = ({ error }) => {
      if (error === "not-allowed" || error === "service-not-allowed") {
        stopped = true;
        onBlocked();
      } else if (error !== "no-speech") {
        wait = RETRY_MS;
      }
    };
    // Chrome stops listening by itself every so often; start again.
    recognition.onend = () => {
      if (!stopped) timer = setTimeout(listen, wait);
    };
    active = recognition;
    try {
      recognition.start();
    } catch {
      timer = setTimeout(listen, RETRY_MS);
    }
  };

  listen();
  return () => {
    stopped = true;
    clearTimeout(timer);
    active?.abort();
  };
}
