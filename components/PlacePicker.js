"use client";

import { ACTIVITY_CONFIG } from "@/lib/constants";
import { findOnTrip, suggestionsOf } from "@/lib/places";
import { CheckIcon } from "./icons";

/** Where a place was recommended, as links. */
export function PlaceSources({ sources }) {
  if (!sources.length) return null;
  return (
    <span className="place-sources">
      {sources.map((source, index) => (
        <span key={source.name}>
          {index > 0 && " · "}
          <a href={source.url} target="_blank" rel="noopener noreferrer">{source.name}</a>
        </span>
      ))}
    </span>
  );
}

/** Recommended places to tick. Ticking one puts it on the trip, and the map, straight away. */
export default function PlacePicker({ trip, images, onToggle, onDone }) {
  const places = suggestionsOf(trip);
  const count = places.filter((place) => findOnTrip(trip, place)).length;
  const wikivoyage = places.some((place) => place.sources.some(({ name }) => name === "Wikivoyage"));

  return (
    <section className="place-picker" aria-labelledby="picker-title">
      <header>
        <h2 id="picker-title">Pick what you’d like to visit</h2>
        <p>Choose as many as you like. You can change them later.</p>
      </header>
      <ul>
        {places.map((place) => {
          const picked = Boolean(findOnTrip(trip, place));
          const image = images[place.name];
          const about = [place.kind, place.area].filter(Boolean).join(" · ");
          return (
            <li key={place.id} className={picked ? "is-picked" : ""}>
              <label>
                <input type="checkbox" className="sr-only" checked={picked} onChange={() => onToggle(place)} />
                <span className={`activity-thumb type-${place.type}`} style={image ? { backgroundImage: `url("${image}")` } : undefined} aria-hidden="true">
                  {!image && ACTIVITY_CONFIG[place.type].icon}
                </span>
                <span className="place-text">
                  <strong>{place.name}</strong>
                  {about && <small>{about}</small>}
                  {place.why && <span>{place.why}</span>}
                </span>
                <span className="checkbox" aria-hidden="true">{picked && <CheckIcon />}</span>
              </label>
              <PlaceSources sources={place.sources} />
            </li>
          );
        })}
      </ul>
      {wikivoyage && (
        <p className="place-credit">
          Some places come from <a href="https://en.wikivoyage.org/" target="_blank" rel="noopener noreferrer">Wikivoyage</a>, used under{" "}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>.
        </p>
      )}
      <div className="picker-done">
        <button type="button" className="dark-pill" onClick={onDone}>{count ? `Done · ${count} ${count === 1 ? "place" : "places"}` : "Skip for now"}</button>
      </div>
    </section>
  );
}
