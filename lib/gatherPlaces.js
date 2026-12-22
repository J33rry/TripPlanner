import "server-only";
import { distanceKm } from "./geo";
import { findPlace, hasPlacesKey, nearbyPlaces, searchPlaces } from "./googlePlaces";
import { hasFreeQuota } from "./googleQuota";
import { hasPoint, mergePlaces, samePlace } from "./mergePlaces";
import { fromGoogle, isSight, MAX_POOL } from "./recommend";
import { isElsewhere, isTooBroad, isTownItself, MAX_AREA_KM, searchRadius, townOf } from "./towns";
import { webGuidePlaces, webGuidesEnabled, wikivoyagePlaces } from "./travelGuides";

// Runs the tools that find places for a trip: Google Places, Wikivoyage and one
// other travel guide. Each is best effort, so a slow or broken one costs its own
// results and nothing else.

const TOOLS_MS = 13_000;
const MAX_LOOKUPS = 6; // places a guide names without saying where they are

// Google "Table A" types, valid as Nearby Search filters.
export const SIGHT_TYPES = [
  "tourist_attraction", "museum", "art_gallery", "historical_place", "observation_deck",
  "church", "hindu_temple", "mosque", "amusement_park", "zoo", "aquarium",
  "park", "national_park", "botanical_garden", "garden", "beach", "hiking_area",
];

const googleReady = async (...skus) => process.env.PLACE_GROUNDING !== "off" && hasPlacesKey() && (await hasFreeQuota(...skus));

/** Google's own position and size for each town; ones it can't find, or that are whole countries, are left out. */
async function locate(towns, signal) {
  const found = await Promise.all(towns.map((town) => findPlace([town.name, town.country].filter(Boolean).join(", "), { signal })));
  return found.flatMap((hit, index) =>
    hasPoint(hit) && !isTooBroad(towns[index], hit.radiusKm)
      ? [{ name: towns[index].name, latitude: hit.latitude, longitude: hit.longitude, radiusKm: searchRadius(hit.radiusKm) }]
      : []
  );
}

/** One list from several, each contributing in turn. */
const interleave = (lists) => {
  const all = [];
  for (let i = 0; lists.some((list) => i < list.length); i++) for (const list of lists) if (list[i]) all.push(list[i]);
  return all;
};

const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** `webGuide` also searches the web for one more guide, which costs far more than the rest;
 * `famous` asks Google for the best-known sights instead.
 * Returns { center, pool }: where the destination is (or null) and the places found there, best first, all with positions. */
export async function gatherPlaces(groq, plan, { signal, webGuide = true, famous = false } = {}) {
  const started = Date.now();
  const limit = AbortSignal.any([signal, AbortSignal.timeout(TOOLS_MS)].filter(Boolean));
  const notes = [];
  /** A tool's results, or an empty list if it fails; only the user cancelling stops everything. */
  const attempt = async (name, run) => {
    try {
      const places = await run();
      notes.push(`${name} ${places.length}`);
      return places;
    } catch (err) {
      if (signal?.aborted) throw err;
      notes.push(`${name} failed (${String(err?.message ?? err).slice(0, 120)})`);
      return [];
    }
  };

  const towns = plan.towns;
  const searches = [...(famous ? [`top tourist attractions in ${plan.name}`] : []), ...plan.searches];
  const names = [plan.name, plan.country, ...towns.map((town) => town.name)];
  const useGoogle = await googleReady("places_text", "places_nearby");
  const areasFound = useGoogle ? attempt("towns", () => locate(towns, limit)) : Promise.resolve([]);

  const [areas, nearby, searched, wiki, web] = await Promise.all([
    areasFound,
    areasFound.then((areas) =>
      Promise.all(areas.map((area) => attempt(`google ${area.name}`, async () => (await nearbyPlaces(area, area.radiusKm, SIGHT_TYPES, { signal: limit })).filter(isSight).map((place) => fromGoogle(place)))))
    ),
    areasFound.then((areas) =>
      areas.length
        ? Promise.all(searches.map((query) => attempt(`“${query}”`, async () => (await searchPlaces(query, { center: areas[0], radiusKm: 50, limit: 15, signal: limit })).filter(isSight).map((place) => fromGoogle(place)))))
        : []
    ),
    Promise.all(towns.map((town) => attempt(`wikivoyage ${town.name}`, () => wikivoyagePlaces(town.name, { signal: limit })))),
    webGuide && webGuidesEnabled() ? attempt("web guide", () => webGuidePlaces(groq, plan, { signal: limit })) : [],
  ]);

  const merged = mergePlaces([interleave(nearby), interleave(wiki.filter((places) => !isElsewhere(places, areas))), web, interleave(searched)], { towns: names });

  // Places a guide only names: Google says where they are, or they're dropped.
  const unplaced = merged.filter((place) => !hasPoint(place));
  if (useGoogle && areas.length) {
    await Promise.all(
      [...unplaced].sort((a, b) => b.sources.length - a.sources.length).slice(0, MAX_LOOKUPS).map((place) =>
        attempt(`lookup “${place.name}”`, async () => {
          const [hit] = await searchPlaces(`${place.name}, ${plan.name}`, { center: areas[0], radiusKm: 50, limit: 1, signal: limit });
          const near = hit && areas.some((area) => distanceKm(area, hit) <= MAX_AREA_KM);
          if (!near || !isSight(hit) || !samePlace(place, hit, names)) return [];
          const { sources, kind, latitude, longitude } = fromGoogle(hit);
          Object.assign(place, { latitude, longitude, kind: place.kind || kind, sources: [...place.sources, ...sources] });
          return [place];
        })
      )
    );
  }

  // A looked-up place can turn out to be one already listed under another name.
  const centre = areas[0];
  const pool = mergePlaces([merged.filter(hasPoint)], { towns: names })
    .filter((place) => !areas.length || areas.some((area) => distanceKm(area, place) <= MAX_AREA_KM))
    .filter((place) => !isTownItself(place, names))
    .map((place) => ({ ...place, area: townOf(place, areas) }))
    .slice(0, MAX_POOL);
  console.info(`Places for ${plan.name}: ${pool.length} in ${Date.now() - started} ms (${notes.join(", ")})`);
  const center = centre
    ? { latitude: centre.latitude, longitude: centre.longitude }
    : pool.length
      ? { latitude: middle(pool.map((place) => place.latitude)), longitude: middle(pool.map((place) => place.longitude)) }
      : null;
  return { center, pool };
}
