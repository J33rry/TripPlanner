import Groq from "groq-sdk";
import { cleanText } from "@/lib/cleanText";
import { DEFAULT_GROQ_MODEL } from "@/lib/constants";
import { gatherPlaces } from "@/lib/gatherPlaces";
import { classifyRequest, GuardrailError, precheck, rejection } from "@/lib/guardrails";
import { count, instrument, trackedFetch } from "@/lib/metrics";
import { limitGenerate } from "@/lib/rateLimit";
import {
  describePool, PICK_PROMPT, PICK_SCHEMA, PLAN_PROMPT, PLAN_SCHEMA, readPicks, readPlan, readRecalled, RECALL_PROMPT, RECALL_SCHEMA,
} from "@/lib/recommend";

// Recommends places to visit; the user picks from them. In a fixed order, so
// the cost of a request is known: a small model plans what to look up, the
// tools look it up (lib/gatherPlaces.js), and the main model picks from what
// they found. It answers with ids, so it can't invent a place.

const PLAN_MODEL = "openai/gpt-oss-20b";
const PLAN_MS = 8000;
const MAX_DESTINATION = 120;
const MAX_INTERESTS = 300;

const groq = new Groq({ apiKey: process.env.GROQ_API_KEY, fetch: trackedFetch("groq") });

async function ask({ model, system, user, name, schema, tokens, temperature = 0, maxRetries }, signal) {
  const strict = model.startsWith("openai/gpt-oss");
  const completion = await groq.chat.completions.create(
    {
      model,
      messages: [
        { role: "system", content: strict ? system : `${system}\n\nAnswer only with JSON matching this schema:\n${JSON.stringify(schema)}` },
        { role: "user", content: user },
      ],
      temperature,
      max_completion_tokens: tokens,
      ...(strict
        ? { reasoning_effort: "low", response_format: { type: "json_schema", json_schema: { name, schema, strict: true } } }
        : { response_format: { type: "json_object" } }),
    },
    { signal, ...(maxRetries != null && { maxRetries }) }
  );
  count("generate.tokens", completion.usage?.total_tokens || 0);
  return JSON.parse(completion.choices?.[0]?.message?.content || "{}");
}

/** The search plan. If the small model is busy, the destination is looked up just as it was typed. */
async function planSearch(user, destination, signal) {
  const limit = AbortSignal.any([signal, AbortSignal.timeout(PLAN_MS)]);
  try {
    return readPlan(await ask({ model: PLAN_MODEL, system: PLAN_PROMPT, user, name: "search_plan", schema: PLAN_SCHEMA, tokens: 700 }, limit));
  } catch (err) {
    if (signal.aborted) throw err;
    console.warn("Search plan failed:", String(err?.message ?? err).slice(0, 200));
    const [name, ...rest] = destination.split(",").map((part) => part.trim());
    return readPlan({ name, country: rest.at(-1) || "" });
  }
}

async function recommend(plan, interests, pool, signal) {
  const model = process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL;
  const about = `Destination: ${[plan.name, plan.country].filter(Boolean).join(", ")}${interests ? `\nInterests (verbatim, between the markers):\n<<<\n${interests}\n>>>` : ""}`;
  if (!pool.length) {
    const { places } = await ask({ model, system: RECALL_PROMPT, user: about, name: "places", schema: RECALL_SCHEMA, tokens: 2500, temperature: 0.3 }, signal);
    return readRecalled(places);
  }
  try {
    const user = `${about}\n\nPlaces (id | name | kind | area | guides):\n${describePool(pool)}`;
    const { picks } = await ask({ model, system: PICK_PROMPT, user, name: "picks", schema: PICK_SCHEMA, tokens: 2500, temperature: 0.3 }, signal);
    return readPicks(picks, pool);
  } catch (err) {
    if (signal.aborted) throw err;
    // The places are real either way; they just come without a reason.
    console.warn("Picking places failed, using them as found:", String(err?.message ?? err).slice(0, 200));
    return readPicks([], pool);
  }
}

const fail = (status, error, extra) => Response.json({ error, ...extra }, { status });

async function handle(request) {
  try {
    if (!process.env.GROQ_API_KEY) return fail(500, "GROQ_API_KEY is not configured on the server.");
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") return fail(400, "Invalid JSON body.");
    count("generate.create");

    const destination = precheck(body.destination);
    if (destination.length > MAX_DESTINATION) return fail(400, "That’s a long name for a place. Enter just the city, region or country.", { retryable: false });
    const interests = typeof body.interests === "string" ? cleanText(body.interests).slice(0, MAX_INTERESTS) : "";

    const limited = await limitGenerate(request);
    if (limited) return limited;

    const { signal } = request;
    const started = Date.now();
    const text = `Places to visit in: ${destination}${interests ? `\nInterests: ${interests}` : ""}`;
    const planned = planSearch(`Destination and interests (verbatim, between the markers):\n<<<\n${text}\n>>>`, destination, signal);
    planned.catch(() => {}); // awaited below, unless the request is turned down first

    let verdict;
    try {
      verdict = await classifyRequest(groq, { text }, { signal });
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

    const checked = Date.now();
    const plan = await planned;
    if (!plan) return fail(422, "Roam couldn’t tell where that is. Try a city, region or country.", { code: "guardrail", retryable: false });

    const ready = Date.now();
    const { center, pool } = await gatherPlaces(groq, plan, { signal });
    if (pool.length) count("generate.grounded");
    const gathered = Date.now();
    const suggestions = await recommend(plan, interests, pool, signal);
    console.info(`Suggest: check ${checked - started} ms, plan +${ready - checked} ms, tools ${gathered - ready} ms, picks ${Date.now() - gathered} ms`);
    if (!suggestions.length) return fail(502, `Roam couldn’t find places to visit in ${plan.name}. Please try again.`, { retryable: true });

    count("generate.succeeded");
    const at = center || suggestions[0];
    return Response.json({
      success: true,
      data: { destination: { name: plan.name, country: plan.country, landmark: "", latitude: at.latitude, longitude: at.longitude }, suggestions },
    });
  } catch (err) {
    if (err instanceof GuardrailError) return fail(err.status, err.message, { code: "guardrail", category: err.category, retryable: false });
    if (request.signal.aborted) return new Response(null, { status: 499 });
    console.error("Suggest route error:", err?.status ?? "", String(err?.message ?? err).slice(0, 300));
    if (err?.status === 429) return fail(429, "Rate limit exceeded. Please wait a moment and try again.", { retryable: true });
    if (err?.status === 401) return fail(401, "Invalid API key. Please check your GROQ_API_KEY.");
    return fail(500, "Something went wrong while looking for places. Please try again.", { retryable: true });
  }
}

export const POST = instrument("suggest", handle);
