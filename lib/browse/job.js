import { VoiceError } from "../voice/schema.js";
import { KINDS, SITES } from "./sites.js";

// The checklist behind a search: what's known, which searches are left, what
// was found and what it adds up to. Plain data in and out, so it can be saved
// after every step and picked up later. Gemini does the searching; the order,
// the second try on another site, and the sums are decided here.

const LEGS = { there: "there", back: "back", stay: "stay" };
const PREFERRED = { flights: ["ixigo", "makemytrip"], trains: ["ixigo", "redbus"], buses: ["redbus", "ixigo"], hotels: ["ixigo", "makemytrip", "airbnb"] };
const MAX_TRIES = 2; // a site, and one more if it doesn't work
const NAMES = { flights: "Flights", trains: "Trains", buses: "Buses", hotels: "Hotels" };
const ASK = { from: "where they start from", to: "where they're going", start: "the date they leave", end: "the date they come back", adults: "how many adults" };
const DETAILS = ["from", "to", "start", "end", "days", "adults", "budget", "one_way"];
const DAY_MS = 24 * 60 * 60 * 1000;

export const rupees = (amount) => `₹${Math.round(amount).toLocaleString("en-IN")}`;

/** A trip's length and its first day give the last one. */
function withEnd(details) {
  if (details.end || !details.start || !(details.days > 1)) return details;
  return { ...details, end: new Date(Date.parse(details.start) + (details.days - 1) * DAY_MS).toISOString().slice(0, 10) };
}

const pick = (source) => Object.fromEntries(DETAILS.filter((key) => source[key] !== undefined).map((key) => [key, source[key]]));

export function createJob({ id, tripId = null, tripTitle = "", request = "", kinds, ...details }) {
  return { id, tripId, tripTitle, request, kinds: KINDS.filter((kind) => kinds.includes(kind)), details: withEnd(pick(details)), results: {}, options: [], saved: [] };
}

/** New details from the user. Results that no longer fit are dropped. */
export function updateJob(job, { kinds, ...details }) {
  const next = { ...job, kinds: kinds ? KINDS.filter((kind) => kinds.includes(kind)) : job.kinds, details: { ...job.details, ...pick(details) } };
  // A new start date moves the trip, unless they also said when it ends.
  if (details.start && !details.end && details.start !== job.details.start && job.details.days) delete next.details.end;
  next.details = withEnd(next.details);
  const { start, end } = next.details;
  if (start && end && end <= start) throw new VoiceError("The return date has to be after the date they leave.");
  const stale = ["from", "to", "start", "end", "adults"].some((key) => job.details[key] !== undefined && job.details[key] !== next.details[key]);
  return stale ? { ...next, results: {}, options: [] } : next;
}

export function missingDetails({ kinds, details }) {
  const travels = kinds.some((kind) => kind !== "hotels");
  const needed = [...(travels ? ["from"] : []), "to", "start", ...(kinds.includes("hotels") && !(details.days > 1) ? ["end"] : []), "adults"];
  return needed.filter((key) => details[key] === undefined);
}

export function searchesOf({ kinds, details, results }) {
  const roundTrip = details.end && !details.one_way;
  return kinds.flatMap((kind) => {
    const legs = kind === "hotels" ? [LEGS.stay] : [LEGS.there, ...(roundTrip ? [LEGS.back] : [])];
    return legs.map((leg) => {
      const key = `${kind}-${leg}`;
      return { key, kind, leg, label: leg === LEGS.back ? `${NAMES[kind]} back` : NAMES[kind], status: "waiting", tried: [], ...results[key] };
    });
  });
}

const nights = ({ start, end }) => (start && end ? Math.round((Date.parse(end) - Date.parse(start)) / DAY_MS) : 1);

/** What an option costs for everyone on the trip. */
export function fullPrice({ price, basis }, details) {
  if (basis === "per_person") return price * (details.adults || 1);
  if (basis === "per_night") return price * nights(details);
  return price;
}

/** The cheapest option from each search, added up and held against the budget. */
export function compare(job) {
  const picks = searchesOf(job)
    .map((search) => job.options.filter((option) => option.key === search.key).sort((a, b) => fullPrice(a, job.details) - fullPrice(b, job.details))[0])
    .filter(Boolean);
  const total = picks.reduce((sum, option) => sum + fullPrice(option, job.details), 0);
  const { budget } = job.details;
  return { picks, total, ...(budget && { budget, left: budget - total }) };
}

const needsCompare = (job) => Boolean(job.details.budget) || searchesOf(job).length > 1;

/** The checklist as shown in the panel: done · now · waiting · failed. */
export function checklist(job) {
  const ready = !missingDetails(job).length;
  const searches = searchesOf(job);
  const steps = [{ label: "Trip details", done: ready }, ...searches.map(({ label, status }) => ({ label, done: status === "done", failed: status === "failed" }))];
  const searched = ready && searches.every(({ status }) => status !== "waiting");
  if (needsCompare(job)) steps.push({ label: job.details.budget ? "Compare with budget" : "Add it up", done: searched && job.options.length > 0 });
  steps.push({ label: "Your choice", done: job.saved.length > 0 });
  let found = false;
  return steps.map(({ label, done, failed }) => {
    if (failed) return { label, state: "failed" };
    if (done) return { label, state: "done" };
    const state = found ? "waiting" : "now";
    found = true;
    return { label, state };
  });
}

/** The site to search next: one the user named, or else the best one, that's switched on and hasn't failed yet. */
function siteFor({ kind, tried }, enabled, request = "") {
  if (tried.length >= MAX_TRIES) return undefined;
  const open = PREFERRED[kind].filter((site) => enabled.includes(site) && !tried.includes(site));
  return open.find((site) => request.toLowerCase().includes(SITES[site].name.toLowerCase())) || open[0];
}

const describe = (option, details) => ({
  option: option.number, title: option.title, details: option.details || undefined,
  price: `${rupees(option.price)} ${option.basis.replace("_", " ")}`, for_everyone: rupees(fullPrice(option, details)),
});

/** What Gemini is told after every step: where things stand and the one thing to do next. */
export function guide(job, enabled) {
  const { details } = job;
  const state = { known: details, found: job.options.length ? job.options.map((option) => describe(option, details)) : undefined };
  const missing = missingDetails(job);
  if (missing.length) return { ...state, next: `Ask the user, in one question, for ${missing.map((key) => ASK[key]).join(", ")}. Then call search_plan with the answers.${details.days > 1 && !details.end ? ` Their trip is ${details.days} days long and the app works out the last day, so leave end out unless they say one.` : ""}` };

  const search = searchesOf(job).find(({ status }) => status === "waiting");
  if (search) {
    const site = siteFor(search, enabled, job.request);
    const back = search.leg === LEGS.back;
    const route = search.kind === "hotels" ? `in ${details.to}, ${details.start} to ${details.end}` : `from ${back ? details.to : details.from} to ${back ? details.from : details.to} on ${back ? details.end : details.start}, one way`;
    return {
      ...state,
      next: `Search ${search.kind} ${route}, for ${details.adults} adult(s), on ${site}. ${SITES[site]?.noSort ? "It can't sort by price, so scroll through some of its list and pick the lowest prices you see" : "Sort by price"}, then call search_record with kind ${search.kind}${search.kind === "hotels" ? "" : `, leg ${search.leg}`} and up to 3 good options. If the site won't work, call search_failed.`,
    };
  }
  if (!job.options.length) return { ...state, next: "Nothing was found. Tell the user what failed, and offer to try other dates." };
  const { picks, total, budget, left } = compare(job);
  const failed = searchesOf(job).filter(({ status }) => status === "failed").map(({ label }) => label);
  return {
    ...state,
    ...(needsCompare(job) && {
      cheapest_together: { options: picks.map(({ number }) => number), total: rupees(total), ...(budget && { budget: rupees(budget), ...(left >= 0 ? { under_budget_by: rupees(left) } : { over_budget_by: rupees(-left) }) }) },
    }),
    ...(failed.length && { not_found: failed }),
    ...(job.options.some(({ site }) => SITES[site].noSort) && { note: "Airbnb can't sort by price, so only part of its list was checked. Say “the lowest I saw”, never “the cheapest”." }),
    next: "Tell the user the best option of each kind, and the total if there is one, using these sums and not your own. Then ask which to save to their trip. Mention it if prices leave out taxes. Say if something wasn't found. Call search_save_result for each one they choose. Nothing is booked.",
  };
}

function findSearch(job, kind, leg) {
  const search = searchesOf(job).find((item) => item.kind === kind && (kind === "hotels" || item.leg === (leg || LEGS.there)));
  if (!search) throw new VoiceError("That search isn’t part of this plan. Call search_plan first to add it.");
  return search;
}

/** Keeps what one search found. `site` and `url` come from the tab itself, not from Gemini. */
export function recordOptions(job, { kind, leg, options }, { site, url, now }) {
  const search = findSearch(job, kind, leg);
  let number = job.options.reduce((most, option) => Math.max(most, option.number), 0);
  return {
    ...job,
    results: { ...job.results, [search.key]: { status: "done", tried: search.tried } },
    options: [
      ...job.options.filter((option) => option.key !== search.key),
      ...options.map(({ title, details = "", price, basis }) => ({ number: ++number, key: search.key, kind, title, details, price, basis, site, url, checkedAt: now })),
    ],
  };
}

/** A site that didn't work: one other suitable site is tried, then the search is given up. */
export function failSearch(job, { kind, leg }, enabled) {
  const search = findSearch(job, kind, leg);
  const site = siteFor(search, enabled, job.request);
  const tried = site ? [...search.tried, site] : search.tried;
  const another = siteFor({ ...search, tried }, enabled, job.request);
  return { ...job, results: { ...job.results, [search.key]: { status: another ? "waiting" : "failed", tried } } };
}

export function optionBy(job, number) {
  const option = job.options.find((item) => item.number === number);
  if (!option) throw new VoiceError("There’s no option with that number.");
  return option;
}

const shortDate = (value) => (value ? new Date(`${value}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");

/** The dates an option is for: a stay's first and last, or the day of travel. */
function datesOf(key, { start, end }) {
  if (key.endsWith("-stay")) return `${shortDate(start)} – ${shortDate(end)}`;
  return shortDate(key.endsWith("-back") ? end : start);
}

export const toFind = ({ number: _number, key, site, kind, title, details, price, basis, url, checkedAt }, job) => ({
  id: `${key}:${site}:${title}:${details}`.toLowerCase().replace(/[^\p{L}\p{N}:]+/gu, "-").slice(0, 80),
  kind, title, details: [key.endsWith("-back") ? "Return" : "", datesOf(key, job.details), details].filter(Boolean).join(" · ").slice(0, 200),
  price, basis, url, checkedAt,
});

/** "flights and hotels to Goa, 23 Jan – 27 Jan" */
export function titleOf({ kinds, details }) {
  const what = kinds.map((kind) => NAMES[kind].toLowerCase()).join(kinds.length > 2 ? ", " : " and ");
  const when = details.start ? `, ${shortDate(details.start)}${details.end && !details.one_way ? ` – ${shortDate(details.end)}` : ""}` : "";
  return `${what}${details.to ? ` ${kinds.every((kind) => kind === "hotels") ? "in" : "to"} ${details.to}` : ""}${when}`;
}

export const siteName = (id) => SITES[id].name;
