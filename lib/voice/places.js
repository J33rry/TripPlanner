import { bookingsOf } from "../bookings.js";
import { distanceKm } from "../geo.js";
import { plainName } from "../mergePlaces.js";
import { addPlace, findOnTrip, nearbyAnchors, suggestionsOf } from "../places.js";
import { findDay } from "./tripEdits.js";
import { VoiceError } from "./tools.js";

// Places by name, for the assistant: which suggestion, trip stop or hotel the
// user means. A name is never guessed at: an unclear one is an error to ask about.

const MAX_NAMED = 12;
const listed = (places) => places.slice(0, MAX_NAMED).map(({ name }) => name).join(", ");

/** The entry the user means: its exact name, else the only one that has all their words. Null if none does. */
function named(entries, wanted) {
  const name = plainName(wanted);
  const exact = entries.find((entry) => plainName(entry.name) === name);
  if (exact || !name) return exact ?? null;
  const words = name.split(" ").filter((word) => word !== "the");
  const close = entries.filter((entry) => {
    const own = plainName(entry.name).split(" ");
    return words.length > 0 && words.every((word) => own.includes(word));
  });
  if (close.length > 1) throw new VoiceError(`“${wanted}” could be ${listed(close)}. Ask which one.`);
  return close[0] ?? null;
}

const unique = (entries) => {
  const seen = new Set();
  return entries.filter(({ name }) => !seen.has(plainName(name)) && seen.add(plainName(name)));
};

/**
 * Adds suggested places, or ones just found nearby, by name. `nearby` is
 * { places, nearId }: the latest look around, and the stop it was around.
 */
export function addPlacesByName(trip, { places, day }, nearby = { places: [] }) {
  const known = unique([...suggestionsOf(trip), ...nearby.places]);
  if (!known.length) throw new VoiceError("There are no suggestions on this trip to add from. Use trip_find_places to find places first.");
  const stopId = day === undefined ? undefined : findDay(trip, day).id;
  const found = places.map((name) => [name, named(known, name)]);
  const missing = found.filter(([, place]) => !place).map(([name]) => name);
  const fresh = unique(found.flatMap(([, place]) => (place && !findOnTrip(trip, place) ? [place] : [])));

  if (!fresh.length) {
    if (!missing.length) throw new VoiceError("That’s already on the trip.");
    const left = known.filter((place) => !findOnTrip(trip, place));
    throw new VoiceError(`Not in the suggestions: ${missing.join(", ")}. ${left.length ? `Ones that can be added: ${listed(left)}.` : ""} For somewhere else, try trip_find_places.`);
  }
  const next = fresh.reduce((current, place) => addPlace(current, place, { stopId, nearId: nearby.places.includes(place) ? nearby.nearId : undefined }), trip);
  return { trip: next, note: `Added ${fresh.map(({ name }) => name).join(", ")}`, missing };
}

/** The place or hotel to look around: one on the trip, or a suggestion that isn't on it yet. */
export function anchorNamed(trip, wanted) {
  const onTrip = nearbyAnchors(trip);
  const hotels = new Set(bookingsOf(trip).filter(({ kind }) => kind === "hotel").map(({ id }) => id));
  const titles = trip.stops.flatMap((stop) => stop.activities).flatMap(({ id, title }) => {
    const anchor = onTrip.find(({ activityId }) => activityId === id);
    return anchor && title ? [{ name: title, anchor }] : [];
  });
  const entries = unique([...onTrip.map((anchor) => ({ name: anchor.name, anchor })), ...titles, ...suggestionsOf(trip).map(({ id, name, latitude, longitude }) => ({ name, anchor: { id, name, latitude, longitude } }))]);
  const match = named(entries, wanted);
  if (match) return match.anchor;
  // "My hotel", when there's only one it could be.
  if (/\b(hotel|stay|room|airbnb)\b/i.test(wanted)) {
    const booked = onTrip.filter(({ id }) => hotels.has(id));
    if (booked.length === 1) return booked[0];
  }
  throw new VoiceError(entries.length ? `“${wanted}” isn’t on this trip or in its suggestions. Places to look around: ${listed(entries)}.` : "There’s nothing on this trip to look around yet.");
}

/** What a look around found, short enough to talk about. */
export function describeNearby(trip, { center, sights, food }, kind) {
  const list = (places) =>
    places
      .filter((place) => !findOnTrip(trip, place))
      .slice(0, 6)
      .map((place) => ({ name: place.name, kind: place.kind || undefined, km_away: Math.round(distanceKm(center, place) * 10) / 10 }));
  return { ...(kind !== "eat" && { see_and_do: list(sights) }), ...(kind !== "see_and_do" && { eat: list(food) }) };
}
