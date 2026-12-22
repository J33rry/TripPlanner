// What the user has booked for a trip: flights, trains, buses, stays and
// anything else with a ticket. Kept on the trip as `bookings`, next to the
// `finds` that are only results they liked. Ticket files are in Appwrite
// Storage (lib/ticketStore.js); a booking only holds their ids and names.
import { z } from "zod";
import { BASIS_LABELS } from "./browse/handoff.js";

export const BOOKING_KINDS = ["flight", "train", "bus", "hotel", "other"];
export const KIND_LABELS = { flight: "Flight", train: "Train", bus: "Bus", hotel: "Hotel", other: "Other" };
const KIND_OF_FIND = { flights: "flight", trains: "train", buses: "bus", hotels: "hotel" };

export const MAX_BOOKINGS = 40;
export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

// Files are opened as one of these, whatever they claim to be: a page of HTML
// named ticket.pdf must never run on Roam's own address.
const FILE_TYPES = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
export const FILE_EXTENSIONS = Object.keys(FILE_TYPES);
export const fileType = (name) => FILE_TYPES[/\.([a-z]+)$/i.exec(name || "")?.[1].toLowerCase()] ?? null;

const text = (max) => z.string().trim().max(max).default("");
const day = z.union([z.literal(""), z.iso.date()]).default("");

const fileSchema = z.object({
  id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,35}$/),
  name: z.string().trim().min(1).max(200).refine((name) => fileType(name) !== null),
  size: z.number().int().nonnegative(),
});

const bookingSchema = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(BOOKING_KINDS),
  title: z.string().trim().min(1).max(120),
  start: day,
  end: day,
  cost: text(60),
  reference: text(60),
  notes: text(500),
  files: z.array(z.unknown()).default([]).transform((files) => files.map((file) => fileSchema.safeParse(file).data).filter(Boolean).slice(0, MAX_FILES)),
});

export const readBooking = (value) => bookingSchema.safeParse(value).data ?? null;

/** A trip's bookings by date, undated last, without anything malformed: shared trips are other people's data. */
export const bookingsOf = (trip) =>
  (Array.isArray(trip?.bookings) ? trip.bookings.map(readBooking).filter(Boolean).slice(0, MAX_BOOKINGS) : [])
    .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999"));

/** The ticket files on a trip, for handing them over or clearing them up with it. */
export const filesOf = (trip) => bookingsOf(trip).flatMap((booking) => booking.files);

/** What's wrong with a filled-in booking, or "" when it can be saved. */
export function bookingProblem(booking) {
  if (!booking.title?.trim()) return "Give it a name, like “IndiGo to Goa”.";
  if (booking.start && booking.end && booking.end < booking.start) return "It ends before it starts. Check the dates.";
  return readBooking(booking) ? "" : "Something here is too long or isn’t valid.";
}

/** Why a file can't be attached, or "". `count` is how many the booking would have with it. */
export function fileProblem({ name, size }, count) {
  if (!fileType(name)) return `“${name}” isn’t a PDF, JPG, PNG or WebP.`;
  if (size > MAX_FILE_BYTES) return `“${name}” is over 10 MB.`;
  if (!size) return `“${name}” is empty.`;
  return count > MAX_FILES ? `A booking can have up to ${MAX_FILES} files.` : "";
}

/** The trip with `booking` added, or replacing the one with its id. */
export function withBooking(trip, booking) {
  const bookings = bookingsOf(trip);
  const next = bookings.some(({ id }) => id === booking.id) ? bookings.map((known) => (known.id === booking.id ? booking : known)) : [...bookings, booking];
  if (next.length > MAX_BOOKINGS) throw new Error(`A trip can have up to ${MAX_BOOKINGS} bookings.`);
  return { ...trip, bookings: next };
}

export const withoutBooking = (trip, id) => ({ ...trip, bookings: bookingsOf(trip).filter((booking) => booking.id !== id) });

/** A booking form filled in from a search result the user went on to book. */
export const draftFromFind = (find) => ({
  kind: KIND_OF_FIND[find.kind],
  title: find.title,
  cost: `₹${Math.round(find.price).toLocaleString("en-IN")} ${BASIS_LABELS[find.basis]}`,
  notes: find.details,
});

/** The trip as people outside it may see it: no bookings, and not where the traveller lives. */
export function withoutPrivate(trip) {
  const { bookings: _bookings, origin: _origin, ...rest } = trip;
  return rest;
}
