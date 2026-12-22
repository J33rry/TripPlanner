"use client";

import { useCallback, useRef, useState } from "react";
import { chatPlaces } from "@/lib/tripChat";
import { destinationsOf } from "@/lib/places";

const NONE = [];
const MAX_KEPT = 40;

/**
 * The chat beside the open trip. `send(text)` asks app/api/chat and hands the
 * answer to `onAnswer(answer)`, which changes the trip and may return `undo`.
 * It resolves to the answer, or `{ error }`. Messages are kept while the trip
 * is open; what was found stays on the trip.
 */
export function useTripChat({ tripRef, tripId, shownIds, getToken, onAnswer }) {
  const [state, setState] = useState({ tripId: null, messages: NONE, sending: false });
  const nextId = useRef(0);
  const busy = useRef(null); // the trip a message is being answered for
  const { messages, sending } = state.tripId === tripId ? state : { messages: NONE, sending: false };

  const add = useCallback((forTrip, message, more) => {
    const entry = { id: ++nextId.current, ...message };
    setState((current) => {
      const kept = current.tripId === forTrip ? current.messages : NONE;
      return { tripId: forTrip, sending: current.tripId === forTrip && current.sending, messages: [...kept, entry].slice(-MAX_KEPT), ...more };
    });
  }, []);

  const send = async (text) => {
    const message = text.trim();
    const trip = tripRef.current;
    if (!message || !trip || busy.current === trip.tripId) return { error: "Roam is still answering the last message." };
    busy.current = trip.tripId;
    add(trip.tripId, { from: "user", text: message }, { sending: true });
    const fail = (error) => {
      add(trip.tripId, { from: "roam", text: error, failed: true }, { sending: false });
      return { error };
    };
    try {
      const token = await getToken?.();
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) },
        body: JSON.stringify({
          message,
          history: messages.filter((entry) => !entry.failed).slice(-6).map(({ from, text: said }) => ({ from, text: said })),
          destinations: destinationsOf(trip).map(({ name, country }) => [name, country].filter(Boolean).join(", ")),
          places: chatPlaces(trip, shownIds),
        }),
        signal: AbortSignal.timeout(45_000),
      });
      const answer = await response.json();
      if (!response.ok) return fail(answer.error || "Something went wrong. Please try again.");
      // They've moved on to another trip: this answer isn't about that one.
      if (tripRef.current?.tripId !== trip.tripId) return { error: "The trip was closed." };
      const undo = onAnswer(answer);
      add(trip.tripId, { from: "roam", text: answer.reply, undo }, { sending: false });
      return answer;
    } catch (error) {
      console.error("Chat failed", error);
      return fail(navigator.onLine ? "Couldn’t reach Roam. Please try again." : "You appear to be offline. Please check your connection.");
    } finally {
      if (busy.current === trip.tripId) busy.current = null;
    }
  };

  /** Something Roam says by itself. */
  const say = useCallback((forTrip, text) => add(forTrip, { from: "roam", text }), [add]);
  const dropUndo = (id) => setState((current) => ({ ...current, messages: current.messages.map((entry) => (entry.id === id ? { ...entry, undo: null } : entry)) }));

  return { messages, sending, send, say, dropUndo };
}
