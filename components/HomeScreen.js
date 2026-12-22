"use client";

import Link from "next/link";
import ErrorBanner from "./ErrorBanner";
import { tripHref, useRoam } from "./RoamShell";
import { ArrowIcon, CloseIcon, PlusIcon, SparkleIcon } from "./icons";
import { AI_NOTE } from "@/lib/constants";
import { joinNames } from "@/lib/places";
import { MAX_DESTINATIONS } from "@/lib/recommend";
import { placeTitle, savedMeta } from "@/lib/tripDisplay";

const RECENT_LIMIT = 5;

const FIELDS = [
  { key: "from", label: "Travelling from", placeholder: "Your city", max: 80 },
  { key: "interests", label: "What do you like?", placeholder: "Optional", max: 300 },
];

export default function HomeScreen() {
  const { view, loading, error, draft, setDraft, addDestination, removeDestination, findPlaces, cancel, clearError, retryLastRequest, savedTrips, images, deleteSaved, auth } = useRoam();

  const chosen = draft.destinations;
  const full = chosen.length >= MAX_DESTINATIONS;
  const typing = (event) => {
    setDraft({ ...draft, destination: event.target.value });
    if (error?.code === "guardrail") clearError();
  };

  return (
    <div className="home-ui" aria-hidden={view === "arriving"}>
      <aside className="recent-card" aria-label="Recent trips">
        <div className="recent-heading">
          <h2>Recent trips</h2>
          {savedTrips.length > 0 && (
            <Link href="/trips" className="icon-button" aria-label="See all trips"><ArrowIcon /></Link>
          )}
        </div>
        {savedTrips.length ? (
          <ul>
            {savedTrips.slice(0, RECENT_LIMIT).map((saved, index) => {
              const image = images[placeTitle(saved.data)];
              return (
                <li key={saved.id}>
                  <Link href={tripHref(saved)} className="recent-open">
                    <span className={`recent-thumb tint-${index % 5}`} style={image ? { backgroundImage: `url("${image}")` } : undefined} aria-hidden="true" />
                    <span className="recent-text">
                      <strong>{saved.title}</strong>
                      <small>{savedMeta(saved)}</small>
                    </span>
                    <span className="recent-chevron" aria-hidden="true">›</span>
                  </Link>
                  <button type="button" className="icon-button recent-delete" onClick={() => deleteSaved(saved.id)} aria-label={`Delete ${saved.title}`}>
                    <CloseIcon />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : auth.status === "guest" ? (
          <p className="recent-empty"><Link href="/login">Log in</Link> to save trips and find them here.</p>
        ) : (
          <p className="recent-empty">Trips you save will be waiting here.</p>
        )}
      </aside>

      <div className="composer-wrap">
        <ErrorBanner error={view === "globe" ? error : null} onRetry={retryLastRequest} onDismiss={clearError} />
        {loading && view === "globe" && (
          <p className="thinking-caption" role="status">
            <SparkleIcon /> Asking maps and travel guides about {joinNames([...chosen, draft.destination.trim()].filter(Boolean)) || "your destination"}…
          </p>
        )}
        {chosen.length > 0 && (
          <ul className="chosen-places" aria-label="Destinations">
            {chosen.map((name) => (
              <li key={name}>
                {name}
                <button type="button" onClick={() => removeDestination(name)} disabled={loading} aria-label={`Remove ${name}`}><CloseIcon /></button>
              </li>
            ))}
          </ul>
        )}
        <form className={`trip-composer ${loading ? "is-loading" : ""}`} onSubmit={(event) => { event.preventDefault(); findPlaces(draft); }}>
          <span className="composer-icon" aria-hidden="true"><SparkleIcon /></span>
          <div className="composer-field field-destination">
            <label>
              <span>Where to?</span>
              <input
                value={draft.destination}
                maxLength={120}
                onChange={typing}
                onKeyDown={(event) => { if (event.key === "Backspace" && !draft.destination && chosen.length) removeDestination(chosen.at(-1)); }}
                placeholder={full ? `Up to ${MAX_DESTINATIONS} places` : chosen.length ? "Add another" : "City or country"}
                disabled={loading || full}
                autoComplete="off"
              />
            </label>
            {draft.destination.trim() && !loading && chosen.length < MAX_DESTINATIONS - 1 && (
              <button type="button" className="add-destination" onClick={() => addDestination(draft.destination)} title="Add this and type another" aria-label={`Add ${draft.destination.trim()} and type another destination`}><PlusIcon /></button>
            )}
          </div>
          {FIELDS.map(({ key, label, placeholder, max }) => (
            <label key={key} className={`composer-field field-${key}`}>
              <span>{label}</span>
              <input
                value={draft[key]}
                maxLength={max}
                onChange={(event) => {
                  setDraft({ ...draft, [key]: event.target.value });
                  if (error?.code === "guardrail") clearError();
                }}
                placeholder={placeholder}
                disabled={loading}
                autoComplete="off"
              />
            </label>
          ))}
          {loading ? (
            <button type="button" className="dark-pill composer-submit" onClick={cancel}>Cancel</button>
          ) : (
            <button type="submit" className="dark-pill composer-submit" disabled={!draft.destination.trim() && !chosen.length}>
              Find places <ArrowIcon />
            </button>
          )}
        </form>
        <p className="composer-note">{AI_NOTE}</p>
      </div>
    </div>
  );
}
