import { VoiceError } from "../voice/schema.js";

// The only websites the browser extension may work on, how to open a search on
// each, and the pages it has to leave to the user: signing in and paying.

const [FLIGHTS, TRAINS, BUSES, HOTELS] = ["flights", "trains", "buses", "hotels"];
export const KINDS = [FLIGHTS, TRAINS, BUSES, HOTELS];

const pad = (number) => String(number).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2027-01-23" → its parts, or an error the agent can act on. */
function parseDate(value, name = "date") {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  const date = match && new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
  if (!date || date.toISOString().slice(0, 10) !== value) throw new VoiceError(`${name} must be a real date written YYYY-MM-DD.`);
  return { year: match[1], month: match[2], day: match[3], monthName: MONTHS[+match[2] - 1] };
}

function parseCode(value, pattern, what) {
  const code = String(value || "").trim().toUpperCase();
  if (!pattern.test(code)) throw new VoiceError(`Give ${what}.`);
  return code;
}
const airport = (value, end) => parseCode(value, /^[A-Z]{3}$/, `${end} as a 3-letter airport code`);
const station = (value, end) => parseCode(value, /^[A-Z]{1,5}$/, `${end} as an Indian Railways station code`);

function citySlug(value, end) {
  const slug = String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) throw new VoiceError(`Give ${end} as a city name.`);
  return slug;
}

export const SITES = {
  ixigo: {
    name: "ixigo",
    host: "ixigo.com",
    welcome: true,
    note: "Welcomes AI assistants. Flights, trains, buses and hotels.",
    start: {
      flights: "https://www.ixigo.com/flights",
      trains: "https://www.ixigo.com/trains",
      buses: "https://www.ixigo.com/buses",
      hotels: "https://www.ixigo.com/hotels",
    },
    search: {
      flights({ from, to, date, return_date, adults = 1 }) {
        const url = new URL("https://www.ixigo.com/search/result/flight");
        const on = parseDate(date);
        const params = { from: airport(from, "from"), to: airport(to, "to"), date: on.day + on.month + on.year };
        if (return_date) {
          const back = parseDate(return_date, "return_date");
          params.returnDate = back.day + back.month + back.year;
        }
        url.search = new URLSearchParams({ ...params, adults, children: 0, infants: 0, class: "e" });
        return url.href;
      },
      trains({ from, to, date }) {
        const { year, month, day } = parseDate(date);
        return `https://www.ixigo.com/trains/search-pwa/from/${station(from, "from")}/to/${station(to, "to")}/${day}-${month}-${year}`;
      },
    },
    private: /\/(flights|hotels|buses|cabs|trains)\/(v\d\/)?(review|booking|checkout|payment|traveller)|\/(login|signin|mytrips|account|payment|checkout)\b/i,
  },
  makemytrip: {
    name: "MakeMyTrip",
    host: "makemytrip.com",
    welcome: false,
    note: "Hasn’t approved Roam. Its rules ask general bots to stay off most search pages.",
    start: {
      flights: "https://www.makemytrip.com/flights/",
      trains: "https://www.makemytrip.com/railways/",
      buses: "https://www.makemytrip.com/bus-tickets/",
      hotels: "https://www.makemytrip.com/hotels/",
    },
    search: {
      flights({ from, to, date, return_date, adults = 1 }) {
        const leg = (a, b, value, name) => {
          const { year, month, day } = parseDate(value, name);
          return `${a}-${b}-${day}/${month}/${year}`;
        };
        const [a, b] = [airport(from, "from"), airport(to, "to")];
        const itinerary = [leg(a, b, date, "date"), ...(return_date ? [leg(b, a, return_date, "return_date")] : [])].join("_");
        return `https://www.makemytrip.com/flight/search?itinerary=${itinerary}&tripType=${return_date ? "R" : "O"}&paxType=A-${adults}_C-0_I-0&intl=false&cabinClass=E&ccde=IN&lang=eng`;
      },
    },
    private: /\/(flight|hotels?|hotels-international|railways|bus|mbus|cabs?|air|pwa|activities)\/[^?]*(review|booking|checkout|payment|traveller|thankyou|login)|\/(login|signin|payment|checkout|thankyou|air)\b|^\/(mima|account)/i,
  },
  redbus: {
    name: "redBus",
    host: "redbus.in",
    welcome: false,
    note: "Hasn’t approved Roam. Its rules ask bots to stay off some search pages.",
    start: {
      trains: "https://www.redbus.in/railways",
      buses: "https://www.redbus.in/",
      hotels: "https://www.redbus.in/hotels",
    },
    search: {
      buses({ from, to, date }) {
        const { year, day, monthName } = parseDate(date);
        const on = `${day}-${monthName}-${year}`;
        return `https://www.redbus.in/bus-tickets/${citySlug(from, "from")}-to-${citySlug(to, "to")}?onward=${on}&doj=${on}`;
      },
    },
    private: /\/(pay|custinfo|seatlayout\/summary|ticket|profile|login|signin|checkout|payment)\b/i,
  },
  airbnb: {
    name: "Airbnb",
    host: "airbnb.co.in",
    welcome: false,
    note: "Hasn’t approved Roam. Its rules ask bots to stay off its search pages. Places to stay only.",
    noSort: true, // its results can't be put in price order
    start: { hotels: "https://www.airbnb.co.in/" },
    search: {
      hotels({ to, date, return_date, adults = 1 }) {
        const place = String(to || "").trim();
        if (!place) throw new VoiceError("Give to as the city or area to stay in.");
        parseDate(date);
        parseDate(return_date, "return_date");
        if (return_date <= date) throw new VoiceError("return_date, the check-out, must be after date, the check-in.");
        return `https://www.airbnb.co.in/s/${encodeURIComponent(place)}/homes?${new URLSearchParams({ checkin: date, checkout: return_date, adults, currency: "INR" })}`;
      },
    },
    private: /^\/(book|login|login_with_redirect|signup|signup_login|account|account-settings|users|guest|inbox|messaging|messages|trips|wishlists|hosting|payments?|checkout|verify|reservations?|contact_host|forgot_password)\b/i,
  },
};

export const SITE_IDS = Object.keys(SITES);

/** The allowed site an address belongs to, or null. `enabled` is the user's own list. */
export function siteOf(address, enabled = SITE_IDS) {
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  return enabled.find((id) => url.hostname === SITES[id].host || url.hostname.endsWith(`.${SITES[id].host}`)) || null;
}

/** The lowest whole-stay price in text read from a site that can't sort ("₹12,000 for 4 nights"), or null. */
export function lowestStay(text) {
  const prices = [...text.matchAll(/₹\s?([\d,]+) for \d+ nights?/g)].map(([, price]) => Number(price.replace(/,/g, "")));
  return prices.length ? Math.min(...prices) : null;
}

/** Pages for signing in, traveller details or paying, which Roam never reads or touches. */
export function isPrivatePage(address) {
  const id = siteOf(address);
  if (!id) return false;
  const { pathname, hostname } = new URL(address);
  return SITES[id].private.test(pathname) || /^(login|accounts?|secure|pay|payments?|checkout)\./i.test(hostname);
}

/** Where a search opens. `filled` is false when the site has no search link, so the form still needs filling in. */
export function searchAddress({ site, kind, ...details }) {
  const { name, search, start } = SITES[site];
  if (search[kind]) return { url: search[kind](details), filled: true };
  if (start[kind]) return { url: start[kind], filled: false };
  throw new VoiceError(`${name} doesn’t have ${kind}.`);
}
