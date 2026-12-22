import { CHAT_PROMPT, CHAT_SCHEMA, describeChat, MAX_MESSAGE, readAnswer, readChat } from "@/lib/chat";
import { findPlaces } from "@/lib/findPlaces";
import { askChoice, askJson, hasAi, mainModel, SMALL_MODEL } from "@/lib/askAi";
import { chatRefusal, classifyChat } from "@/lib/guardrails";
import { count, instrument } from "@/lib/metrics";
import { limitPlanning } from "@/lib/rateLimit";

// The chat beside a trip. One model call works out what the traveller wants;
// if that's places, lib/findPlaces.js looks them up, as for a new trip. So a
// message costs one call, or two when it finds places, never an open-ended loop.
// The answer says what to show, add or remove, and the page does it.

const fail = (status, error, extra) => Response.json({ error, ...extra }, { status });

/** What to say about the places found: the model's own line, or a plain one that's sure to be true. */
function foundReply(found, title, asked) {
  const where = asked.map((plan) => plan.name).join(" and ");
  if (!found.places.length) return `I couldn’t find anything like that in ${where}. Try another theme or place.`;
  const missed = found.missed.length ? ` I found nothing in ${found.missed.join(" or ")}.` : "";
  const n = found.places.length;
  return `${found.intro || `Here ${n === 1 ? "is a place" : `are ${n} places`} for “${title}”.`}${missed}`;
}

async function handle(request) {
  const { signal } = request;
  try {
    if (!hasAi()) return fail(500, "Set GEMINI_API_KEY or GROQ_API_KEY on the server.");
    const chat = readChat(await request.json().catch(() => null));
    if (!chat.message) return fail(400, "Type a message first.");
    if (chat.message.length > MAX_MESSAGE) return fail(400, `Please keep messages under ${MAX_MESSAGE} characters.`);
    count("chat.messages");

    const limited = await limitPlanning(request, "chat");
    if (limited) return limited;

    const started = Date.now();
    const answered = askJson([SMALL_MODEL, mainModel()], { system: CHAT_PROMPT, user: describeChat(chat), name: "chat", schema: CHAT_SCHEMA, tokens: 900, temperature: 0.2 }, { signal });
    answered.catch(() => {}); // awaited below, unless the message is turned down first

    const last = chat.history.findLast((entry) => entry.from === "roam")?.text;
    const verdict = await classifyChat(askChoice, { text: chat.message, last }, { signal });
    if (!verdict.allowed) {
      console.info(`Chat rejected (${verdict.category}): ${verdict.rationale.slice(0, 160)}`);
      count("chat.guardrail_rejected");
      return Response.json({ reply: chatRefusal(verdict.category), places: [], show: [], add: [], remove: [], near: null });
    }

    const { plans, about, onlyNew, ...answer } = readAnswer(await answered, chat.places);
    const thought = Date.now();
    if (!plans.length) {
      console.info(`Chat: answered in ${thought - started} ms`);
      return Response.json({ ...answer, reply: answer.reply || "Sorry, I didn’t get that. Could you say it another way?", places: [] });
    }

    const skip = onlyNew ? chat.places : [];
    const found = await findPlaces(plans, { about, only: Boolean(about), message: chat.message, skip, signal });
    const title = answer.title || `Places in ${plans.map((plan) => plan.name).join(" and ")}`;
    console.info(`Chat: understood in ${thought - started} ms, places +${Date.now() - thought} ms`);
    if (found.places.length) count("chat.found");
    return Response.json({ ...answer, title, reply: foundReply(found, title, plans), places: found.places, show: [], near: null });
  } catch (err) {
    if (signal.aborted) return new Response(null, { status: 499 });
    console.error("Chat route error:", err?.status ?? "", String(err?.message ?? err).slice(0, 300));
    if (err?.status === 429) return fail(429, "Roam is getting a lot of questions right now. Please try again in a minute.");
    return fail(500, "Something went wrong. Please try again.");
  }
}

export const POST = instrument("chat", handle);
