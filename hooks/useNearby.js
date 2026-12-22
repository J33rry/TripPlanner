"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { destinationsOf, readPlace } from "@/lib/places";

const EMPTY = { tripId: null, anchor: null, foodFirst: false, found: {} };
const read = (list) => (Array.isArray(list) ? list.map((place) => readPlace({ why: "", area: "", ...place })).filter(Boolean) : []);

/**
 * What's around the places and hotels on the open trip, looked up one at a
 * time and only when asked. Forgotten when another trip is opened.
 *
 * `anchor` is the one being looked around, and `result` what was found:
 * { center, sights, food }, { error }, or undefined while it's on its way.
 * `look(anchor, { foodFirst })` resolves to that result, or null if another look replaced it.
 */
export function useNearby(trip) {
  const [state, setState] = useState(EMPTY);
  const controllerRef = useRef(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const tripId = trip?.tripId ?? null;
  const { anchor, foodFirst, found } = state.tripId === tripId ? state : EMPTY;
  // A string, so that looking around doesn't start over on every edit.
  const towns = JSON.stringify(destinationsOf(trip).map(({ name, latitude, longitude }) => ({ name, latitude, longitude })));

  const look = useCallback(async (next, { foodFirst: food = false } = {}) => {
    controllerRef.current?.abort();
    const known = found[next.id];
    const reuse = known && !known.error;
    setState((current) => {
      const kept = current.tripId === tripId ? current.found : {};
      return { tripId, anchor: next, foodFirst: food, found: reuse ? kept : { ...kept, [next.id]: undefined } };
    });
    if (reuse) return known;

    const controller = new AbortController();
    controllerRef.current = controller;
    const keep = (value) => {
      setState((current) => (current.tripId === tripId ? { ...current, found: { ...current.found, [next.id]: value } } : current));
      return value;
    };
    try {
      const { latitude, longitude, name } = next;
      const response = await fetch("/api/nearby", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(latitude != null ? { latitude, longitude } : { name, towns: JSON.parse(towns) }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) return keep({ error: data.error || "Couldn’t look around there just now." });
      return keep({ center: data.center, sights: read(data.sights), food: read(data.food) });
    } catch (error) {
      if (error.name === "AbortError") return null;
      return keep({ error: "Couldn’t reach Roam. Check your connection and try again." });
    }
  }, [tripId, found, towns]);

  return { anchor, foodFirst, result: anchor ? found[anchor.id] : undefined, look };
}
