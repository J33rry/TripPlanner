"use client";

import { useState } from "react";
import { CloseIcon, MicIcon, SendIcon, UndoIcon } from "./icons";

const STATUS = {
  connecting: "Connecting…",
  listening: "Listening",
  slow: "Slow connection — still waiting for a reply…",
  working: "Working on it…",
  speaking: "Roam is talking",
  off: "Tap the mic to talk",
};
const EXAMPLES = ["Plan 4 relaxed days in Lisbon", "Move lunch to the end of day 2", "What’s on tomorrow?"];

/** The mic button: starts a voice chat, or stops the one that's on. */
export function VoiceButton({ voice, className = "icon-button" }) {
  if (!voice.enabled) return null;
  const label = voice.active ? "Stop talking to Roam" : "Talk to Roam";
  return (
    <button
      type="button"
      className={`${className} voice-button ${voice.active ? "is-active" : ""} ${voice.waiting ? "is-waiting" : ""}`}
      onClick={voice.active ? voice.stop : voice.open}
      aria-label={label}
      aria-pressed={voice.active}
      title={voice.waiting ? `${label} — listening for “Hey Roam”` : label}
    >
      <MicIcon />
    </button>
  );
}

function ConfirmCard({ confirm, onAnswer }) {
  return (
    <div className="voice-confirm" role="alertdialog" aria-label={confirm.title}>
      <strong>{confirm.title}</strong>
      <p>{confirm.detail}</p>
      <div>
        <button type="button" className="ghost-pill" onClick={() => onAnswer(false)}>Cancel</button>
        <button type="button" className="dark-pill small voice-danger" onClick={() => onAnswer(true)}>{confirm.action}</button>
      </div>
    </div>
  );
}

/**
 * The voice agent's card: what it's doing, the last thing each side said, and
 * anything that needs a tap (confirming, undoing). Typing works here as well.
 */
export default function VoicePanel({ voice, confirm, onAnswer, undoNote, onUndo }) {
  const [text, setText] = useState("");
  if (voice.panel === "closed") return null;

  const header = (title) => (
    <header className="voice-head">
      <h2>{title}</h2>
      <button type="button" className="icon-button" onClick={voice.close} aria-label="Close voice chat"><CloseIcon /></button>
    </header>
  );

  if (voice.panel === "intro") {
    return (
      <section className="voice-panel" aria-label="Talk to Roam">
        {header("Talk to Roam")}
        <p className="voice-note">Ask for a trip, change your plan, or find your way around, just by speaking.</p>
        <ul className="voice-examples">{EXAMPLES.map((example) => <li key={example}>“{example}”</li>)}</ul>
        <p className="voice-note is-small">
          While a chat is on, your voice, the open trip and your list of trips are sent to Google Gemini, and Google may use them to improve its products.
          Nothing is recorded by Roam.
        </p>
        <button type="button" className="dark-pill" onClick={voice.agree}><MicIcon /> Start talking</button>
      </section>
    );
  }

  const you = voice.lines.findLast((line) => line.who === "you");
  const roam = voice.lines.findLast((line) => line.who === "roam" && (!you || line.id > you.id));
  const status = voice.mic === "blocked" && voice.status === "listening" ? "Ready — type below" : STATUS[voice.status];

  const send = (event) => {
    event.preventDefault();
    const message = text.trim();
    if (!message) return;
    voice.say(message);
    setText("");
  };

  return (
    <section className="voice-panel" aria-label="Voice chat with Roam">
      {header("Roam")}
      <div className="voice-status">
        <button
          type="button"
          ref={voice.orbRef}
          className={`voice-orb is-${voice.status}`}
          onClick={voice.active ? voice.stop : voice.start}
          aria-label={voice.active ? "Stop talking" : "Talk again"}
        >
          <MicIcon />
        </button>
        <p role="status">{status}</p>
      </div>

      {voice.error && <p className="voice-error" role="alert">{voice.error}</p>}
      {voice.mic === "blocked" && (
        <p className="voice-note is-small">Roam can’t use your microphone. Allow it in your browser’s site settings, or type instead.</p>
      )}
      {you && <p className="voice-line is-you">{you.text}</p>}
      {roam && <p className="voice-line">{roam.text}</p>}
      {!you && !roam && voice.status === "listening" && <p className="voice-line is-hint">Try “{EXAMPLES[0]}”</p>}

      {confirm && <ConfirmCard confirm={confirm} onAnswer={onAnswer} />}
      {undoNote && !confirm && (
        <div className="voice-undo">
          <span>{undoNote}</span>
          <button type="button" className="ghost-pill" onClick={onUndo}><UndoIcon /> Undo</button>
        </div>
      )}

      {voice.active && (
        <form className="voice-type" onSubmit={send}>
          <label className="sr-only" htmlFor="voice-text">Type to Roam</label>
          <input
            id="voice-text"
            value={text}
            maxLength={500}
            onChange={(event) => { setText(event.target.value); voice.touch(); }}
            placeholder="Or type here"
            autoComplete="off"
          />
          <button type="submit" className="icon-button" disabled={!text.trim()} aria-label="Send"><SendIcon /></button>
        </form>
      )}

      {voice.canWake && (
        <label className="voice-wake">
          <input type="checkbox" checked={voice.wake} onChange={(event) => voice.setWake(event.target.checked)} />
          <span>
            Start when I say “Hey Roam”
            <small>
              {voice.wakeBlocked
                ? "Your browser blocked the microphone."
                : "Keeps the mic on while Roam is open. Your browser may send what it hears to its own speech service."}
            </small>
          </span>
        </label>
      )}
    </section>
  );
}
