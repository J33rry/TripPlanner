"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useWakeWord, wakeWordSupported } from "@/hooks/useWakeWord";
import { VoiceSession } from "@/lib/voice/session";
import { VOICE_TOOLS } from "@/lib/voice/tools";

const AGREED_KEY = "roam_voice_agreed";
const WAKE_KEY = "roam_voice_wake";
const CHANGE_EVENT = "roam-voice-setting";
const CLOSE_AFTER_MS = 8000;

const OFF = { status: "off", lines: [], mic: "starting" };

function readSetting(key) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
function writeSetting(key, on) {
  try {
    if (on) localStorage.setItem(key, "1");
    else localStorage.removeItem(key);
  } catch { }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}
function subscribe(onChange) {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}
const useSetting = (key) => useSyncExternalStore(subscribe, () => readSetting(key), () => false);

/**
 * The voice agent's panel and chat. `open()` starts listening, after a
 * one-time note about where speech is sent. `wake` is the "Hey Roam" setting:
 * off until someone turns it on.
 */
export function useVoiceAgent({ enabled, runTool, getContext, onEnded }) {
  const [panel, setPanel] = useState("closed"); // closed · intro · chat
  const [chat, setChat] = useState(OFF);
  const [error, setError] = useState(null);
  const [wakeBlocked, setWakeBlocked] = useState(false);
  const agreed = useSetting(AGREED_KEY);
  const wake = useSetting(WAKE_KEY);
  const canWake = useSyncExternalStore(subscribe, wakeWordSupported, () => false);
  const sessionRef = useRef(null);
  const closeTimer = useRef(null);
  const orbRef = useRef(null);

  const stop = useCallback(() => sessionRef.current?.end(), []);

  const start = useCallback(() => {
    clearTimeout(closeTimer.current);
    if (sessionRef.current) return;
    setPanel("chat");
    setError(null);
    const session = new VoiceSession({
      tools: VOICE_TOOLS,
      getContext,
      runTool,
      onChange: setChat,
      onLevel: (level) => orbRef.current?.style.setProperty("--level", level.toFixed(3)),
      onEnd: ({ error: reason }) => {
        sessionRef.current = null;
        setChat((current) => ({ ...current, status: "off" }));
        setError(reason);
        onEnded();
        // Left up briefly, so there's time to read the answer or undo.
        if (!reason) closeTimer.current = setTimeout(() => setPanel("closed"), CLOSE_AFTER_MS);
      },
    });
    sessionRef.current = session;
    setChat({ ...OFF, status: "connecting" });
    session.start();
  }, [getContext, runTool, onEnded]);

  const open = useCallback(() => {
    if (readSetting(AGREED_KEY)) start();
    else setPanel("intro");
  }, [start]);

  const agree = useCallback(() => {
    writeSetting(AGREED_KEY, true);
    start();
  }, [start]);

  const close = useCallback(() => {
    stop();
    clearTimeout(closeTimer.current);
    setPanel("closed");
  }, [stop]);

  useEffect(() => () => {
    sessionRef.current?.end();
    clearTimeout(closeTimer.current);
  }, []);

  const waiting = enabled && agreed && wake && chat.status === "off" && !wakeBlocked;
  useWakeWord(waiting, start, () => setWakeBlocked(true));

  return {
    enabled,
    panel,
    ...chat,
    error,
    active: chat.status !== "off",
    orbRef,
    open,
    agree,
    start,
    stop,
    close,
    say: useCallback((text) => sessionRef.current?.say(text), []),
    touch: useCallback(() => sessionRef.current?.touch(), []),
    wake: wake && !wakeBlocked,
    wakeBlocked,
    canWake,
    waiting: waiting && canWake,
    setWake: useCallback((on) => {
      setWakeBlocked(false);
      writeSetting(WAKE_KEY, on);
    }, []),
  };
}
