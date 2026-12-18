"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EXTENSION_ID } from "@/lib/browse/extension";
import { readFind } from "@/lib/browse/handoff";

// How the extension hands a result to the page (extension/src/roam.js sends it).
const FOUND_EVENT = "roam-extension-found";
const ANSWER_MS = 4000;

/** Sends one message to the extension; resolves to its answer, or null when it isn't there. */
function send(message) {
  const runtime = globalThis.chrome?.runtime;
  if (!runtime?.sendMessage) return Promise.resolve(null);
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ANSWER_MS);
    try {
      runtime.sendMessage(EXTENSION_ID, message, (answer) => {
        void runtime.lastError; // read, or Chrome logs it as an error
        clearTimeout(timer);
        resolve(answer ?? null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

/**
 * The link to Roam's Chrome extension. `search(request)` opens its side panel
 * with the request and resolves to "opened", "needs tap" (Chrome wants a click
 * first) or "missing". `onFound(find, tripId)` keeps a result on the trip and
 * returns `{ ok: true, trip }` or `{ ok: false, error }`.
 *
 * `offer` is a request that didn't go straight through, for a card to show.
 */
export function useRoamExtension({ onFound }) {
  const [offer, setOffer] = useState(null); // { request, reason }
  const foundRef = useRef(onFound);
  useEffect(() => {
    foundRef.current = onFound;
  });

  useEffect(() => {
    const receive = (event) => {
      const find = readFind(event.detail?.find);
      // The extension reads the answer off the event as soon as it has been handled.
      event.detail.answer = find ? foundRef.current(find, event.detail.tripId) : { ok: false, error: "That result couldn’t be read." };
    };
    window.addEventListener(FOUND_EVENT, receive);
    return () => window.removeEventListener(FOUND_EVENT, receive);
  }, []);

  const search = useCallback(async (request) => {
    const answer = await send({ type: "search", request });
    const result = answer?.ok ? "opened" : answer?.reason === "needs tap" ? "needs tap" : "missing";
    setOffer(result === "opened" ? null : { request, reason: result });
    return result;
  }, []);

  return { search, offer, dismissOffer: useCallback(() => setOffer(null), []) };
}
