// Turns what the tools found (Google Places and travel guides) into one list:
// the same place from two sources becomes one entry that credits both, and
// places more sources agree on come first.
import { distanceKm } from "./geo.js";

const SAME_PLACE_KM = 3; // sources mark big places (a fort, a beach) at different corners
const SAME_SPOT_KM = 0.3;
const FILLER = new Set(["the", "of", "and", "de", "da", "do", "la", "le", "el", "a", "an", "at", "in", "on", "to", "sri", "shri", "st"]);
// Words for what a place is. Two names that only share the rest may still be two places.
const KIND_WORDS = new Set([
  "temple", "mandir", "shrine", "fort", "palace", "castle", "museum", "gallery", "beach", "park", "garden", "gardens", "church", "cathedral",
  "basilica", "mosque", "masjid", "monastery", "gompa", "lake", "river", "fall", "falls", "waterfall", "waterfalls", "hill", "hills", "mountain", "valley", "pass",
  "view", "viewpoint", "point", "market", "bazaar", "bridge", "tower", "island", "sanctuary", "zoo", "square", "gate", "caves", "cave", "trek", "trail", "village",
]);

export const plainName = (value) =>
  String(value ?? "")
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/['’`]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const hasPoint = (place) =>
  Number.isFinite(place?.latitude) && Number.isFinite(place?.longitude) &&
  Math.abs(place.latitude) <= 90 && Math.abs(place.longitude) <= 180 && !(place.latitude === 0 && place.longitude === 0);

function wordsOf(name, townWords) {
  const words = plainName(name).split(" ").filter((word) => word && !FILLER.has(word));
  return { kinds: words.filter((word) => KIND_WORDS.has(word)), own: words.filter((word) => !KIND_WORDS.has(word) && !townWords.has(word)) };
}

/** Whether two entries are the same place. `towns` are the names being searched, which say nothing about which place in them. */
export function samePlace(a, b, towns = []) {
  const km = hasPoint(a) && hasPoint(b) ? distanceKm(a, b) : null;
  if (km != null && km > SAME_PLACE_KM) return false;
  if (plainName(a.name) === plainName(b.name)) return true;
  const townWords = new Set(towns.flatMap((town) => plainName(town).split(" ")));
  const [first, second] = [wordsOf(a.name, townWords), wordsOf(b.name, townWords)];
  // "Amer Fort" (in Amer) and "Amber Fort" on one spot are the same fort.
  if (!first.own.length || !second.own.length) return km != null && km <= SAME_SPOT_KM && first.kinds.some((word) => second.kinds.includes(word));
  const [few, many] = first.own.length <= second.own.length ? [first.own, second.own] : [second.own, first.own];
  if (!few.every((word) => many.includes(word)) || !few.some((word) => word.length > 3)) return false;
  // "Naggar Castle" and "Naggar Waterfall": only the same place when they're on the same spot.
  const clash = first.kinds.length && second.kinds.length && !first.kinds.some((word) => second.kinds.includes(word));
  return !clash || (km != null && km <= SAME_SPOT_KM);
}

const STAY_WORDS = new Set(["hotel", "hotels", "inn", "resort", "resorts", "hostel", "lodge", "villa", "homestay", "guest", "house", "suites", "rooms", "stay", "spa", "by"]);

/** Whether a search for a hotel found that hotel: map searches answer with something even when there's no such place. */
export function isSameStay(asked, found, towns = []) {
  const townWords = new Set(towns.flatMap((town) => plainName(town).split(" ")));
  const words = (name) => plainName(name).split(" ").filter((word) => word.length > 2 && !FILLER.has(word) && !STAY_WORDS.has(word) && !townWords.has(word));
  const wanted = words(asked);
  const got = words(found);
  // Nothing but "Hotel Jaipur" to go on: the whole name has to match.
  if (!wanted.length || !got.length) return plainName(asked) === plainName(found);
  const shared = got.filter((word) => wanted.includes(word)).length;
  return shared >= Math.min(wanted.length, got.length) / 2;
}

const joinSources = (a, b) => [...a, ...b.filter((source) => !a.some(({ name }) => name === source.name))];

/**
 * `lists` are arrays of { name, kind, type, latitude?, longitude?, sources },
 * each best first. Returns one array, best first; entries no source gave a
 * position for have none.
 */
export function mergePlaces(lists, { towns = [] } = {}) {
  const merged = [];
  for (const list of lists) {
    list.forEach((place, rank) => {
      const known = merged.find((entry) => samePlace(entry, place, towns));
      if (!known) return merged.push({ ...place, rank });
      known.sources = joinSources(known.sources, place.sources);
      known.rank = Math.min(known.rank, rank);
      if (!hasPoint(known) && hasPoint(place)) Object.assign(known, { latitude: place.latitude, longitude: place.longitude });
      known.placeId ??= place.placeId;
      known.kind ||= place.kind;
    });
  }
  return merged.sort((a, b) => b.sources.length - a.sources.length || a.rank - b.rank).map(({ rank: _rank, ...place }) => place);
}
