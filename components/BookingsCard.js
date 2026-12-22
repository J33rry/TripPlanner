"use client";

import { useState } from "react";
import { bookingsOf, draftFromFind, KIND_LABELS } from "@/lib/bookings";
import { BASIS_LABELS, findsOf } from "@/lib/browse/handoff";
import { KINDS, SITES, siteOf } from "@/lib/browse/sites";
import { destinationsOf } from "@/lib/places";
import BookingForm from "./BookingForm";
import { CloseIcon, PencilIcon, PlusIcon } from "./icons";

const NAMES = { flights: "Flights", trains: "Trains", buses: "Buses", hotels: "Hotels" };
const SINGLE = { flights: "Flight", trains: "Train", buses: "Bus", hotels: "Hotel" };

const price = (amount) => `₹${Math.round(amount).toLocaleString("en-IN")}`;
const checked = (at) => new Date(at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

const day = (date) => new Date(`${date}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const dates = ({ start, end }) => [start, end !== start && end].filter(Boolean).map(day).join(" – ");

/**
 * Travel and stays: what's booked, what the Chrome extension found, and the
 * way to look for more. Bookings are never part of a view-only trip.
 */
export default function BookingsCard({ trip, readOnly, canAttach, onSaveBooking, onDeleteBooking, onOpenFile, onSearch, onRemove, offer, onRetry, onDismissOffer }) {
  // The form that's open: { booking } to edit, { draft, findId } for one from a search, {} for a blank one.
  const [form, setForm] = useState(null);
  const [fileError, setFileError] = useState("");
  const finds = findsOf(trip);
  const towns = destinationsOf(trip).map(({ name }) => name);
  const [chosen, setTown] = useState(null);
  const town = towns.includes(chosen) ? chosen : towns[0];
  const bookings = readOnly ? [] : bookingsOf(trip);
  if (readOnly && !finds.length) return null;
  const kind = offer?.request.kinds[0];

  const openFile = async (file) => {
    setFileError("");
    try {
      await onOpenFile(file);
    } catch (error) {
      setFileError(error.message);
    }
  };

  return (
    <section className="finds-card" aria-label="Travel and stays">
      <header>
        <h2>Travel and stays</h2>
        {!readOnly && <button type="button" className="ghost-pill add-booking" onClick={() => setForm({})}><PlusIcon /> Add booking</button>}
      </header>

      {bookings.length > 0 && (
        <>
          <h3>Booked</h3>
          <ul>
            {bookings.map((booking) => (
              <li key={booking.id}>
                <div>
                  <small>{[KIND_LABELS[booking.kind], dates(booking)].filter(Boolean).join(" · ")}</small>
                  <strong>{booking.title}</strong>
                  {booking.reference && <p>Reference {booking.reference}</p>}
                  {booking.notes && <p className="booking-notes">{booking.notes}</p>}
                  {booking.files.length > 0 && (
                    <span className="booking-files">
                      {booking.files.map((file) => <button key={file.id} type="button" onClick={() => openFile(file)}>{file.name}</button>)}
                    </span>
                  )}
                </div>
                {booking.cost && <div className="find-price booking-cost">{booking.cost}</div>}
                <button type="button" className="icon-button" onClick={() => setForm({ booking })} aria-label={`Edit ${booking.title}`}><PencilIcon /></button>
              </li>
            ))}
          </ul>
          {fileError && <p className="form-error" role="alert">{fileError}</p>}
        </>
      )}

      {finds.length > 0 && <h3>Found, not booked</h3>}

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
                {!readOnly && <button type="button" className="mark-booked" onClick={() => setForm({ draft: draftFromFind(find), findId: find.id })}>Mark as booked</button>}
              </div>
              <div className="find-price">
                <strong>{price(find.price)}</strong>
                <small>{BASIS_LABELS[find.basis]}</small>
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
            {towns.length > 1 && (
              <label>
                <span className="sr-only">Which destination</span>
                <select value={town} onChange={(event) => setTown(event.target.value)}>
                  {towns.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
            )}
            {KINDS.map((item) => (
              <button key={item} type="button" className="ghost-pill" onClick={() => onSearch([item], town)}>{NAMES[item]}</button>
            ))}
          </div>
        )
      )}

      {form && !readOnly && (
        <BookingForm
          booking={form.booking}
          draft={form.draft}
          canAttach={canAttach}
          onSave={(booking, added) => onSaveBooking(booking, { added, findId: form.findId })}
          onDelete={onDeleteBooking}
          onClose={() => setForm(null)}
        />
      )}
    </section>
  );
}
