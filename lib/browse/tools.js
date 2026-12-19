import { choice, createParser, declareTools, flag, integer, number, optional, records, text, texts } from "../voice/schema.js";
import { BASES } from "./handoff.js";
import { KINDS, SITE_IDS } from "./sites.js";

// Everything the browser extension's agent can do. There is deliberately no
// action for booking, paying or signing in.

const ITEM = integer("The item's number, as shown in [brackets] in the latest reading of the page");

export const BROWSE_TOOLS = {
  open_search: {
    description:
      "Opens a travel site in a Roam tab, with the search filled in where the site allows it, and reads the page. Takes 5 to 15 seconds. Search links exist for: flights on ixigo and makemytrip, trains on ixigo, buses on redbus, places to stay on airbnb. For anything else it opens the start page, where you fill in the form.",
    slow: true,
    fields: {
      site: choice(SITE_IDS, "The site"),
      kind: choice(KINDS, "What to search for"),
      from: optional(text("Where from. Flights: 3-letter airport code (DEL). Trains: Indian Railways station code (NDLS). Buses: city name (Delhi). Not needed for hotels", 60)),
      to: optional(text("Where to, written the same way. Hotels: city or area", 60)),
      date: optional(text("Travel or check-in date as YYYY-MM-DD", 10)),
      return_date: optional(text("Return date as YYYY-MM-DD, for a return flight, or the check-out date", 10)),
      adults: optional(integer("Number of adults; 1 if not said")),
    },
  },
  read_page: {
    description: "Reads the page in the current Roam tab as text, with a number in [brackets] before everything that can be used. Long pages come in parts.",
    fields: {
      part: optional(integer("Which part to read; 1 is the top")),
      find: optional(text("Only return lines containing these words, like “IndiGo” or “non-stop”", 60)),
    },
  },
  click: {
    description: "Presses a button, link, filter or option on the page, then reads what's there afterwards.",
    fields: { item: ITEM },
  },
  type_text: {
    description: "Types into a search box or form field, replacing what's in it, then reads any suggestions. Pick a suggestion with click.",
    fields: { item: ITEM, text: text("What to type", 100) },
  },
  scroll: {
    description: "Scrolls the page or its list of results, and returns what newly came into view. Long lists, like flights on ixigo, only hold a few results at a time: sort first, then scroll for more.",
    fields: { direction: choice(["down", "up", "top", "bottom"], "Which way") },
  },
  point_at: {
    description: "Scrolls to something on the page and highlights it for the user. Use it on the result you're talking about.",
    fields: { item: ITEM },
  },
  go_back: { description: "Goes back one page in the current Roam tab.", fields: {} },
  list_tabs: { description: "Lists the open Roam tabs.", fields: {} },
  switch_tab: { description: "Switches to another Roam tab and reads it.", fields: { tab: integer("The tab's number from list_tabs") } },
  close_tab: { description: "Closes a Roam tab. Only when the user asks.", fields: { tab: integer("The tab's number from list_tabs") } },
  plan_search: {
    description:
      "Starts or updates the checklist for a search that came from Roam, covers more than one thing (like flights and a hotel), has a budget, or may be saved to the user's trip. Call it again whenever the user gives or changes a detail. Its answer says what to do next.",
    fields: {
      kinds: optional(texts(`What to search for: any of ${KINDS.join(", ")}. Needed the first time`)),
      from: optional(text("City they start from", 80)),
      to: optional(text("City they're going to", 80)),
      start: optional(text("Date they leave or check in, YYYY-MM-DD", 10)),
      end: optional(text("Date they come back or check out, YYYY-MM-DD. Leave it out unless the user named that date: for a trip from Roam the app works it out", 10)),
      one_way: optional(flag("true if they don't want travel back")),
      adults: optional(integer("Number of adults")),
      budget: optional(number("Most they want to spend for everyone, in rupees")),
    },
  },
  record_options: {
    description: "Notes the good options you found for one search on the checklist, exactly as the page in the current Roam tab shows them. Prices are checked against the page.",
    fields: {
      kind: choice(KINDS, "What was searched for"),
      leg: optional(choice(["there", "back"], "Which way, for travel")),
      options: records(
        {
          title: text("Airline and flight number, train, bus company or hotel, as the page writes it", 100),
          details: optional(text("Times, stops, class or area, like “18:50 → 21:20 · Non-stop”. Add “+ taxes” if the page says they cost extra", 160)),
          price: number("The price on the page, in rupees"),
          basis: choice(BASES, "What that price covers. Tickets are usually per_person, hotels per_night. Airbnb shows the total for the whole stay: use total"),
        },
        "The best one to three options, cheapest first",
        3
      ),
    },
  },
  search_failed: {
    description: "Says that one search on the checklist can't be done on this site: it's blocked, broken or has no results.",
    fields: { kind: choice(KINDS, "What was searched for"), leg: optional(choice(["there", "back"], "Which way, for travel")) },
  },
  save_option: {
    description: "Saves one noted option to the user's trip in Roam, marked as found and not booked. Only when the user chooses it.",
    fields: { option: integer("The option's number") },
  },
  show_trip: {
    description: "Brings the user's trip in the Roam website to the front, for when they ask to see their trip, plan or itinerary, or to go back to Roam. The Roam website isn't one of the Roam tabs, so switch_tab can't reach it.",
    fields: {},
  },
  end_conversation: { description: "Ends the voice chat. Say a short goodbye first.", fields: {} },
};

export const browseDeclarations = declareTools(BROWSE_TOOLS);
export const parseBrowseCall = createParser(BROWSE_TOOLS);
