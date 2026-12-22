// Starts a voice chat for the Chrome extension: hands it a one-use Gemini Live
// token, so the real API key never leaves the server. The model, instructions
// and actions are locked into the token, so it's no use for anything but
// talking to Roam.
import { GoogleGenAI } from "@google/genai";
import { count, instrument } from "@/lib/metrics";
import { limitByAddress } from "@/lib/rateLimit";
import { EXTENSION_ID } from "@/lib/browse/extension";
import { ASSISTANT_INSTRUCTIONS, VOICE_MODEL } from "@/lib/browse/instructions";
import { assistantDeclarations } from "@/lib/browse/tools";

const START_WITHIN_MS = 60 * 1000;
// A little longer than the browser lets a chat run (lib/voice/session.js).
const TOKEN_MS = 12 * 60 * 1000;

const ASSISTANT = {
  systemInstruction: ASSISTANT_INSTRUCTIONS,
  tools: [{ functionDeclarations: assistantDeclarations }],
  // Web pages are long: older ones are dropped, so they aren't paid for again on every turn.
  contextWindowCompression: { triggerTokens: "32000", slidingWindow: { targetTokens: "16000" } },
};

async function handle(request) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return Response.json({ error: "Voice isn’t set up on this server." }, { status: 503 });
  // Browsers send Origin on every POST, so a web page can't spend the allowance.
  if (request.headers.get("origin") !== `chrome-extension://${EXTENSION_ID}`) {
    return Response.json({ error: "Voice only works from the Roam extension." }, { status: 403 });
  }
  // Other programs can fake that header; the free Gemini allowance is shared, so everyone is limited too.
  const limited = await limitByAddress(request, "voice_token", { message: "That’s a lot of voice chats." });
  if (limited) return limited;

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
            ...ASSISTANT,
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
