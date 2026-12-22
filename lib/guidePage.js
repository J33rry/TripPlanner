// Checks what the web search says a travel guide recommends against the guide
// page itself: the model may only pass on names that are written there.
import { plainName } from "./mergePlaces.js";

const MAX_NAMES = 25;
// Sites whose rules rule out this use, and ones that sell rooms and tickets rather than recommend places.
const LEFT_OUT = ["tripadvisor.", "booking.", "agoda.", "expedia.", "airbnb.", "hotels.", "viator.", "getyourguide.", "wikivoyage.org"];
// Opening words of an activity, so "Visit Amber Fort" is looked up as Amber Fort.
const LEAD = /^(visit|see|explore|admire|discover|experience|stroll (?:through|around|along)|walk (?:through|around|along|to)|hike (?:to|up)|climb|go to|head to|day trip to|trek to)\s+(?:the\s+)?/i;

const hostOf = (address) => {
  try {
    const url = new URL(address);
    return url.protocol === "https:" ? url.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

// Pages come numbered by line ("L12: "), and long names wrap onto the next line.
const pageText = (output) => ` ${plainName(String(output || "").replace(/^L\d+:/gm, " "))} `;

/** `message` is Groq's answer after a browser search. Returns { source, names } or null when no usable page was read. */
export function readGuide(message) {
  const pages = (message?.executed_tools || [])
    .filter((tool) => /open/.test(tool.name || ""))
    .map((tool) => ({ url: tool.search_results?.results?.[0]?.url, text: pageText(tool.output) }))
    .map((page) => ({ ...page, host: hostOf(page.url) }))
    .filter(({ host }) => host && !LEFT_OUT.some((site) => host.startsWith(site) || host.includes(`.${site}`)));
  if (!pages.length) return null;

  const wanted = String(message.content || "")
    .split("\n")
    .map((line) => line.replace(/^[\s\-*•\d.)]+/, "").replace(/\*\*/g, "").trim())
    .filter((line) => line.length >= 3 && line.length <= 70);
  // One page is credited, so names have to come from the one that has most of them.
  const [best] = pages
    .map((page) => ({ page, names: wanted.filter((name) => page.text.includes(` ${plainName(name)} `)) }))
    .sort((a, b) => b.names.length - a.names.length);
  const names = [...new Set(best.names.map((name) => name.replace(LEAD, "").trim()))].filter((name) => name.length >= 3).slice(0, MAX_NAMES);
  return names.length ? { source: { name: best.page.host, url: best.page.url }, names } : null;
}
