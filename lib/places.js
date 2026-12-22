// A trip built by picking places: one unsorted group of them, with no days.
// Trips from before that are split into days, and both kinds use `stops`.
import { z } from "zod";
import { bookingsOf } from "./bookings.js";
import { findsOf } from "./browse/handoff.js";
import { distanceKm } from "./geo.js";
import { hasPoint, plainName } from "./mergePlaces.js";

export const GROUP_ID = "day-1";
const SAME_KM = 0.5;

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
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  why: text(300),
  sources: z.array(z.object({ name: z.string().min(1).max(80), url: link }).nullable().catch(null)).catch([]).transform((list) => list.filter(Boolean).slice(0, 6)),
});

export const readPlace = (value) => placeSchema.safeParse(value).data ?? null;

/** What was recommended for the trip, without anything malformed: shared trips are other people's data. */
export const suggestionsOf = (trip) => (Array.isArray(trip?.suggestions) ? trip.suggestions.map(readPlace).filter(Boolean).slice(0, 40) : []);

/** Whether the trip is split into days, as older ones are. */
export const hasDays = (trip) => trip?.kind !== "places";

export function newPlacesTrip({ destination, suggestions, origin }) {
  return {
    kind: "places",
    tripTitle: `Trip to ${destination.name}`,
    summary: "",
    totalBudgetEstimate: "",
    origin: origin ? { name: origin } : null,
    destination,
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
