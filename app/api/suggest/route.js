import { cleanText } from "@/lib/cleanText";
import { findPlaces } from "@/lib/findPlaces";
import { askChoice, askJson, hasAi, mainModel, SMALL_MODEL } from "@/lib/askAi";
import { classifyRequest, GuardrailError, precheck, rejection } from "@/lib/guardrails";
import { count, instrument } from "@/lib/metrics";
import { limitPlanning } from "@/lib/rateLimit";
import { MAX_DESTINATIONS, plainPlan, PLAN_PROMPT, PLAN_SCHEMA, readPlans } from "@/lib/recommend";

// Recommends places to visit in one or more destinations; the user picks from
// them. In a fixed order, so the cost of a request is known: one AI call plans
// what to look up, then lib/findPlaces.js looks it up and picks from it.

const PLAN_MS = 12_000;
const MAX_DESTINATION = 120;
const MAX_INTERESTS = 300;

/** The search plans. If the models are busy, the destinations are looked up just as they were typed. */
async function planSearch(text, typed, signal) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(PLAN_MS)]);
  try {
    const { destinations } = await askJson([SMALL_MODEL, mainModel()], {
      system: PLAN_PROMPT, user: `Destinations and interests (verbatim, between the markers):\n<<<\n${text}\n>>>`, name: "search_plan", schema: PLAN_SCHEMA, tokens: 700 + 250 * typed.length,
    }, { signal: limit });
    // One entry per destination, in order, so an empty one says which wasn't understood.
    const missed = destinations?.length === typed.length ? typed.filter((_, index) => !destinations[index]?.name?.trim()) : [];
    return { plans: readPlans(destinations), missed };
  } catch (err) {
    if (signal.aborted) throw err;
    console.warn("Search plan failed:", String(err?.message ?? err).slice(0, 200));
    return { plans: readPlans(typed.map(plainPlan)), missed: [] };
  }
}

const fail = (status, error, extra) => Response.json({ error, ...extra }, { status });

async function handle(request) {
  try {
    if (!hasAi()) return fail(500, "Set GEMINI_API_KEY or GROQ_API_KEY on the server.");
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return fail(400, "Invalid JSON body.");
    count("generate.create");

    if (!Array.isArray(body.destinations) || !body.destinations.length) throw new GuardrailError("empty", "Enter where you’d like to go.", 400);
    if (body.destinations.length > MAX_DESTINATIONS) return fail(400, `Roam can look up ${MAX_DESTINATIONS} destinations at a time.`, { retryable: false });
    const typed = body.destinations.map(precheck);
    if (typed.some((name) => name.length > MAX_DESTINATION)) return fail(400, "That’s a long name for a place. Enter just the city, region or country.", { retryable: false });
    const interests = typeof body.interests === "string" ? cleanText(body.interests).slice(0, MAX_INTERESTS) : "";

    const limited = await limitPlanning(request, "generate");
    if (limited) return limited;

    const { signal } = request;
    const started = Date.now();
    const text = `Places to visit in: ${typed.join("; ")}${interests ? `\nInterests: ${interests}` : ""}`;
    const planned = planSearch(text, typed, signal);
    planned.catch(() => {}); // awaited below, unless the request is turned down first

    let verdict;
    try {
      verdict = await classifyRequest(askChoice, { text }, { signal });
    } catch (err) {
      if (err?.status === 429 || signal.aborted) throw err;
      console.error("Guardrail check failed:", err?.status ?? "", String(err?.message ?? err).slice(0, 200));
      return fail(503, "Roam couldn’t check your request just now. Please try again.", { retryable: true });
    }
    if (!verdict.allowed) {
      console.info(`Guardrail rejected (${verdict.category}): ${verdict.rationale.slice(0, 160)}`);
      count("generate.guardrail_rejected");
      throw rejection(verdict.category);
    }

    const { plans, missed } = await planned;
    if (!plans.length) return fail(422, "Roam couldn’t tell where that is. Try a city, region or country.", { code: "guardrail", retryable: false });

    const ready = Date.now();
    const found = await findPlaces(plans, { about: interests, webGuide: true, signal });
    if (found.grounded) count("generate.grounded");
    console.info(`Suggest: check and plan ${ready - started} ms, places +${Date.now() - ready} ms`);
    if (!found.places.length || !found.destinations.length) return fail(502, `Roam couldn’t find places to visit in ${plans[0].name}. Please try again.`, { retryable: true });

    count("generate.succeeded");
    return Response.json({ success: true, data: { destinations: found.destinations, suggestions: found.places, missed: [...missed, ...found.missed] } });
  } catch (err) {
    if (err instanceof GuardrailError) return fail(err.status, err.message, { code: "guardrail", category: err.category, retryable: false });
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("Suggest route error:", err?.status ?? "", String(err?.message ?? err).slice(0, 300));
    if (err?.status === 429) return fail(429, "Rate limit exceeded. Please wait a moment and try again.", { retryable: true });
    if (err?.status === 401) return fail(401, "Invalid API key. Please check the server’s AI keys.");
    return fail(500, "Something went wrong while looking for places. Please try again.", { retryable: true });
  }
}

export const POST = instrument("suggest", handle);
