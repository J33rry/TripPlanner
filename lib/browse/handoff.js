import { z } from "zod";
import { hasDays } from "../places.js";
import { KINDS, siteOf } from "./sites.js";

// What passes between the Roam site and its Chrome extension: a search request
// one way, results to keep on the trip ("finds") the other. Both ends check
// everything they receive against these shapes.

const line = (max) => z.string().trim().min(1).max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const BASES = ["total", "per_person", "per_night"];
export const BASIS_LABELS = { total: "in total", per_person: "per person", per_night: "per night" };
export const MAX_FINDS = 20;

const requestSchema = z.object({
  id: line(64),
  tripId: line(64),
  tripTitle: line(200),
  request: line(400),
  kinds: z.array(z.enum(KINDS)).min(1).max(4),
  to: line(80).optional(),
  from: line(80).optional(),
  start: day.optional(),
  end: day.optional(),
  days: z.number().int().min(1).max(60).optional(), // how long the trip is; only for trips split into days
  adults: z.number().int().min(1).max(9).optional(),
  budget: z.number().positive().max(1e8).optional(),
});

const findSchema = z.object({
  id: line(80),
  kind: z.enum(KINDS),
  title: line(120),
  details: z.string().trim().max(200).default(""),
  price: z.number().positive().max(1e8), // rupees; every site shows them
  basis: z.enum(BASES),
  url: z.string().max(1500).refine((address) => siteOf(address) !== null, "not an allowed site"),
  checkedAt: z.number().int().positive(),
});

export const readRequest = (value) => requestSchema.safeParse(value).data ?? null;
export const readFind = (value) => findSchema.safeParse(value).data ?? null;

/** A trip's finds, without anything malformed: shared trips are other people's data. */
export const findsOf = (trip) => (Array.isArray(trip?.finds) ? trip.finds.map(readFind).filter(Boolean).slice(0, MAX_FINDS) : []);

/** The trip with `find` kept on it; the same result found again replaces the older one. */
export const withFind = (trip, find) => ({ ...trip, finds: [find, ...findsOf(trip).filter(({ id }) => id !== find.id)].slice(0, MAX_FINDS) });
export const withoutFind = (trip, id) => ({ ...trip, finds: findsOf(trip).filter((find) => find.id !== id) });

/** Addresses end up on trips that can be shared, so anything that could identify the user is dropped. */
export function shareableAddress(address) {
  const url = new URL(address);
  for (const key of [...url.searchParams.keys()]) {
    if (/token|session|auth|user|mobile|phone|e-?mail|uuid|device|visitor/i.test(key)) url.searchParams.delete(key);
  }
  url.hash = "";
  return url.href;
}

/** The trip's first and last day, when they're real dates that haven't passed. */
function tripDates(trip, today) {
  const dates = trip.stops.map((stop) => stop.date).filter((date) => day.safeParse(date).success && date >= today).sort();
  return dates.length ? { start: dates[0], end: dates.at(-1) } : {};
}

/** “23 January” means the next one; Gemini sometimes fills in a year that has passed. */
function upcoming(date, today) {
  if (!day.safeParse(date).success || date >= today) return date;
  const year = Number(today.slice(0, 4));
  const monthDay = date.slice(4);
  return `${year}${monthDay}` >= today ? `${year}${monthDay}` : `${year + 1}${monthDay}`;
}

/** Builds the request the extension gets: what the user asked, plus what the open trip already says. */
export function buildRequest(trip, { request, kinds, ...said }, { id, today }) {
  if (said.start) said.start = upcoming(said.start, today);
  if (said.end) said.end = upcoming(said.end, today);
  const known = {
    to: trip.destination?.name || undefined,
    from: trip.origin?.name || undefined,
    days: hasDays(trip) ? trip.stops.length : undefined,
    ...(said.start ? {} : tripDates(trip, today)),
  };
  const details = Object.fromEntries(Object.entries({ ...known, ...said }).filter(([, value]) => value !== undefined));
  if (details.end && details.start && details.end <= details.start) delete details.end;
  return readRequest({ id, tripId: trip.tripId, tripTitle: trip.tripTitle.slice(0, 200), request, kinds: [...new Set(kinds)], ...details });
}
