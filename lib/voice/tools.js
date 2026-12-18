import { choice, createParser, declareTools, flag, integer, number, optional, text, texts, VoiceError } from "./schema.js";

// Everything the voice agent can do, in one list: Gemini is told about these
// actions (functionDeclarations) and every call it makes is checked against
// them (parseCall) before the app runs it.
//
// `slow` actions take a while (a plan being written, or a tap to confirm), so
// the conversation carries on and the result follows later.

const ACTIVITY_ID = text("The activity's id, like act-3");

export const VOICE_TOOLS = {
  get_app_state: {
    description: "Reads what is on screen right now: the open trip with its ids, saved trips and spending. Use it when the user may have changed something by hand, or when an id isn't found.",
    fields: {},
  },
  plan_trip: {
    description: "Plans a brand new trip and opens it. Takes about 10 to 20 seconds.",
    slow: true,
    fields: { request: text("The whole trip request in one sentence: place, length, budget, interests and anything else the user said", 500) },
  },
  change_trip: {
    description: "Has the AI planner rework the open trip: anything that needs new ideas or places, such as adding, swapping or relaxing activities, or making it cheaper. Takes about 10 to 20 seconds.",
    slow: true,
    fields: { request: text("The change, naming days and activities exactly", 400) },
  },
  update_activity: {
    description: "Corrects the wording or cost of one activity. To swap it for a different place, use change_trip.",
    fields: { activity_id: ACTIVITY_ID, title: optional(text("New title")), description: optional(text("New description", 500)), cost: optional(text("New cost, with its currency", 60)) },
  },
  remove_activity: { description: "Removes one activity from the open trip.", fields: { activity_id: ACTIVITY_ID } },
  move_activity: {
    description: "Moves an activity within its day, or to another day.",
    fields: { activity_id: ACTIVITY_ID, position: integer("Its new place in the day; 1 is first"), day: optional(integer("The day to move it to, if it changes day")) },
  },
  mark_activity: { description: "Ticks an activity as done, or unticks it.", fields: { activity_id: ACTIVITY_ID, done: flag("true for done") } },
  remove_day: {
    description: "Removes a whole day. The user has to tap Confirm on screen first.",
    slow: true,
    fields: { day: integer("The day's number") },
  },
  move_day: { description: "Moves a whole day to another place in the trip.", fields: { day: integer("The day's number"), position: integer("Its new place; 1 is first") } },
  pack_items: { description: "Ticks or unticks things on the packing list.", fields: { items: texts("The items, as they appear on the list"), packed: flag("true for packed") } },
  add_packing_items: { description: "Adds things to the packing list.", fields: { items: texts("The things to add") } },
  rename_trip: { description: "Renames the open trip.", fields: { title: text("The new name", 80) } },
  undo: { description: "Takes back the last change made by voice.", fields: {} },
  go_to: {
    description: "Opens a part of the app. Itinerary and expenses belong to the open trip.",
    slow: true,
    fields: { place: choice(["home", "trips", "itinerary", "expenses"], "Where to go") },
  },
  show_on_map: {
    description: "Shows one activity or one day on the map. With neither, shows the whole trip.",
    fields: { activity_id: optional(ACTIVITY_ID), day: optional(integer("The day's number")) },
  },
  open_trip: { description: "Opens one of the saved trips.", slow: true, fields: { trip_id: text("The saved trip's id") } },
  delete_trip: {
    description: "Deletes one of the user's saved trips. The user has to tap Confirm on screen first.",
    slow: true,
    fields: { trip_id: text("The saved trip's id") },
  },
  save_trip: { description: "Saves the open trip to the user's account.", slow: true, fields: {} },
  search_prices: {
    description:
      "Searches real travel sites for live flights, trains, buses or hotels for the open trip, by handing over to Roam's Chrome extension in a side panel. Use it for anything about live prices, tickets or availability. Say nothing after it: the extension carries on the conversation. It can't book.",
    slow: true,
    fields: {
      request: text("What the user asked for, in their words", 400),
      kinds: texts("What to search for: any of flights, trains, buses, hotels"),
      from: optional(text("City they start from, only if they said it", 80)),
      start: optional(text("Date they leave, YYYY-MM-DD, only if they said it", 10)),
      end: optional(text("Date they come back, YYYY-MM-DD. Leave it out unless the user named that date: never work it out from the trip's length, the app does that", 10)),
      adults: optional(integer("Number of adults, only if they said it")),
      budget: optional(number("Most they want to spend, in rupees, only if they said it")),
    },
  },
  draft_expense: {
    description: "Fills in the expense form for the open trip. The user checks it and presses Save; this does not save it.",
    fields: {
      description: text("What it was for"),
      amount: number("The amount, in the trip's currency"),
      category: optional(choice(["food", "stay", "transport", "activities", "shopping", "other"], "The kind of expense")),
    },
  },
  set_theme: { description: "Switches between light and dark mode.", fields: { theme: choice(["light", "dark"], "The mode") } },
  end_conversation: { description: "Ends the voice chat. Say a short goodbye first.", fields: {} },
};

export const functionDeclarations = declareTools(VOICE_TOOLS);
export const parseCall = createParser(VOICE_TOOLS);
export { VoiceError };
