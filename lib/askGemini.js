import "server-only";
import { GoogleGenAI } from "@google/genai";
import { VOICE_MODEL } from "./browse/instructions";
import { readDecision } from "./decision";
import { count, trackedFetch } from "./metrics";

// Asks Gemini Live for JSON. It's a voice model that can't answer in text, so
// it answers by calling a function whose arguments are the JSON, and the chat
// is closed before it says anything. In return it has a far larger free
// allowance than the text models. lib/askAi.js turns to Groq when this fails.

const ANSWER_MS = 7000; // answers usually take 1 to 3 seconds
// The free plan allows about five chats at once, shared with the voice assistant.
const MAX_OPEN = 3;
const REST_MS = 30_000; // how long to leave it alone once the allowance is used up

let open = 0;
let restUntil = 0;
let client = null;

export const geminiEnabled = () => Boolean(process.env.GEMINI_API_KEY) && process.env.GEMINI_PLANNING !== "off";

/** Whether there's room to ask now. Nobody waits in line: Groq is quicker than that. */
export const geminiReady = () => geminiEnabled() && open < MAX_OPEN && Date.now() >= restUntil;

const ANSWER = "Give your answer only by calling the answer function, once, with every field filled in. Say nothing.";

/** Resolves to the arguments of the model's answer. `question` is as for askJson. */
export async function askGemini({ system, user, name, schema, temperature = 0 }, { signal } = {}) {
  client ??= new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion: "v1beta" } });
  open += 1;
  count("upstream.gemini.calls");
  let session = null;
  let timer = null;
  let stop = null;
  try {
    return await new Promise((resolve, reject) => {
      const fail = (reason) => reject(new Error(String(reason || "the chat closed").slice(0, 200)));
      stop = () => reject(signal.reason);
      signal?.throwIfAborted();
      signal?.addEventListener("abort", stop, { once: true });
      timer = setTimeout(() => fail("no answer in time"), ANSWER_MS);
      let settled = false;
      client.live
        .connect({
          model: process.env.GEMINI_LIVE_MODEL || VOICE_MODEL,
          config: {
            responseModalities: ["AUDIO"],
            temperature,
            systemInstruction: `${system}\n\n${ANSWER}`,
            tools: [{ functionDeclarations: [{ name: "answer", description: `Gives the answer (${name}).`, parametersJsonSchema: schema }] }],
          },
          callbacks: {
            onmessage: (message) => {
              count("generate.tokens", message.usageMetadata?.totalTokenCount || 0);
              const answer = message.toolCall?.functionCalls?.find((call) => call.name === "answer")?.args;
              if (answer) {
                const missing = schema.required.filter((key) => answer[key] === undefined);
                settled = true;
                if (missing.length) fail(`the answer had no ${missing.join(", ")}`);
                else resolve(answer);
              } else if (message.serverContent?.turnComplete) fail("it spoke instead of answering");
            },
            onerror: (event) => fail(event?.message),
            onclose: (event) => {
              if (!settled && /quota|resource|exhausted|limit/i.test(event?.reason || "")) restUntil = Date.now() + REST_MS;
              fail(event?.reason);
            },
          },
        })
        .then((opened) => {
          session = opened;
          if (timer === null) return opened.close(); // it opened after we'd given up
          opened.sendRealtimeInput({ text: user });
        })
        .catch((err) => fail(err?.message));
    });
  } catch (err) {
    if (!signal?.aborted) count("upstream.gemini.errors");
    throw err;
  } finally {
    clearTimeout(timer);
    timer = null;
    signal?.removeEventListener("abort", stop);
    session?.close();
    open -= 1;
  }
}

const DECISIONS_API = "https://generativelanguage.googleapis.com/v1beta/decisions";
const DECISION_MODEL = "gemini-decision-2";
const DECISION_MS = 3000; // it usually takes about a third of a second
const decisionFetch = trackedFetch("gemini");
let decisionRestUntil = 0;

export const decisionReady = () => geminiEnabled() && Date.now() >= decisionRestUntil;

/**
 * Has Gemini Decision pick one of `options` ({ name: what it means }), going by
 * the rules in `system`. It can't write, so a message can't talk it into
 * anything. Resolves to { category, rationale }; throws when it isn't sure.
 */
export async function askDecision({ system, user, options, blocked }, { signal } = {}) {
  const response = await decisionFetch(DECISIONS_API, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
    body: JSON.stringify({ model: DECISION_MODEL, input: user, questions: { category: { type: "choice", instructions: system, criteria: options } } }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(DECISION_MS)].filter(Boolean)),
  });
  if (response.status === 429) decisionRestUntil = Date.now() + REST_MS;
  const body = await response.json().catch(() => null);
  if (!response.ok && !body?.error) throw new Error(`Decision responded ${response.status}`);
  return readDecision(body, { blocked });
}
