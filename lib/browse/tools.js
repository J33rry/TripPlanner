import { choice, createParser, declareTools, flag, integer, number, optional, records, text, texts, VoiceError } from "../voice/schema.js";
import { APP_TOOLS } from "../voice/tools.js";
import { BASES } from "./handoff.js";
import { KINDS, SITE_IDS } from "./sites.js";

// Everything the assistant can do: the website actions here, plus the ones in
// the Roam app (lib/voice/tools.js). There is deliberately no action for
// booking, paying or signing in.

const ITEM = integer("The item's number, as shown in [brackets] in the latest reading of the page");

export const BROWSE_TOOLS = {
  web_search: {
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
  web_read: {
    description: "Reads the page in the current Roam tab as text, with a number in [brackets] before everything that can be used. Long pages come in parts.",
    fields: {
      part: optional(integer("Which part to read; 1 is the top")),
      find: optional(text("Only return lines containing these words, like “IndiGo” or “non-stop”", 60)),
    },
  },
  web_click: {
    description: "Presses a button, link, filter or option on the page, then reads what's there afterwards.",
    fields: { item: ITEM },
  },
  web_type: {
    description: "Types into a search box or form field, replacing what's in it, then reads any suggestions. Pick a suggestion with click.",
    fields: { item: ITEM, text: text("What to type", 100) },
  },
  web_scroll: {
    description: "Scrolls the page or its list of results, and returns what newly came into view. Long lists, like flights on ixigo, only hold a few results at a time: sort first, then scroll for more.",
    fields: { direction: choice(["down", "up", "top", "bottom"], "Which way") },
  },
  web_point: {
    description: "Scrolls to something on the page and highlights it for the user. Use it on the result you're talking about.",
    fields: { item: ITEM },
  },
  web_back: { description: "Goes back one web page in the current Roam tab. Not for taking back a trip change: that is trip_undo.", fields: {} },
  web_tabs: {
    description: "Lists the open Roam tabs, switches to one and reads it, or closes one. Close only when the user asks.",
    fields: { action: choice(["list", "switch", "close"], "What to do"), tab: optional(integer("For switch and close: the tab's number from list")) },
  },
  search_show_options: {
    description:
      "Puts flights, trains, buses or places to stay on the user's screen as cards. Use it whenever you have options to give. Prices are checked against the pages you read. Not for results already noted with search_record: those show by themselves.",
    fields: {
      kind: choice(KINDS, "What these are"),
      heading: optional(text("A short heading, like “Delhi → Goa, 23 Jan”", 60)),
      options: records(
        {
          title: text("Airline and flight number, train, bus company or hotel, as the page writes it", 100),
          price: number("The price on the page, in rupees"),
          basis: choice(BASES, "What that price covers"),
          depart: optional(text("Travel only: departure time, like 18:50", 20)),
          arrive: optional(text("Travel only: arrival time", 20)),
          duration: optional(text("Travel only: how long it takes, like 2h 30m", 20)),
          area: optional(text("Stays only: the area or distance", 60)),
          rating: optional(text("Stays only: the rating as the page shows it", 20)),
          details: optional(text("Anything else, parts separated by “ · ”, like “Non-stop · Free cancellation”", 160)),
        },
        "Up to five options, best first",
        5
      ),
    },
  },
  search_show_table: {
    description: "Puts a comparison table on the user's screen: when they ask to compare things, or for a table. Use only facts from page readings or the app.",
    fields: {
      heading: text("What is being compared", 60),
      columns: texts("The column headings, the first for what each row is. Two to four fit best"),
      rows: records({ cells: texts("One cell for each column, in order. Write “—” if unknown") }, "The rows", 8),
    },
  },
  search_plan: {
    description:
      "Starts or updates the checklist for a search that came from Roam, is for the user's open trip, covers more than one thing (like flights and a hotel), has a budget, or may be saved to a trip. Call it again whenever the user gives or changes a detail. Its answer says what to do next.",
    fields: {
      for_open_trip: optional(flag("true when the search is for the trip open in Roam: it fills in the destination and dates, and results can be saved to it")),
      request: optional(text("What the user asked for, in their words", 400)),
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
  search_record: {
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
  search_save_result: {
    description: "Saves one noted flight, train, bus or stay to the user's trip, marked as found and not booked. Only when the user chooses it. Not for saving the trip itself: that is trip_save.",
    fields: { option: integer("The option's number") },
  },
  // The side panel's own pages and settings.
  panel_open: {
    description:
      "Shows a page of the side panel. ai is the main screen; saved is the flights, trains, buses and stays saved on the trip open in Roam, and also tells you their ids; history is earlier requests; settings. Not for the Roam website: that is app_show.",
    fields: { page: choice(["ai", "saved", "history", "settings"], "Which page") },
  },
  panel_settings: {
    description: "Changes the side panel's settings. Only what the user asks for. The sites you may search and the microphone are theirs to change on the settings page.",
    fields: {
      theme: optional(choice(["system", "light", "dark"], "The side panel's colours")),
      keep_history: optional(flag("Whether chat history is kept")),
    },
  },
  panel_clear: {
    description: "Clears the chat history, after the user taps Clear, or clears the search checklist from the main screen. Only when the user asks.",
    slow: true,
    fields: { what: choice(["history", "search"], "What to clear") },
  },
  end_conversation: { description: "Ends the voice chat. Say a short goodbye first.", fields: {} },
};

export const parseBrowseCall = createParser(BROWSE_TOOLS);

export const ASSISTANT_TOOLS = { ...APP_TOOLS, ...BROWSE_TOOLS };
export const assistantDeclarations = declareTools(ASSISTANT_TOOLS);

// Text read from a website is in the conversation after these.
const READS_PAGES = new Set(["web_search", "web_read", "web_click", "web_type", "web_scroll", "web_back", "web_tabs"]);
const CHANGES_TRIPS = new Set(["trip_plan", "trip_rework", "trip_edit_activity", "trip_remove_day", "trip_move_day", "trip_packing", "trip_rename", "trip_undo", "trip_delete", "trip_remove_saved", "trip_save", "trip_add_expense", "search_save_result"]);

/**
 * So words on a web page can't change a trip: once a page has been read, trips
 * stay as they are until the user says or types something again.
 */
export function createPageGuard() {
  let fromPage = false;
  return {
    check(name) {
      if (fromPage && CHANGES_TRIPS.has(name)) {
        throw new VoiceError("A web page was just read, so trips can't be changed until the user says so. Tell them in a few words what you'd change and ask them to say yes, then call this again.");
      }
    },
    ran(name) {
      if (READS_PAGES.has(name)) fromPage = true;
    },
    userSpoke() {
      fromPage = false;
    },
  };
}
