import { choice, createParser, declareTools, integer, optional, text } from "../voice/schema.js";
import { KINDS, SITE_IDS } from "./sites.js";

// Everything the browser extension's agent can do. There is deliberately no
// action for booking, paying or signing in.

const ITEM = integer("The item's number, as shown in [brackets] in the latest reading of the page");

export const BROWSE_TOOLS = {
  open_search: {
    description:
      "Opens a travel site in a Roam tab, with the search filled in where the site allows it, and reads the page. Takes 5 to 15 seconds. Search links exist for: flights on ixigo and makemytrip, trains on ixigo, buses on redbus. For anything else it opens the start page, where you fill in the form.",
    slow: true,
    fields: {
      site: choice(SITE_IDS, "The site"),
      kind: choice(KINDS, "What to search for"),
      from: optional(text("Where from. Flights: 3-letter airport code (DEL). Trains: Indian Railways station code (NDLS). Buses: city name (Delhi)", 60)),
      to: optional(text("Where to, written the same way", 60)),
      date: optional(text("Travel date as YYYY-MM-DD", 10)),
      return_date: optional(text("Return date as YYYY-MM-DD, for a return flight", 10)),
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
  end_conversation: { description: "Ends the voice chat. Say a short goodbye first.", fields: {} },
};

export const browseDeclarations = declareTools(BROWSE_TOOLS);
export const parseBrowseCall = createParser(BROWSE_TOOLS);
