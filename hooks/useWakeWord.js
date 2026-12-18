"use client";

import { useEffect, useRef } from "react";

// Speech recognisers don't know the name, so its sound-alikes count too.
const WAKE = /\b(?:hey|hay|hi|ok|okay)[\s,]+(?:roam|rome|rom|rohm|roem|rhom)\b/i;
const RESTART_MS = 400;
const RETRY_MS = 5000;

const recognizer = () => (typeof window === "undefined" ? null : window.SpeechRecognition || window.webkitSpeechRecognition || null);
export const wakeWordSupported = () => Boolean(recognizer());

/**
 * Listens for "Hey Roam" with the browser's own speech recognition while
 * `enabled`, in an open, visible tab. `onBlocked()` runs if the microphone
 * isn't allowed.
 */
export function useWakeWord(enabled, onWake, onBlocked) {
  const handlers = useRef({ onWake, onBlocked });
  useEffect(() => {
    handlers.current = { onWake, onBlocked };
  });

  useEffect(() => {
    const Recognition = recognizer();
    if (!enabled || !Recognition) return;
    let stopped = false;
    let active = null;
    let timer = null;

    const listen = () => {
      if (stopped || active || document.hidden) return;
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
          handlers.current.onWake();
          return;
        }
      };
      recognition.onerror = ({ error }) => {
        if (error === "not-allowed" || error === "service-not-allowed") {
          stopped = true;
          handlers.current.onBlocked();
        } else if (error !== "no-speech") {
          wait = RETRY_MS;
        }
      };
      // Browsers stop listening by themselves every so often; start again.
      recognition.onend = () => {
        active = null;
        if (!stopped) timer = setTimeout(listen, wait);
      };
      active = recognition;
      try {
        recognition.start();
      } catch {
        active = null;
        timer = setTimeout(listen, RETRY_MS);
      }
    };

    const onVisibility = () => {
      if (document.hidden) active?.abort();
      else listen();
    };
    document.addEventListener("visibilitychange", onVisibility);
    listen();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      active?.abort();
    };
  }, [enabled]);
}
