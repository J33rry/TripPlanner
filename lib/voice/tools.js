import { choice, createParser, integer, number, optional, text, texts, VoiceError } from "./schema.js";

// What the assistant can do in the Roam app: Gemini is told about these actions
// (lib/browse/tools.js adds the website ones), and every call it makes is
// checked against them, by the extension and again by the page that runs it.
//
// Names start with trip_ or app_ so they aren't mistaken for website actions.
//
// `slow` actions take a while (places being looked up, or a tap to confirm), so
// the conversation carries on and the result follows later.

const ACTIVITY_ID = text("The activity's id, like act-3");

export const APP_TOOLS = {
  trip_read: {
    description: "Reads what is open in the Roam app right now: the trip with its ids, saved trips and spending. Use it when the user may have changed something by hand, or when an id isn't found. Not for websites: that is web_read.",
    fields: {},
  },
  trip_plan: {
    description: "Starts a brand new trip to one or more destinations: looks up places to visit there and opens the list for the user to pick from. It makes no day-by-day schedule. Takes 5 to 15 seconds. For more places on the trip that's open, even in another city, use trip_find_places.",
    slow: true,
    fields: {
      destinations: texts("Each city, region or country, without anything else, in the order they said them. Up to 5"),
      from: optional(text("Where they travel from, only if they said it", 80)),
      interests: optional(text("What they enjoy or want from the trip, in their words: pace, company, budget, things they like", 300)),
    },
  },
  trip_add_places: {
    description: "Adds places to the open trip, by name: ones from its suggestions (suggestedNotAdded), or ones trip_find_places just found. Use it when the user picks places. For food or anything not suggested yet, call trip_find_places first.",
    fields: {
      places: texts("The places' names, as they are written in the suggestions or by trip_find_places"),
      day: optional(integer("Only for a trip that has days: the day to add them to")),
    },
  },
  trip_find_places: {
    description: "Finds more places for the open trip and shows them on its map: by theme (“historic places”), in another city, or, with near, within 2 km of a place or hotel on the trip, food included. Use it before adding a meal. It adds nothing: that is trip_add_places. Not for finding a hotel or its price: that is search_plan.",
    slow: true,
    fields: {
      request: text("What they want to see, as a short request with the place in it, like “historic places in Jaipur” or “seafood near Baga Beach”", 200),
      near: optional(text("Only for things close to a place or hotel on the trip: its name", 120)),
      kind: optional(choice(["see_and_do", "eat"], "With near only. Leave out for both")),
    },
  },
  trip_edit_activity: {
    description: "Changes one activity already on the open trip, including noting what it costs. To add a place, use trip_add_places.",
    fields: {
      activity_id: ACTIVITY_ID,
      change: choice(["update", "move", "remove", "done", "not_done"], "update rewords it; move changes its place or day; remove deletes it; done and not_done tick and untick it"),
      title: optional(text("update only: new title")),
      description: optional(text("update only: new description", 500)),
      cost: optional(text("update only: new cost, with its currency", 60)),
      position: optional(integer("move only: its new place in the list, or in its day; 1 is first. Leave out to put it last")),
      day: optional(integer("move only: the day to move it to, on a trip that has days")),
    },
  },
  trip_edit_day: {
    description: "Moves or removes a whole day, on a trip that has days. The user has to tap Confirm before a day is removed.",
    slow: true,
    fields: {
      day: integer("The day's number"),
      change: choice(["move", "remove"], "What to do with it"),
      position: optional(integer("move only: its new place; 1 is first")),
    },
  },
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
      place: choice(["home", "trips", "itinerary", "suggestions", "expenses", "map"], "trips is the list of saved trips. The rest belong to the open trip: itinerary is what's on it, and suggestions is the list of recommended places to pick from"),
      activity_id: optional(text("map only: the activity to show")),
      day: optional(integer("map only: the day to show, on a trip that has days. Leave both out for the whole trip")),
    },
  },
  app_theme: { description: "Switches the Roam website between light and dark mode. For the side panel you're in, use panel_settings.", fields: { theme: choice(["light", "dark"], "The mode") } },
};

export const parseCall = createParser(APP_TOOLS);
export { VoiceError };
