"use client";

import { useState } from "react";
import { usePlaceFacts } from "@/hooks/usePlaceFacts";
import { ACTIVITY_CONFIG } from "@/lib/constants";

/** A place on the map up close: photos, a few lines about it, and a button to pick it. */
export default function MapPlaceCard({ place, picked, onToggle }) {
  const facts = usePlaceFacts(place);
  const [index, setIndex] = useState(0);
  const [broken, setBroken] = useState([]);
  const photos = (facts?.photos || []).filter((photo) => !broken.includes(photo.src));
  const at = photos.length ? index % photos.length : 0;
  const photo = photos[at];
  const about = [place.kind, place.area || place.dest].filter(Boolean).join(" · ");
  const step = (by) => setIndex((at + by + photos.length) % photos.length);

  return (
    <article className="place-card" aria-label={place.name}>
      <div className={`place-card-photo type-${place.type} ${facts ? "" : "is-loading"}`}>
        {photo ? (
          // Wikimedia's own thumbnails, already the right size.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo.src} alt={place.name} onError={() => setBroken((list) => [...list, photo.src])} />
        ) : facts && <span aria-hidden="true">{(ACTIVITY_CONFIG[place.type] || ACTIVITY_CONFIG.sightseeing).icon}</span>}
        {photos.length > 1 && (
          <>
            <button type="button" className="photo-step is-back" onClick={() => step(-1)} aria-label="Previous photo">‹</button>
            <button type="button" className="photo-step is-next" onClick={() => step(1)} aria-label="Next photo">›</button>
            <span className="photo-count">{at + 1}/{photos.length}</span>
          </>
        )}
      </div>
      <div className="place-card-body">
        <h3>{place.name}</h3>
        {about && <small>{about}</small>}
        {(facts?.text || place.why) && <p>{facts?.text || place.why}</p>}
        {onToggle && <button type="button" className={picked ? "ghost-pill" : "dark-pill small"} onClick={onToggle}>{picked ? "Remove from trip" : "Add to trip"}</button>}
        {(photo || (facts?.text && facts.article)) && (
          <p className="place-card-credit">
            {photo && <>Photo: <a href={photo.page} target="_blank" rel="noopener noreferrer">{[photo.by, photo.license].filter(Boolean).join(", ")}</a></>}
            {photo && facts.text && facts.article && " · "}
            {facts.text && facts.article && <>Text: <a href={facts.article} target="_blank" rel="noopener noreferrer">Wikipedia</a>, CC BY-SA</>}
          </p>
        )}
      </div>
    </article>
  );
}
