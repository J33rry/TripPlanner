// A trip built by picking places: one unsorted group of them, with no days.
// Trips from before that are split into days, and both kinds use `stops`.
import { z } from "zod";
import { bookingsOf } from "./bookings.js";
import { findsOf } from "./browse/handoff.js";
import { distanceKm } from "./geo.js";
import { hasPoint, plainName, samePlace } from "./mergePlaces.js";

export const GROUP_ID = "day-1";
const SAME_KM = 0.5;
const MAX_SUGGESTIONS = 100;

const text = (max) => z.string().catch("").transform((value) => value.slice(0, max));
const link = z.string().max(1500).refine((value) => {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
});

const placeSchema = z.object({
  id: z.string().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  kind: text(60),
  type: z.enum(["sightseeing", "activity", "food"]).catch("sightseeing"),
  area: text(80),
  dest: text(80), // which of the trip's destinations it was found for
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  why: text(300),
  sources: z.array(z.object({ name: z.string().min(1).max(80), url: link }).nullable().catch(null)).catch([]).transform((list) => list.filter(Boolean).slice(0, 6)),
});

export const readPlace = (value) => placeSchema.safeParse(value).data ?? null;

/** What was recommended for the trip, without anything malformed: shared trips are other people's data. */
export function suggestionsOf(trip) {
  const given = trip?.suggestions;
  if (!Array.isArray(given)) return [];
  if (!checked.has(given)) checked.set(given, given.map(readPlace).filter(Boolean).slice(0, MAX_SUGGESTIONS));
  return checked.get(given);
}
const checked = new WeakMap(); // lists are never changed in place, so each is only checked once

/** "Goa", "Goa and Jaipur" or "Goa, Jaipur and Agra". */
export const joinNames = (names) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0] || "");

/** Whether the trip is split into days, as older ones are. */
export const hasDays = (trip) => trip?.kind !== "places";

export function newPlacesTrip({ destinations, suggestions, origin }) {
  return {
    kind: "places",
    tripTitle: `Trip to ${joinNames(destinations.map(({ name }) => name))}`,
    summary: "",
    totalBudgetEstimate: "",
    origin: origin ? { name: origin } : null,
    destination: destinations[0], // where the trip opens, and all that older trips have
    destinations,
    stops: [{ id: GROUP_ID, day: 1, date: "", theme: "Places to visit", activities: [] }],
    suggestions,
    packingList: [],
    tips: [],
  };
}

const isPlace = (activity, place) =>
  plainName(activity.location || activity.title) === plainName(place.name) && (!hasPoint(activity) || !hasPoint(place) || distanceKm(activity, place) <= SAME_KM);

/** The stop on the trip that is this place, or undefined. */
export const findOnTrip = (trip, place) => (trip?.stops || []).flatMap((stop) => stop.activities).find((activity) => isPlace(activity, place));

const newId = () => `act-${globalThis.crypto.randomUUID().slice(0, 8)}`;

/** The trip with `place` at the end of its list, or of the day `stopId`, or the one that has the stop `nearId`. Unchanged if it's already there. */
export function addPlace(trip, place, { stopId, nearId } = {}) {
  if (findOnTrip(trip, place) || !trip.stops.length) return trip;
  const target = trip.stops.find((stop) => stop.id === stopId) || trip.stops.find((stop) => stop.activities.some((activity) => activity.id === nearId)) || trip.stops.at(-1);
  const activity = {
    id: newId(), title: place.name, description: place.why || "", type: place.type, cost: "", location: place.name,
    latitude: place.latitude, longitude: place.longitude, travelMode: null, completed: false,
  };
  return { ...trip, stops: trip.stops.map((stop) => (stop === target ? { ...stop, activities: [...stop.activities, activity] } : stop)) };
}

export const removePlace = (trip, place) => ({
  ...trip,
  stops: trip.stops.map((stop) => ({ ...stop, activities: stop.activities.filter((activity) => !isPlace(activity, place)) })),
});

/**
 * What "Things nearby" can look around: stops with a position, then saved
 * hotels, which only have a name. [{ id, name, activityId?, latitude?, longitude? }]
 */
export function nearbyAnchors(trip) {
  const stops = (trip?.stops || [])
    .flatMap((stop) => stop.activities)
    .filter((activity) => hasPoint(activity) && activity.type !== "transport")
    .map(({ id, title, location, type, latitude, longitude }) => ({ id, name: (type === "sightseeing" && location) || title, activityId: id, latitude, longitude }));
  const hotels = [...bookingsOf(trip).filter(({ kind }) => kind === "hotel"), ...findsOf(trip).filter(({ kind }) => kind === "hotels")].map(({ id, title }) => ({ id, name: title }));
  const seen = new Set();
  return [...stops, ...hotels].filter(({ name }) => {
    const key = plainName(name);
    return key && !seen.has(key) && seen.add(key);
  });
}

/**
 * Everywhere the trip goes, in order: what it was planned for, then anywhere
 * else a picked place is. [{ name, country, latitude, longitude }]
 */
export function destinationsOf(trip) {
  const planned = (Array.isArray(trip?.destinations) && trip.destinations.length ? trip.destinations : [trip?.destination]).filter((entry) => typeof entry?.name === "string" && entry.name);
  const known = new Set(planned.map(({ name }) => plainName(name)));
  const added = suggestionsOf(trip).filter((place) => {
    const key = plainName(place.dest);
    return key && !known.has(key) && findOnTrip(trip, place) && known.add(key);
  });
  return [...planned, ...added.map(({ dest, latitude, longitude }) => ({ name: dest, country: "", latitude, longitude }))];
}

/**
 * The trip with newly found places among its suggestions, and the ids they have
 * there: one it already had keeps its own. Past the limit, the oldest that
 * nobody picked make room.
 */
export function addSuggestions(trip, places) {
  const all = [...suggestionsOf(trip)];
  const ids = [];
  for (const value of places) {
    const place = readPlace({ ...value, id: `s-${globalThis.crypto.randomUUID().slice(0, 8)}` });
    if (!place) continue;
    const known = all.find((entry) => samePlace(entry, place, [place.dest]));
    if (!known) all.push(place);
    ids.push((known || place).id);
  }
  let extra = all.length - MAX_SUGGESTIONS;
  const kept = all.filter((place) => extra <= 0 || ids.includes(place.id) || findOnTrip(trip, place) || extra-- <= 0);
  return { trip: { ...trip, suggestions: kept }, ids };
}
