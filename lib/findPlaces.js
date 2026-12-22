import "server-only";
import { gatherPlaces } from "./gatherPlaces";
import { askJson, groq, mainModel, SMALL_MODEL } from "./askAi";
import { samePlace } from "./mergePlaces";
import {
  describePool, fitPools, MAX_POOL, maxPicks, pickPrompt, PICK_SCHEMA, readPicks, readRecalled, RECALL_PROMPT, RECALL_SCHEMA,
} from "./recommend";

const nameOf = (plan) => [plan.name, plan.country].filter(Boolean).join(", ");
const quoted = (label, text) => (text ? `\n${label} (verbatim, between the markers):\n<<<\n${text}\n>>>` : "");

/** What the model remembers of a place, for when neither Google nor a guide could be reached. */
async function recall(plan, about, signal) {
  try {
    const { places } = await askJson([mainModel(), SMALL_MODEL], {
      system: RECALL_PROMPT, user: `Destination: ${nameOf(plan)}${quoted("Interests", about)}`, name: "places", schema: RECALL_SCHEMA, tokens: 2500, temperature: 0.3,
    }, { signal });
    return readRecalled(places, plan.name);
  } catch (err) {
    if (signal.aborted) throw err;
    console.warn("Recalling places failed:", String(err?.message ?? err).slice(0, 200));
    return [];
  }
}

/**
 * Finds places for one or more planned destinations: the tools look them up,
 * then the main model picks from what they found. It answers with ids, so it
 * can't invent a place.
 *
 * `about` is what the traveller likes or, with `only`, what they asked for: then
 * places that don't fit are left out, and `message` is how they said it. `skip` are places they've already seen.
 * Resolves to { places, destinations, intro, missed }, where `missed` names
 * destinations nothing was found for.
 */
export async function findPlaces(plans, { about = "", only = false, message = "", skip = [], webGuide = false, signal }) {
  const names = plans.map((plan) => plan.name);
  const guide = webGuide && groq !== null && plans.length === 1;
  const gathered = await Promise.all(
    plans.map(async (plan) => {
      const { center, pool } = await gatherPlaces(groq, plan, { signal, webGuide: guide, famous: !guide });
      const fresh = pool.filter((place) => !skip.some((seen) => samePlace(seen, place, names)));
      return { plan, center, known: pool.length > 0, pool: fresh.map((place) => ({ ...place, dest: plan.name })) };
    })
  );
  const pool = fitPools(gathered.map((entry) => entry.pool), MAX_POOL);

  let picked = { places: [], intro: "" };
  if (pool.length) {
    const max = only ? 12 : maxPicks(plans.length);
    try {
      const answer = await askJson([mainModel(), SMALL_MODEL], {
        system: pickPrompt({ max, several: plans.length > 1, only }),
        user: `${plans.length > 1 ? "Destinations" : "Destination"}: ${plans.map(nameOf).join("; ")}${quoted(only ? "What they asked for" : "Interests", about)}${quoted("Their message", message)}\n\nPlaces (id | name | kind | area | guides):\n${describePool(pool, plans.length > 1)}`,
        name: "picks", schema: PICK_SCHEMA, tokens: 600 + 55 * max, temperature: 0.3,
      }, { signal });
      picked = readPicks(answer, pool, { max, only });
    } catch (err) {
      if (signal.aborted) throw err;
      // The places are real either way; they just come without a reason, and in no better order.
      console.warn("Picking places failed, using them as found:", String(err?.message ?? err).slice(0, 200));
      picked = readPicks(null, pool, { max });
    }
  }
  // Recalled places come without a source, so only when there was nothing at all to go on.
  const unknown = gathered.filter((entry) => !entry.known);
  const recalled = (await Promise.all(unknown.map(({ plan }) => recall(plan, about, signal)))).flat();
  // Grouped in the order the destinations were given, best first in each.
  const all = [...picked.places, ...recalled];
  const places = names.flatMap((name) => all.filter((place) => place.dest === name)).map((place, index) => ({ ...place, id: `s${index + 1}` }));

  const destinations = gathered.flatMap(({ plan, center }) => {
    const at = center || places.find((place) => place.dest === plan.name);
    return at ? [{ name: plan.name, country: plan.country, landmark: "", latitude: at.latitude, longitude: at.longitude }] : [];
  });
  return {
    places,
    destinations,
    grounded: pool.length > 0,
    intro: picked.intro,
    missed: names.filter((name) => !destinations.some((destination) => destination.name === name)),
  };
}
