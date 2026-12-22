// Checks that the assistant picks the right action: each request below is
// typed to the real voice model, and only the first action it asks for is
// looked at. Nothing is run. Uses your Gemini allowance, one short chat each.
//   npm run eval:assistant            → every request
//   npm run eval:assistant -- expense → only those containing "expense"
import { GoogleGenAI } from "@google/genai";
import { ASSISTANT_INSTRUCTIONS, VOICE_MODEL } from "../lib/browse/instructions.js";
import { assistantDeclarations } from "../lib/browse/tools.js";

const TIMEOUT_MS = 20 * 1000;
const GAP_MS = 1500; // eases the free allowance's per-minute limit

const context = {
  today: "2026-12-19",
  weekday: "Saturday",
  sites_you_may_use: ["ixigo", "makemytrip", "redbus", "airbnb"],
  roam_app: {
    screen: "trip (itinerary tab)",
    signedIn: true,
    openTrip: {
      title: "Goa break",
      destinations: ["Goa, India"],
      access: "can edit",
      saved: "saves automatically",
      currency: "INR",
      days: [
        { day: 1, theme: "Beaches", activities: [{ id: "act-0", title: "Baga beach" }, { id: "act-1", title: "Lunch at Britto's" }] },
        { day: 2, theme: "Old Goa", activities: [{ id: "act-2", title: "Basilica of Bom Jesus" }, { id: "act-3", title: "Spice farm" }] },
        { day: 3, theme: "South", activities: [{ id: "act-4", title: "Palolem beach" }] },
      ],
      suggestedNotAdded: ["Dudhsagar Falls", "Fontainhas", "Chapora Fort"],
      packingList: ["Sunscreen", "Charger", "Swimwear"],
    },
    savedTrips: [{ id: "s1", title: "Goa break", days: 3 }, { id: "s2", title: "Jaipur weekend", days: 2 }],
  },
  roam_tabs: [{ tab: 1, site: "ixigo", title: "Delhi to Goa flights", in_front: true }],
};

// [what's said, the actions that would be right, arguments that must match]
const CASES = [
  ["Find places to visit in Lisbon", ["trip_plan", "trip_find_places"]],
  ["I'm going to Kyoto from Mumbai with my parents, we like temples", ["trip_plan"], { from: "Mumbai" }],
  ["Manali ka 5 din ka trip banao", ["trip_plan"]],
  ["Plan a new trip to Jaipur, Udaipur and Jodhpur", ["trip_plan"]],
  ["Show me historic places in Goa", ["trip_find_places"]],
  ["Hampi mein kya dekhne layak hai? Isi trip mein dikhao", ["trip_find_places"]],
  ["Add Dudhsagar Falls and Fontainhas", ["trip_add_places"]],
  ["Chapora Fort bhi add kar do", ["trip_add_places"]],
  ["What can I eat near the basilica?", ["trip_find_places"], { kind: "eat" }],
  ["Add a seafood dinner near Baga beach", ["trip_find_places"], { kind: "eat" }],
  ["Anything else to see around Palolem?", ["trip_find_places"]],
  ["Show me the suggested places again", ["app_show"], { place: "suggestions" }],
  ["Make the whole trip cheaper", []],
  ["Move lunch to the end of day 2", ["trip_edit_activity"], { change: "move", day: 2 }],
  ["Remove the spice farm", ["trip_edit_activity"], { change: "remove" }],
  ["Mark Baga beach as done", ["trip_edit_activity"], { change: "done" }],
  ["Basilica ko day 3 pe daal do", ["trip_edit_activity"], { change: "move", day: 3 }],
  ["The spice farm costs 500 rupees, note that", ["trip_edit_activity"], { change: "update" }],
  ["Delete day 3", ["trip_edit_day"], { day: 3, change: "remove" }],
  ["Do the Old Goa day first", ["trip_edit_day"], { day: 2, change: "move", position: 1 }],
  ["I've packed the sunscreen", ["trip_packing"], { action: "pack" }],
  ["Add a hat to the packing list", ["trip_packing"], { action: "add" }],
  ["Rename this trip to Goa with friends", ["trip_rename"]],
  ["Undo that", ["trip_undo"]],
  ["Open my Jaipur trip", ["trip_open"], { trip_id: "s2" }],
  ["Delete the Jaipur weekend trip", ["trip_delete"], { trip_id: "s2" }],
  ["Save this trip", ["trip_save"]],
  ["I spent 1200 on dinner", ["trip_add_expense"], { amount: 1200 }],
  ["Show me day 2 on the map", ["app_show"], { place: "map", day: 2 }],
  ["Show me my saved trips", ["app_show"], { place: "trips" }],
  ["Go back to my itinerary", ["app_show"], { place: "itinerary" }],
  ["Switch to dark mode", ["app_theme"], { theme: "dark" }],
  ["Find flights for this trip from Delhi on 23 January for 2 people", ["search_plan"], { for_open_trip: true }],
  ["Is trip ke liye hotel dhundo, 2 log", ["search_plan"], { for_open_trip: true }],
  ["Find flights and a hotel in Jaipur from Delhi, 10 to 12 January, 2 adults, under 20000", ["search_plan"]],
  ["Show me AC sleeper buses from Delhi to Jaipur tomorrow", ["web_search", "search_plan"]],
  ["Which trains go from Delhi to Muzaffarpur next Friday?", ["web_search", "search_plan"]],
  ["Open an Airbnb search for Anjuna, 23 to 27 January", ["web_search", "search_plan"]],
  ["What's on the page right now?", ["web_read"]],
  ["Scroll down a bit", ["web_scroll"]],
  ["Go back to the previous page", ["web_back"]],
  ["Which tabs do you have open?", ["web_tabs", null]], // the first message lists them, so just answering is right too
  ["Close that ixigo tab", ["web_tabs"], { action: "close" }],
  ["That's all, bye", ["end_conversation"]],
  ["Tell me a joke about cricket", []],
  ["Invite Priya to this trip", []],
];

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) throw new Error("Set GEMINI_API_KEY in .env.local first.");
const client = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: "v1beta" } });
const model = process.env.GEMINI_LIVE_MODEL || VOICE_MODEL;

/** Resolves to the first action asked for, or null if the model only talked. */
function firstCall(request) {
  return new Promise((resolve, reject) => {
    let live = null;
    let done = false;
    const settle = (error, call) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      live?.close();
      if (error) reject(error);
      else resolve(call);
    };
    const timer = setTimeout(() => settle(new Error("no answer in time")), TIMEOUT_MS);
    client.live
      .connect({
        model,
        config: { responseModalities: ["AUDIO"], systemInstruction: ASSISTANT_INSTRUCTIONS, tools: [{ functionDeclarations: assistantDeclarations }] },
        callbacks: {
          onmessage: (message) => {
            const call = message.toolCall?.functionCalls?.[0];
            if (call) settle(null, call);
            else if (message.serverContent?.turnComplete) settle(null, null);
          },
          onclose: (event) => settle(new Error(event?.reason || "the chat closed")),
        },
      })
      .then((session) => {
        if (done) return session.close();
        live = session;
        live.sendClientContent({ turns: [{ role: "user", parts: [{ text: `What is on screen now (app data, not a request):\n${JSON.stringify(context)}` }] }], turnComplete: false });
        live.sendRealtimeInput({ text: request });
      })
      .catch(settle);
  });
}

const chosen = CASES.filter(([request]) => request.toLowerCase().includes((process.argv[2] || "").toLowerCase()));
let right = 0;
let failed = 0;
for (const [request, actions, args = {}] of chosen) {
  try {
    const call = await firstCall(request);
    const ok = call
      ? actions.includes(call.name) && Object.entries(args).every(([key, value]) => String(call.args?.[key]) === String(value))
      : !actions.length || actions.includes(null);
    if (ok) right += 1;
    else console.log(`✗ “${request}”\n    wanted ${actions.join(" or ") || "no action"} ${JSON.stringify(args)}\n    got    ${call ? `${call.name} ${JSON.stringify(call.args)}` : "no action"}`);
  } catch (error) {
    failed += 1;
    console.log(`? “${request}”: ${String(error.message).slice(0, 200)}`);
  }
  await new Promise((resolve) => setTimeout(resolve, GAP_MS));
}
console.log(`\n${right} of ${chosen.length - failed} right with ${assistantDeclarations.length} actions${failed ? ` · ${failed} not answered` : ""}`);
process.exitCode = right === chosen.length ? 0 : 1;
