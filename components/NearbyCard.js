"use client";

import { useState } from "react";
import { distanceKm } from "@/lib/geo";
import { findOnTrip, nearbyAnchors } from "@/lib/places";
import { PlaceSources } from "./PlacePicker";

const FEW = 8;
const SECTIONS = [["sights", "See and do"], ["food", "Eat"]];

const away = (km) => (km < 1 ? `${Math.max(50, Math.round(km * 20) * 50)} m away` : `${km.toFixed(1)} km away`);

/**
 * Sights and food around a place or hotel on the trip. Nothing is looked up
 * until one is tapped, or the assistant is asked. `nearby` is from useNearby.
 */
export default function NearbyCard({ trip, nearby, onAdd }) {
  const [added, setAdded] = useState(() => new Set()); // stays listed as "Added" instead of vanishing under the finger
  const [showAll, setShowAll] = useState(false);
  const { anchor: open, foodFirst, result, look } = nearby;

  const anchors = nearbyAnchors(trip);
  // The assistant can look around a suggestion that isn't on the trip.
  if (open && !anchors.some(({ id }) => id === open.id)) anchors.unshift(open);
  if (!anchors.length) return null;

  const add = (place) => {
    setAdded((current) => new Set(current).add(place.id));
    onAdd(place, open.activityId);
  };

  const sections = result?.center
    ? (foodFirst ? SECTIONS.toReversed() : SECTIONS).map(([key, title]) => [title, result[key].filter((place) => added.has(place.id) || !findOnTrip(trip, place))]).filter(([, places]) => places.length)
    : [];

  return (
    <section className="nearby-card" id="things-nearby" aria-labelledby="nearby-title">
      <h2 id="nearby-title">Things nearby</h2>
      <p>Tap a place to see what else is around it.</p>
      <div className="nearby-anchors">
        {(showAll ? anchors : anchors.slice(0, FEW)).map((anchor) => (
          <button key={anchor.id} type="button" className={`ghost-pill ${anchor.id === open?.id ? "is-active" : ""}`} aria-pressed={anchor.id === open?.id} onClick={() => look(anchor)}>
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
