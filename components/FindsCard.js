"use client";

import { findsOf } from "@/lib/browse/handoff";
import { KINDS, SITES, siteOf } from "@/lib/browse/sites";
import { CloseIcon } from "./icons";

const NAMES = { flights: "Flights", trains: "Trains", buses: "Buses", hotels: "Hotels" };
const SINGLE = { flights: "Flight", trains: "Train", buses: "Bus", hotels: "Hotel" };
const BASIS = { total: "in total", per_person: "per person", per_night: "per night" };

const price = (amount) => `₹${Math.round(amount).toLocaleString("en-IN")}`;
const checked = (at) => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** Travel and stays found by the Chrome extension, and the way to look for more. */
export default function FindsCard({ trip, readOnly, onSearch, onRemove, offer, onRetry, onDismissOffer }) {
  const finds = findsOf(trip);
  if (readOnly && !finds.length) return null;
  const kind = offer?.request.kinds[0];

  return (
    <section className="finds-card" aria-label="Travel and stays">
      <header>
        <h2>Travel and stays</h2>
        {finds.length > 0 && <small>Found, not booked</small>}
      </header>

      {finds.length > 0 && (
        <ul>
          {finds.map((find) => (
            <li key={find.id}>
              <div>
                <small>{SINGLE[find.kind]}</small>
                <strong>{find.title}</strong>
                {find.details && <p>{find.details}</p>}
                <a href={find.url} target="_blank" rel="noopener noreferrer">Open on {SITES[siteOf(find.url)].name}</a>
                <small>Checked {checked(find.checkedAt)}</small>
              </div>
              <div className="find-price">
                <strong>{price(find.price)}</strong>
                <small>{BASIS[find.basis]}</small>
              </div>
              {!readOnly && (
                <button type="button" className="icon-button" onClick={() => onRemove(find.id)} aria-label={`Remove ${find.title}`}><CloseIcon /></button>
              )}
            </li>
          ))}
        </ul>
      )}

      {!readOnly && (
        offer ? (
          <div className="finds-offer" role="status">
            {offer.reason === "needs tap" ? (
              <>
                <p>Your search is ready. Chrome needs a tap before it can open.</p>
                <button type="button" className="dark-pill small" onClick={onRetry}>Open Roam search</button>
              </>
            ) : (
              <>
                <p>Roam searches travel sites with its Chrome extension, which isn’t answering in this browser. You can search ixigo yourself instead.</p>
                <a className="dark-pill small" href={SITES.ixigo.start[kind]} target="_blank" rel="noopener noreferrer">Open ixigo {NAMES[kind].toLowerCase()}</a>
              </>
            )}
            <button type="button" className="ghost-pill" onClick={onDismissOffer}>Not now</button>
          </div>
        ) : (
          <div className="finds-search">
            <span>Check live prices</span>
            {KINDS.map((item) => (
              <button key={item} type="button" className="ghost-pill" onClick={() => onSearch([item])}>{NAMES[item]}</button>
            ))}
          </div>
        )
      )}
    </section>
  );
}
