"use client";

import { useState } from "react";
import { BOOKING_KINDS, bookingProblem, FILE_EXTENSIONS, fileProblem, KIND_LABELS, MAX_FILES } from "@/lib/bookings";
import { CloseIcon } from "./icons";
import Sheet from "./Sheet";

const HINTS = { flight: "IndiGo 6E 2134, Delhi to Goa", train: "Vande Bharat 22229", bus: "Overnight sleeper to Manali", hotel: "Hotel name", other: "Scooter rental" };
const DATES = { hotel: ["Check-in", "Check-out"], other: ["From", "To"] };

/**
 * Add or edit a booking. `draft` starts a new one filled in. Files can be
 * attached once the trip is saved (`canAttach`), since that's who they're
 * stored for.
 */
export default function BookingForm({ booking, draft, canAttach, onSave, onDelete, onClose }) {
  const [values, setValues] = useState(() => ({ kind: "flight", title: "", start: "", end: "", cost: "", reference: "", notes: "", ...draft, ...booking }));
  const [kept, setKept] = useState(booking?.files || []);
  const [added, setAdded] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const change = (key) => (event) => setValues((current) => ({ ...current, [key]: event.target.value }));
  const [startLabel, endLabel] = DATES[values.kind] || ["Departs", "Returns or arrives"];

  const attach = (event) => {
    const chosen = [...event.target.files];
    event.target.value = ""; // so the same file can be chosen again
    const next = [...added];
    for (const file of chosen) {
      const problem = fileProblem(file, kept.length + next.length + 1);
      if (problem) {
        setError(problem);
        break;
      }
      setError("");
      next.push(file);
    }
    setAdded(next);
  };

  const submit = async (event) => {
    event.preventDefault();
    const next = { ...values, id: booking?.id ?? crypto.randomUUID(), files: kept };
    const problem = bookingProblem(next);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      await onSave(next, added);
      onClose();
    } catch (saveError) {
      setError(saveError.message || "Couldn’t save. Please try again.");
      setBusy(false);
    }
  };

  const remove = () => {
    const files = booking.files.length ? ` Its ${booking.files.length === 1 ? "file" : `${booking.files.length} files`} will be deleted too.` : "";
    if (!window.confirm(`Delete “${booking.title}” from this trip?${files} This doesn’t cancel the booking itself.`)) return;
    onDelete(booking);
    onClose();
  };

  return (
    <Sheet title={booking ? "Edit booking" : "Add a booking"} onClose={onClose}>
      <form className="expense-form booking-form" onSubmit={submit} noValidate>
        <div className="segmented" role="radiogroup" aria-label="Kind of booking">
          {BOOKING_KINDS.map((kind) => (
            <button key={kind} type="button" role="radio" aria-checked={values.kind === kind} className={values.kind === kind ? "is-active" : ""} onClick={() => setValues((current) => ({ ...current, kind }))}>
              {KIND_LABELS[kind]}
            </button>
          ))}
        </div>
        <label className="field">
          <span>Name</span>
          <input value={values.title} onChange={change("title")} placeholder={HINTS[values.kind]} maxLength={120} autoFocus />
        </label>
        <div className="field-row">
          <label className="field">
            <span>{startLabel}</span>
            <input type="date" value={values.start} onChange={change("start")} />
          </label>
          <label className="field">
            <span>{endLabel}</span>
            <input type="date" value={values.end} min={values.start || undefined} onChange={change("end")} />
          </label>
        </div>
        <div className="field-row">
          <label className="field">
            <span>Cost</span>
            <input value={values.cost} onChange={change("cost")} placeholder="Optional" maxLength={60} />
          </label>
          <label className="field">
            <span>Booking reference</span>
            <input value={values.reference} onChange={change("reference")} placeholder="PNR or confirmation number" maxLength={60} autoComplete="off" />
          </label>
        </div>
        <label className="field">
          <span>Notes</span>
          <textarea value={values.notes} onChange={change("notes")} placeholder="Times, address, seat numbers" maxLength={500} rows={3} />
        </label>

        <div className="ticket-files">
          <span>Tickets</span>
          {(kept.length > 0 || added.length > 0) && (
            <ul>
              {kept.map((file) => (
                <li key={file.id}>{file.name}<button type="button" className="icon-button" onClick={() => setKept((files) => files.filter(({ id }) => id !== file.id))} aria-label={`Remove ${file.name}`}><CloseIcon /></button></li>
              ))}
              {added.map((file, index) => (
                <li key={`${file.name}-${index}`}>{file.name}<button type="button" className="icon-button" onClick={() => setAdded((files) => files.filter((_, at) => at !== index))} aria-label={`Remove ${file.name}`}><CloseIcon /></button></li>
              ))}
            </ul>
          )}
          {canAttach ? (
            kept.length + added.length < MAX_FILES && (
              <label className="ghost-pill file-pick">
                Attach a file
                <input type="file" className="sr-only" multiple accept={FILE_EXTENSIONS.map((extension) => `.${extension}`).join(",")} onChange={attach} />
              </label>
            )
          ) : (
            <small>Save the trip first to attach ticket files.</small>
          )}
          {canAttach && <small>PDF, JPG, PNG or WebP, up to 10 MB each. Only people on the trip can open them.</small>}
        </div>

        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="sheet-actions">
          {booking && <button type="button" className="share-stop" onClick={remove} disabled={busy}>Delete</button>}
          <button type="button" className="ghost-pill" onClick={onClose}>Cancel</button>
          <button type="submit" className="dark-pill small" disabled={busy}>{busy ? (added.length ? "Uploading…" : "Saving…") : "Save"}</button>
        </div>
      </form>
    </Sheet>
  );
}
