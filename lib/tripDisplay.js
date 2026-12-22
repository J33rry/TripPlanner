import { destinationsOf, hasDays, joinNames } from "./places.js";

export const placeTitle = (trip) => trip?.destination?.landmark || trip?.destination?.name || "";

export function destinationLabel(trip) {
  const places = destinationsOf(trip);
  if (places.length > 1) return joinNames(places.map((place) => place.name));
  const { name, country } = places[0] || {};
  if (!name) return trip?.tripTitle || "";
  return country && country !== name ? `${name}, ${country}` : name;
}

const counted = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** "8 places", or "5 days" for a trip that's split into days. */
export const tripSize = (trip) =>
  hasDays(trip) ? counted(trip?.stops?.length || 0, "day") : counted(trip.stops.flatMap((stop) => stop.activities).length, "place");

export function savedMeta(saved) {
  const date = new Date(saved.savedAt).toLocaleDateString(undefined, { month: "short", year: "numeric" });
  return `${date} · ${tripSize(saved.data)}`;
}
