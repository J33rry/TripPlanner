"use client";

import { useEffect, useRef, useState } from "react";
import { distanceKm } from "@/lib/geo";
import { findOnTrip, nearbyAnchors, readPlace } from "@/lib/places";
import { PlaceSources } from "./PlacePicker";

const FEW = 8;
const SECTIONS = [["sights", "See and do"], ["food", "Eat"]];

const away = (km) => (km < 1 ? `${Math.max(50, Math.round(km * 20) * 50)} m away` : `${km.toFixed(1)} km away`);
const read = (list) => (Array.isArray(list) ? list.map((place) => readPlace({ why: "", area: "", ...place })).filter(Boolean) : []);

/** Sights and food around a place or hotel on the trip. Nothing is looked up until one is tapped. */
export default function NearbyCard({ trip, onAdd }) {
  const [openId, setOpenId] = useState(null);
  const [found, setFound] = useState({}); // by anchor id: { center, sights, food } or { error }
  const [added, setAdded] = useState(() => new Set()); // stays listed as "Added" instead of vanishing under the finger
  const [showAll, setShowAll] = useState(false);
  const controllerRef = useRef(null);
  useEffect(() => () => controllerRef.current?.abort(), []);

  const anchors = nearbyAnchors(trip);
  if (!anchors.length) return null;
  const open = anchors.find(({ id }) => id === openId);
  const result = open && found[open.id];

  const look = async (anchor) => {
    setOpenId(anchor.id);
    controllerRef.current?.abort();
    if (found[anchor.id] && !found[anchor.id].error) return;
    const controller = new AbortController();
    controllerRef.current = controller;
    const keep = (value) => setFound((current) => ({ ...current, [anchor.id]: value }));
    keep(undefined);
    try {
      const { latitude, longitude, name } = anchor;
      const { destination } = trip;
      const response = await fetch("/api/nearby", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(latitude != null ? { latitude, longitude } : { name, town: destination?.name, near: destination }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) return keep({ error: data.error || "Couldn’t look around there just now." });
      keep({ center: data.center, sights: read(data.sights), food: read(data.food) });
    } catch (error) {
      if (error.name !== "AbortError") keep({ error: "Couldn’t reach Roam. Check your connection and try again." });
    }
  };

  const add = (place) => {
    setAdded((current) => new Set(current).add(place.id));
    onAdd(place, open.activityId);
  };

  const sections = result?.center
    ? SECTIONS.map(([key, title]) => [title, result[key].filter((place) => added.has(place.id) || !findOnTrip(trip, place))]).filter(([, places]) => places.length)
    : [];

  return (
    <section className="nearby-card" aria-labelledby="nearby-title">
      <h2 id="nearby-title">Things nearby</h2>
      <p>Tap a place to see what else is around it.</p>
      <div className="nearby-anchors">
        {(showAll ? anchors : anchors.slice(0, FEW)).map((anchor) => (
          <button key={anchor.id} type="button" className={`ghost-pill ${anchor.id === openId ? "is-active" : ""}`} aria-pressed={anchor.id === openId} onClick={() => look(anchor)}>
            {anchor.name}
          </button>
        ))}
        {!showAll && anchors.length > FEW && <button type="button" className="mark-booked" onClick={() => setShowAll(true)}>{anchors.length - FEW} more</button>}
      </div>

      {open && (
        <div className="nearby-results" aria-live="polite">
          {!result && <p>Looking around {open.name}…</p>}
          {result?.error && (
            <p className="form-error">{result.error} <button type="button" className="mark-booked" onClick={() => look(open)}>Try again</button></p>
          )}
          {result?.center && !sections.length && <p>Nothing new within 2 km of {open.name}.</p>}
          {sections.map(([title, places]) => (
            <div key={title}>
              <h3>{title}</h3>
              <ul>
                {places.map((place) => {
                  const onTrip = Boolean(findOnTrip(trip, place));
                  return (
                    <li key={place.id}>
                      <div>
                        <strong>{place.name}</strong>
                        <small>{[place.kind, away(distanceKm(result.center, place))].filter(Boolean).join(" · ")}</small>
                        <PlaceSources sources={place.sources} />
                      </div>
                      <button type="button" className="ghost-pill" disabled={onTrip} onClick={() => add(place)} aria-label={onTrip ? `${place.name} added` : `Add ${place.name}`}>{onTrip ? "Added" : "Add"}</button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
