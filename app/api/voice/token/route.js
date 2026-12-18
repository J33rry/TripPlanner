// Starts a voice chat: hands the browser a one-use Gemini Live token, so the
// real API key never leaves the server. The model, instructions and actions are
// locked into the token, so it's no use for anything but talking to Roam.
// The site gets the trip assistant; the Chrome extension gets the browsing one.
import { GoogleGenAI } from "@google/genai";
import { count, instrument } from "@/lib/metrics";
import { EXTENSION_ID } from "@/lib/browse/extension";
import { BROWSE_INSTRUCTIONS } from "@/lib/browse/instructions";
import { browseDeclarations } from "@/lib/browse/tools";
import { VOICE_INSTRUCTIONS, VOICE_MODEL } from "@/lib/voice/instructions";
import { functionDeclarations } from "@/lib/voice/tools";

const START_WITHIN_MS = 60 * 1000;
// A little longer than the browser lets a chat run (lib/voice/session.js).
const TOKEN_MS = 12 * 60 * 1000;

// Chats started per visitor, kept in memory for this server process: the free
// Gemini allowance is shared by everyone using the site.
const WINDOW_MS = 10 * 60 * 1000;
const MAX_STARTS = 10;
const MAX_VISITORS = 5000;
const starts = new Map();

function allowStart(visitor) {
  const now = Date.now();
  if (starts.size >= MAX_VISITORS) {
    for (const [key, entry] of starts) if (entry.resetAt < now) starts.delete(key);
  }
  const entry = starts.get(visitor);
  if (!entry || entry.resetAt < now) {
    starts.set(visitor, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  entry.count += 1;
  return entry.count <= MAX_STARTS;
}

const SITE_ASSISTANT = { systemInstruction: VOICE_INSTRUCTIONS, tools: [{ functionDeclarations }] };
const BROWSER_ASSISTANT = {
  systemInstruction: BROWSE_INSTRUCTIONS,
  tools: [{ functionDeclarations: browseDeclarations }],
  // Web pages are long: older ones are dropped, so they aren't paid for again on every turn.
  contextWindowCompression: { triggerTokens: "24000", slidingWindow: { targetTokens: "12000" } },
};

/** Who's asking, or null. Browsers send Origin on every POST, so another site can't spend the allowance from its own pages. */
function assistantFor(request) {
  const origin = request.headers.get("origin");
  if (origin === `chrome-extension://${EXTENSION_ID}`) return BROWSER_ASSISTANT;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  try {
    return new URL(origin).host === host ? SITE_ASSISTANT : null;
  } catch {
    return null;
  }
}

async function handle(request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return Response.json({ error: "Voice isn’t set up on this server." }, { status: 503 });
  const assistant = assistantFor(request);
  if (!assistant) return Response.json({ error: "Voice only works from the Roam site." }, { status: 403 });
  if (!allowStart(request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown")) {
    return Response.json({ error: "That’s a lot of voice chats. Please try again in a few minutes." }, { status: 429 });
  }

  const model = process.env.GEMINI_LIVE_MODEL || VOICE_MODEL;
  count("upstream.gemini.calls");
  try {
    const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta", timeout: 10_000 } });
    const token = await client.authTokens.create({
      config: {
        uses: 1,
        newSessionExpireTime: new Date(Date.now() + START_WITHIN_MS).toISOString(),
        expireTime: new Date(Date.now() + TOKEN_MS).toISOString(),
        liveConnectConstraints: {
          model,
          config: {
            responseModalities: ["AUDIO"],
            ...assistant,
            inputAudioTranscription: {},
            outputAudioTranscription: {},
          },
        },
      },
    });
    count("voice.sessions");
    return Response.json({ token: token.name, model });
  } catch (err) {
    count("upstream.gemini.errors");
    console.error("Voice token failed:", err?.status ?? "", String(err?.message ?? err).slice(0, 300));
    const busy = err?.status === 429;
    return Response.json(
      { error: busy ? "Voice is busy right now. Please try again in a minute." : "Couldn’t start the voice chat. Please try again." },
      { status: busy ? 429 : 502 }
    );
  }
}

export const POST = instrument("voice_token", handle);
