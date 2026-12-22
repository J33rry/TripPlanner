"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowIcon, CloseIcon, SparkleIcon } from "./icons";

const IDEAS = ["Historic places", "Nature and views", "Fun with kids"];

/** Ask Roam for places: by theme, somewhere else, or near one on the trip. */
export default function TripChat({ messages, sending, onSend, onUndo }) {
  const [text, setText] = useState("");
  const [open, setOpen] = useState(true);
  const logRef = useRef(null);
  const last = messages.at(-1)?.id;

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [last, sending, open]);

  const send = (message) => {
    if (!message.trim() || sending) return;
    setOpen(true);
    setText("");
    onSend(message);
  };

  return (
    <section className="trip-chat" aria-label="Ask Roam">
      {messages.length > 0 && open && (
        <div className="chat-log-wrap">
          <button type="button" className="icon-button chat-hide" onClick={() => setOpen(false)} aria-label="Hide the chat"><CloseIcon /></button>
          <ul ref={logRef} className="chat-log" role="log" aria-live="polite">
            {messages.map((message) => (
              <li key={message.id} className={`from-${message.from} ${message.failed ? "is-error" : ""}`}>
                <span className="sr-only">{message.from === "user" ? "You: " : "Roam: "}</span>
                {message.text}
                {message.undo && <button type="button" className="chat-undo" onClick={() => onUndo(message)}>Undo</button>}
              </li>
            ))}
            {sending && <li className="from-roam is-typing"><span className="sr-only">Roam is looking…</span><i /><i /><i /></li>}
          </ul>
        </div>
      )}
      {messages.length > 0 && !open && <button type="button" className="chat-show" onClick={() => setOpen(true)}>Show the chat</button>}
      {messages.length === 0 && (
        <div className="chat-ideas">
          {IDEAS.map((idea) => <button key={idea} type="button" className="ghost-pill" onClick={() => send(idea)}>{idea}</button>)}
        </div>
      )}
      <form onSubmit={(event) => { event.preventDefault(); send(text); }}>
        <SparkleIcon />
        <input value={text} onChange={(event) => setText(event.target.value)} maxLength={400} placeholder="Ask for places, or another city" aria-label="Ask Roam for places" autoComplete="off" />
        <button type="submit" className="chat-send" disabled={sending || !text.trim()} aria-label="Send"><ArrowIcon /></button>
      </form>
    </section>
  );
}
