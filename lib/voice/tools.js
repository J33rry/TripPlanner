import { choice, createParser, integer, number, optional, text, texts, VoiceError } from "./schema.js";

// What the assistant can do in the Roam app: Gemini is told about these actions
// (lib/browse/tools.js adds the website ones), and every call it makes is
// checked against them, by the extension and again by the page that runs it.
//
// Names start with trip_ or app_ so they aren't mistaken for website actions.
//
// `slow` actions take a while (a plan being written, or a tap to confirm), so
// the conversation carries on and the result follows later.

const ACTIVITY_ID = text("The activity's id, like act-3");

export const APP_TOOLS = {
  trip_read: {
    description: "Reads what is open in the Roam app right now: the trip with its ids, saved trips and spending. Use it when the user may have changed something by hand, or when an id isn't found. Not for websites: that is web_read.",
    fields: {},
  },
  trip_plan: {
    description: "Plans a brand new trip and opens it. Takes about 10 to 20 seconds. Not for changing the trip that's open: that is trip_rework.",
    slow: true,
    fields: { request: text("The whole trip request in one sentence: place, length, budget, interests and anything else the user said", 500) },
  },
  trip_rework: {
    description: "Has the AI planner rework the open trip: anything that needs new ideas or places, such as adding anything to a day (a meal, a visit), swapping or relaxing activities, or making it cheaper. Takes about 10 to 20 seconds. For moving, removing, ticking off or rewording what's already there, use trip_edit_activity.",
    slow: true,
    fields: { request: text("The change, naming days and activities exactly", 400) },
  },
  trip_edit_activity: {
    description: "Changes one activity already on the open trip, including noting what it costs. To add something new, or swap it for a different place, use trip_rework.",
    fields: {
      activity_id: ACTIVITY_ID,
      change: choice(["update", "move", "remove", "done", "not_done"], "update rewords it; move changes its place or day; remove deletes it; done and not_done tick and untick it"),
      title: optional(text("update only: new title")),
      description: optional(text("update only: new description", 500)),
      cost: optional(text("update only: new cost, with its currency", 60)),
      position: optional(integer("move only: its new place in the day; 1 is first. Leave out to put it last")),
      day: optional(integer("move only: the day to move it to, if it changes day")),
    },
  },
  trip_remove_day: {
    description: "Removes a whole day. The user has to tap Confirm first.",
    slow: true,
    fields: { day: integer("The day's number") },
  },
  trip_move_day: { description: "Moves a whole day to another place in the trip.", fields: { day: integer("The day's number"), position: integer("Its new place; 1 is first") } },
  trip_packing: {
    description: "Changes the packing list: adds things, or ticks and unticks things already on it.",
    fields: { action: choice(["add", "pack", "unpack"], "add puts new things on the list; pack and unpack tick and untick"), items: texts("The things, as they appear on the list") },
  },
  trip_remove_saved: {
    description: "Removes one saved flight, train, bus or stay from the open trip. Only when the user asks. trip_undo takes it back.",
    fields: { id: text("The saved item's id, from panel_open with page saved") },
  },
  trip_rename: { description: "Renames the open trip.", fields: { title: text("The new name", 80) } },
  trip_undo: { description: "Takes back the last change you made to the trip. Not for going back on a website: that is web_back.", fields: {} },
  trip_open: { description: "Opens one of the user's saved trips in Roam. Not for websites: that is web_search.", slow: true, fields: { trip_id: text("The saved trip's id") } },
  trip_delete: {
    description: "Deletes one of the user's saved trips. The user has to tap Confirm first.",
    slow: true,
    fields: { trip_id: text("The saved trip's id") },
  },
  trip_save: { description: "Saves the whole open trip to the user's account. Not for a flight or hotel found on a website: that is search_save_result.", slow: true, fields: {} },
  trip_add_expense: {
    description: "Fills in the expense form for the open trip: money the user says they spent or paid. A price to note on an activity is trip_edit_activity. The user checks it and presses Save; this does not save it.",
    fields: {
      description: text("What it was for"),
      amount: number("The amount, in the trip's currency"),
      category: optional(choice(["food", "stay", "transport", "activities", "shopping", "other"], "The kind of expense")),
    },
  },
  app_show: {
    description: "Brings the Roam app to the front and shows a part of it, for when the user wants to see their trip, plan, expenses or map.",
    slow: true,
    fields: {
      place: choice(["home", "trips", "itinerary", "expenses", "map"], "trips is the list of saved trips; itinerary, expenses and map belong to the open trip"),
      activity_id: optional(text("map only: the activity to show")),
      day: optional(integer("map only: the day to show. Leave both out for the whole trip")),
    },
  },
  app_theme: { description: "Switches the Roam website between light and dark mode. For the side panel you're in, use panel_settings.", fields: { theme: choice(["light", "dark"], "The mode") } },
};

export const parseCall = createParser(APP_TOOLS);
export { VoiceError };
