// Sorting out the towns searched for a trip from the places found in them.
import { distanceKm } from "./geo.js";
import { hasPoint, plainName } from "./mergePlaces.js";

export const MAX_AREA_KM = 150; // places further than this from every town aren't part of the trip
const DEFAULT_RADIUS_KM = 15;
const MIN_RADIUS_KM = 6;
const MAX_RADIUS_KM = 30;
const APART_KM = 20; // closer than this, saying which one a place is in would often be wrong

/** Whether a "town" is really the whole country. Size alone can't say: Tokyo's includes islands 1,000 km away. */
export const isTooBroad = (town, radiusKm) => radiusKm > MAX_AREA_KM && plainName(town.name) === plainName(town.country);

/** How far around a town's centre to look. */
export const searchRadius = (radiusKm) => (radiusKm && radiusKm <= MAX_AREA_KM ? Math.min(MAX_RADIUS_KM, Math.max(MIN_RADIUS_KM, radiusKm)) : DEFAULT_RADIUS_KM);

/** Whether a guide's page is about a town of the same name somewhere else (there's an Amer in Spain too). */
export function isElsewhere(places, areas) {
  const placed = places.filter(hasPoint);
  if (!areas.length || !placed.length) return false;
  return placed.filter((place) => areas.every((area) => distanceKm(area, place) > MAX_AREA_KM)).length > placed.length / 2;
}

/** Whether an entry is one of the searched towns itself. A waterfall that was searched as a "town" has a kind, so it stays. */
export const isTownItself = (place, names) => !place.kind && names.some((name) => plainName(name) === plainName(place.name));

/** The town a place is in, or "" when it's in none of them, there's only one, or they're too close together to say. */
export function townOf(place, areas) {
  const apart = areas.length > 1 && areas.every((a, index) => areas.slice(index + 1).every((b) => distanceKm(a, b) >= APART_KM));
  if (!apart) return "";
  const town = [...areas].sort((a, b) => distanceKm(a, place) - distanceKm(b, place))[0];
  return distanceKm(town, place) > APART_KM || plainName(place.name).includes(plainName(town.name)) ? "" : town.name;
}
