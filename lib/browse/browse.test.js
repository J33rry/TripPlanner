import { test } from "node:test";
import assert from "node:assert/strict";
import { refuseClick, refuseField } from "./guard.js";
import { buildRequest, findsOf, parsePriceSearch, readFind, readRequest, shareableAddress, withFind, withoutFind } from "./handoff.js";
import { checklist, compare, createJob, failSearch, guide, missingDetails, optionBy, recordOptions, toFind, updateJob } from "./job.js";
import { isPrivatePage, lowestStay, searchAddress, siteOf } from "./sites.js";
import { ASSISTANT_TOOLS, assistantDeclarations, createPageGuard, parseBrowseCall } from "./tools.js";
import { APP_TOOLS } from "../voice/tools.js";
import { keepProgress } from "../tripProgress.js";
import { VoiceError } from "../voice/schema.js";

test("search links carry the route and date in each site's own format", () => {
  const trip = { from: "del", to: "GOI", date: "2027-01-23" };
  const ixigo = new URL(searchAddress({ site: "ixigo", kind: "flights", ...trip, return_date: "2027-01-27", adults: 2 }).url);
  assert.deepEqual(
    ["from", "to", "date", "returnDate", "adults"].map((key) => ixigo.searchParams.get(key)),
    ["DEL", "GOI", "23012027", "27012027", "2"]
  );
  assert.match(searchAddress({ site: "makemytrip", kind: "flights", ...trip, return_date: "2027-01-27" }).url, /itinerary=DEL-GOI-23\/01\/2027_GOI-DEL-27\/01\/2027&tripType=R/);
  assert.match(searchAddress({ site: "ixigo", kind: "trains", from: "NDLS", to: "MFP", date: "2027-01-13" }).url, /from\/NDLS\/to\/MFP\/13-01-2027$/);
  assert.match(searchAddress({ site: "redbus", kind: "buses", from: "Delhi", to: "Jaipur", date: "2027-01-23" }).url, /delhi-to-jaipur\?onward=23-Jan-2027/);
  assert.equal(searchAddress({ site: "ixigo", kind: "hotels" }).filled, false);
});

test("Airbnb searches take a place, both dates and guests", () => {
  const stay = { site: "airbnb", kind: "hotels", to: "North Goa", date: "2027-01-23", return_date: "2027-01-27", adults: 2 };
  const url = searchAddress(stay).url;
  assert.equal(url, "https://www.airbnb.co.in/s/North%20Goa/homes?checkin=2027-01-23&checkout=2027-01-27&adults=2&currency=INR");
  assert.equal(siteOf(url), "airbnb");
  assert.equal(isPrivatePage(url), false);
  assert.equal(isPrivatePage("https://www.airbnb.co.in/rooms/123?adults=2"), false);
  for (const path of ["book/stays/123", "login", "guest/inbox", "trips/v1", "contact_host/1/send_message"]) assert.equal(isPrivatePage(`https://www.airbnb.co.in/${path}`), true, path);
  for (const bad of [{ return_date: undefined }, { return_date: "2027-01-23" }, { to: "" }]) assert.throws(() => searchAddress({ ...stay, ...bad }), VoiceError);
  assert.throws(() => searchAddress({ ...stay, kind: "flights" }), VoiceError);
});

test("missing or made-up search details are refused", () => {
  for (const bad of [{ from: "Delhi", to: "GOI", date: "2027-01-23" }, { from: "DEL", to: "GOI", date: "2027-02-30" }, { from: "DEL", to: "GOI" }]) {
    assert.throws(() => searchAddress({ site: "ixigo", kind: "flights", ...bad }), VoiceError);
  }
  assert.throws(() => searchAddress({ site: "redbus", kind: "flights" }), VoiceError);
});

test("only the allowed sites count, and only when switched on", () => {
  assert.equal(siteOf("https://www.redbus.in/bus-tickets/a-to-b"), "redbus");
  assert.equal(siteOf("https://www.redbus.in/", ["ixigo"]), null);
  for (const address of ["https://evil-ixigo.com/", "https://ixigo.com.evil.net/", "http://www.ixigo.com/", "chrome://settings", "nonsense"]) {
    assert.equal(siteOf(address), null, address);
  }
});

test("sign-in, traveller and payment pages are private; search pages aren't", () => {
  for (const address of [
    "https://www.ixigo.com/flights/review/abc", "https://www.ixigo.com/trains/booking/1", "https://www.makemytrip.com/flight/review/?x=1",
    "https://www.makemytrip.com/hotels/hotel-review/", "https://www.redbus.in/Pay/PaymentDetails", "https://www.redbus.in/custinfo",
  ]) assert.equal(isPrivatePage(address), true, address);
  for (const address of [
    searchAddress({ site: "ixigo", kind: "flights", from: "DEL", to: "GOI", date: "2027-01-23" }).url,
    searchAddress({ site: "makemytrip", kind: "flights", from: "DEL", to: "GOI", date: "2027-01-23" }).url,
    "https://www.ixigo.com/trains/search-pwa/from/NDLS/to/MFP/13-01-2027", "https://www.makemytrip.com/hotels/hotel-listing/?checkin=1",
    "https://www.redbus.in/bus-tickets/delhi-to-jaipur",
  ]) assert.equal(isPrivatePage(address), false, address);
});

test("buying, signing in and moving on are never pressed", () => {
  for (const label of ["Book", "BOOK NOW", "Book ₹5,400", "Pay now", "Proceed to Pay", "Log in/Sign up", "Login or Create Account", "Continue", "Continue to payment", "Reserve", "Get OTP", "Request to book", "Message host", "Contact the host", "Continue with Google"]) {
    assert.ok(refuseClick(label), label);
  }
  for (const label of ["Search", "Search flights", "View seats", "Non-Stop", "Booking for women", "Cheapest ₹5,400", "AC (71)", "Book Visa", "Flight details", "Free Cancellation (53)", "Next day", "View prices", "Hotels"]) {
    assert.equal(refuseClick(label), null, label);
  }
});

test("personal fields are never filled in", () => {
  for (const field of [{ type: "password" }, { type: "tel" }, { label: "Enter Mobile Number" }, { label: "Card Number" }, { label: "IRCTC User ID" }, { autocomplete: "cc-number" }, { label: "Enter OTP" }]) {
    assert.ok(refuseField(field), JSON.stringify(field));
  }
  for (const field of [{ type: "text", label: "From" }, { label: "Enter city or hotel" }, { label: "Destination" }, { label: "Company or bus operator" }]) {
    assert.equal(refuseField(field), null, JSON.stringify(field));
  }
});

test("there is no action for booking, paying or signing in", () => {
  assert.equal(assistantDeclarations.length, Object.keys(ASSISTANT_TOOLS).length);
  assert.ok(!Object.keys(ASSISTANT_TOOLS).some((name) => /book|pay|login|sign/.test(name)));
  assert.throws(() => parseBrowseCall("web_search", { site: "example.com", kind: "flights" }), VoiceError);
  assert.deepEqual(parseBrowseCall("web_click", { item: "4" }), { item: 4 });
});

test("app and website actions never share a name, and every name says which it is", () => {
  const web = Object.keys(ASSISTANT_TOOLS).filter((name) => !Object.hasOwn(APP_TOOLS, name));
  assert.equal(web.length + Object.keys(APP_TOOLS).length, Object.keys(ASSISTANT_TOOLS).length);
  for (const name of Object.keys(APP_TOOLS)) assert.match(name, /^(trip|app)_/);
  for (const name of web) assert.match(name, /^(web|search|panel)_|^end_conversation$/);
  assert.ok(Object.keys(ASSISTANT_TOOLS).length <= 34);
});

test("after a web page is read, trips stay as they are until the user speaks", () => {
  const guard = createPageGuard();
  guard.check("trip_delete");
  guard.ran("search_plan");
  guard.check("trip_delete");
  guard.ran("web_read");
  for (const name of ["trip_delete", "trip_edit_activity", "trip_undo", "trip_plan", "search_save_result"]) assert.throws(() => guard.check(name), /say yes/, name);
  for (const name of ["web_click", "trip_read", "app_show", "search_record"]) guard.check(name);
  guard.userSpoke();
  guard.check("trip_delete");
});

// ---------- Between Roam and the extension ----------

const trip = { tripId: "t1", tripTitle: "Goa break", destination: { name: "Goa" }, stops: [1, 2, 3, 4, 5].map((day) => ({ day, date: `Day ${day}` })) };
const find = { id: "f1", kind: "flights", title: "IndiGo 6E1", details: "", price: 5400, basis: "per_person", url: "https://www.ixigo.com/search?from=DEL", checkedAt: 1 };

test("a request carries the trip, and what the user said wins", () => {
  const request = buildRequest(trip, { request: "find flights", kinds: ["flights", "flights"] }, { id: "r", today: "2026-12-19" });
  assert.deepEqual(request, { id: "r", tripId: "t1", tripTitle: "Goa break", request: "find flights", kinds: ["flights"], to: "Goa", days: 5 });
  const dated = { ...trip, stops: [{ date: "2027-01-23" }, { date: "2027-01-27" }] };
  assert.equal(buildRequest(dated, { request: "x", kinds: ["hotels"] }, { id: "r", today: "2026-12-19" }).end, "2027-01-27");
  assert.equal(buildRequest(dated, { request: "x", kinds: ["hotels"] }, { id: "r", today: "2028-01-01" }).start, undefined);
  const past = buildRequest(trip, { request: "x", kinds: ["trains"], start: "2026-01-23" }, { id: "r", today: "2026-12-19" });
  assert.deepEqual([past.start, past.end, createJob(past).details.end], ["2027-01-23", undefined, "2027-01-27"]);
  assert.equal(buildRequest(trip, { request: "x", kinds: ["yachts"] }, { id: "r", today: "2026-12-19" }), null);
  assert.equal(readRequest({ ...request, kinds: [], evil: 1 }), null);
});

test("only well-formed finds with allowed links stay on a trip", () => {
  for (const url of ["javascript:alert(1)", "https://evil.com/", "http://www.ixigo.com/"]) assert.equal(readFind({ ...find, url }), null, url);
  const saved = withFind(withFind(trip, find), { ...find, price: 5000 });
  assert.deepEqual(findsOf(saved).map(({ price }) => price), [5000]);
  assert.deepEqual(findsOf({ finds: [find, { junk: true }, null] }), [find]);
  assert.deepEqual(withoutFind(saved, "f1").finds, []);
  assert.equal(shareableAddress("https://www.ixigo.com/a?from=DEL&sessionToken=x&userId=9#y"), "https://www.ixigo.com/a?from=DEL");
});

test("finds stay on the trip when the AI reworks it, and aren't sent to it", () => {
  const before = { ...withFind(trip, find), stops: [], packingList: [] };
  assert.deepEqual(keepProgress(before, { stops: [], packingList: [] }).finds, [find]);
});

test("typed price searches are told apart from changes to the plan", () => {
  assert.deepEqual(parsePriceSearch("Find flights and a hotel for this trip under ₹25,000"), { request: "Find flights and a hotel for this trip under ₹25,000", kinds: ["flights", "hotels"], budget: 25000 });
  assert.equal(parsePriceSearch("show me trains under 2k").budget, 2000);
  for (const text of ["Make day 2 more relaxed", "Find a nicer hotel for day 2", "Add a bus tour", "Show more museums", "Swap the hotel", "Get rid of the beach"]) assert.equal(parsePriceSearch(text), null, text);
});

test("the checklist asks, searches, tries another site, adds up and waits for a choice", () => {
  const all = ["ixigo", "makemytrip", "redbus"];
  let job = createJob({ id: "j", tripId: "t1", request: "x", kinds: ["hotels", "flights"], to: "Goa", days: 5, budget: 25000 });
  assert.deepEqual(missingDetails(job), ["from", "start", "adults"]);
  assert.match(guide(job, all).next, /leave end out/);
  assert.deepEqual(missingDetails({ ...job, details: { to: "Goa" } }), ["from", "start", "end", "adults"]);
  job = updateJob(job, { from: "Delhi", start: "2027-01-23", adults: 2 });
  assert.equal(job.details.end, "2027-01-27"); // from the trip's length
  assert.deepEqual(checklist(job).map(({ label, state }) => `${label}:${state}`), ["Trip details:done", "Flights:now", "Flights back:waiting", "Hotels:waiting", "Compare with budget:waiting", "Your choice:waiting"]);

  const at = { site: "ixigo", url: find.url, now: 1 };
  job = recordOptions(job, { kind: "flights", options: [{ title: "A", price: 6000, basis: "per_person" }, { title: "B", price: 5000, basis: "per_person" }] }, at);
  assert.match(guide(job, all).next, /Goa to Delhi on 2027-01-27.*on ixigo/);
  job = failSearch(job, { kind: "flights", leg: "back" }, all);
  assert.match(guide(job, all).next, /on makemytrip/);
  job = failSearch(job, { kind: "flights", leg: "back" }, all);
  job = recordOptions(job, { kind: "hotels", options: [{ title: "H", price: 2000, basis: "per_night" }] }, at);
  const { total, left } = compare(job);
  assert.deepEqual([total, left], [5000 * 2 + 2000 * 4, 7000]);
  assert.deepEqual(guide(job, all).not_found, ["Flights back"]);
  assert.equal(checklist(job).at(-1).state, "now");
  assert.ok(readFind(toFind(optionBy(job, 2), job)));
  assert.equal(updateJob(job, { adults: 3 }).options.length, 0);
  assert.equal(updateJob(job, { start: "2027-02-01" }).details.end, "2027-02-05");
  assert.throws(() => updateJob(job, { end: "2027-01-20" }), VoiceError);
  assert.throws(() => optionBy(job, 9), VoiceError);
});

test("a site the user names goes first, and only one other is tried", () => {
  const all = ["ixigo", "makemytrip", "redbus", "airbnb"];
  const search = parsePriceSearch("Find an Airbnb for this trip");
  assert.deepEqual(search.kinds, ["hotels"]);
  let job = createJob({ id: "j", ...search, to: "Goa", start: "2027-01-23", end: "2027-01-27", adults: 2 });
  assert.match(guide(job, all).next, /on airbnb/);
  assert.match(guide(job, all).next, /can't sort by price/);
  const noted = recordOptions(job, { kind: "hotels", options: [{ title: "Flat", price: 9369, basis: "total" }] }, { site: "airbnb", url: "https://www.airbnb.co.in/s/Goa/homes", now: 1 });
  assert.match(guide(noted, all).note, /lowest I saw/);
  assert.equal(lowestStay("₹17,705 [25 ₹12,000 ₹12,000 for 4 nights, originally ₹17,705] ₹9,369 for 4 nights"), 9369);
  assert.equal(lowestStay("nothing"), null);
  job = failSearch(job, { kind: "hotels" }, all);
  assert.match(guide(job, all).next, /on ixigo/);
  assert.equal(checklist(failSearch(job, { kind: "hotels" }, all))[1].state, "failed");
});

test("options are checked one by one", () => {
  const option = { title: "IndiGo", price: 5400, basis: "per_person" };
  assert.equal(parseBrowseCall("search_record", { kind: "flights", options: [option] }).options[0].price, 5400);
  assert.throws(() => parseBrowseCall("search_record", { kind: "flights", options: [{ ...option, basis: "maybe" }] }), VoiceError);
  assert.throws(() => parseBrowseCall("search_record", { kind: "flights", options: [option, option, option, option] }), VoiceError);
});
