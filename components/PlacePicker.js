"use client";

import { ACTIVITY_CONFIG } from "@/lib/constants";
import { destinationsOf, findOnTrip, suggestionsOf } from "@/lib/places";
import { CheckIcon, CloseIcon } from "./icons";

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

/**
 * Recommended places to tick. Ticking one puts it on the trip, and the map,
 * straight away. `view` narrows the list and the map to one destination
 * ({ dest }) or to what the chat found ({ title, ids }).
 */
export default function PlacePicker({ trip, places, view, images, hoveredId, onView, onHover, onToggle, onDone }) {
  const all = suggestionsOf(trip);
  const order = destinationsOf(trip).map(({ name }) => name);
  const dests = [...new Set([...order.filter((name) => all.some((place) => place.dest === name)), ...all.map((place) => place.dest).filter(Boolean)])];
  const count = all.filter((place) => findOnTrip(trip, place)).length;
  const wikivoyage = places.some((place) => place.sources.some(({ name }) => name === "Wikivoyage"));

  return (
    <section className="place-picker" aria-labelledby="picker-title">
      <header>
        <h2 id="picker-title">Pick what you’d like to visit</h2>
        <p>Choose as many as you like. You can change them later.</p>
      </header>
      {(dests.length > 1 || view) && (
        <div className="picker-views" role="group" aria-label="Which places to show">
          <button type="button" className="ghost-pill" aria-pressed={!view} onClick={() => onView(null)}>All {all.length}</button>
          {view?.ids && <button type="button" className="ghost-pill" aria-pressed="true" onClick={() => onView(null)}>{view.title} <CloseIcon /></button>}
          {dests.length > 1 && dests.map((dest) => (
            <button key={dest} type="button" className="ghost-pill" aria-pressed={view?.dest === dest} onClick={() => onView({ dest })}>{dest}</button>
          ))}
        </div>
      )}
      <ul>
        {places.map((place) => {
          const picked = Boolean(findOnTrip(trip, place));
          const image = images[place.name];
          const about = [place.kind, place.area || (dests.length > 1 && place.dest)].filter(Boolean).join(" · ");
          return (
            <li key={place.id} className={`${picked ? "is-picked" : ""} ${hoveredId === place.id ? "is-hovered" : ""}`} onPointerEnter={() => onHover(place.id)} onPointerLeave={() => onHover(null)}>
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
      <div className={`picker-done ${count ? "" : "is-empty"}`}>
        <button type="button" className="dark-pill" onClick={onDone}>{count ? `Done · ${count} ${count === 1 ? "place" : "places"}` : "Skip for now"}</button>
      </div>
    </section>
  );
}
