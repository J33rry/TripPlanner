import { cleanText } from "@/lib/cleanText";
import { SIGHT_TYPES } from "@/lib/gatherPlaces";
import { distanceKm } from "@/lib/geo";
import { findPlace, hasPlacesKey, nearbyPlaces } from "@/lib/googlePlaces";
import { hasFreeQuota } from "@/lib/googleQuota";
import { hasPoint, isSameStay } from "@/lib/mergePlaces";
import { instrument } from "@/lib/metrics";
import { limitByAddress } from "@/lib/rateLimit";
import { FOOD_TYPES, fromGoogle, isFood, isSight } from "@/lib/recommend";

// What's within a short walk or ride of a place on the trip: sights, and places
// to eat. Google Maps only, no AI. A saved hotel has no position, so it can be
// asked for by name instead.

const RADIUS_KM = 2;
const MAX_EACH = 10;
const MAX_NAME = 120;
const MAX_TOWNS = 5;
const MAX_FROM_TRIP_KM = 150; // a hotel further from the destination than this is another one of the same name
const TIMEOUT_MS = 10_000;

const fail = (status, error, extra) => Response.json({ error, ...extra }, { status });
const point = (value) => (hasPoint(value) ? { latitude: value.latitude, longitude: value.longitude } : null);

async function handle(request) {
  const body = await request.json().catch(() => null);
  const at = point(body);
  const name = typeof body?.name === "string" ? cleanText(body.name).slice(0, MAX_NAME) : "";
  // Where the trip goes, as a hotel could be in any of them.
  const towns = (Array.isArray(body?.towns) ? body.towns : []).slice(0, MAX_TOWNS).map((town) => ({ name: typeof town?.name === "string" ? cleanText(town.name).slice(0, MAX_NAME) : "", at: point(town) }));
  if (!at && !name) return fail(400, "Choose a place to look around.");

  const limited = await limitByAddress(request, "nearby", { message: "You’ve looked around a lot of places." });
  if (limited) return limited;
  if (!hasPlacesKey()) return fail(503, "Looking around needs Google Maps, which isn’t set up for this Roam.");
  if (!(await hasFreeQuota("places_nearby", ...(at ? [] : ["places_text"])))) return fail(503, "Roam has used up its map searches for this month.");

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)]);
  try {
    let center = at;
    if (!center) {
      for (const town of towns.length ? towns : [{ name: "", at: null }]) {
        const hit = await findPlace([name, town.name].filter(Boolean).join(", "), { signal });
        if (!hit || !isSameStay(name, hit.name, [town.name]) || (town.at && distanceKm(hit, town.at) > MAX_FROM_TRIP_KM)) continue;
        center = point(hit);
        break;
      }
      if (!center) return fail(404, `Google Maps couldn’t find “${name}”.`);
    }
    const [sights, food] = await Promise.all([
      nearbyPlaces(center, RADIUS_KM, SIGHT_TYPES, { signal }),
      nearbyPlaces(center, RADIUS_KM, FOOD_TYPES, { signal }),
    ]);
    const list = (places, keep, type) => places.filter(keep).slice(0, MAX_EACH).map((place) => ({ ...fromGoogle(place), id: place.id.slice(0, 40), ...(type && { type }) }));
    return Response.json({ center, sights: list(sights, isSight), food: list(food, isFood, "food") });
  } catch (err) {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("Nearby route error:", String(err?.message ?? err).slice(0, 300));
    return fail(502, "Couldn’t look around there just now. Please try again.");
  }
}

export const POST = instrument("nearby", handle);
