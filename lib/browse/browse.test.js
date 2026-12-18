import { test } from "node:test";
import assert from "node:assert/strict";
import { refuseClick, refuseField } from "./guard.js";
import { isPrivatePage, searchAddress, siteOf } from "./sites.js";
import { browseDeclarations, BROWSE_TOOLS, parseBrowseCall } from "./tools.js";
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
  for (const label of ["Book", "BOOK NOW", "Book ₹5,400", "Pay now", "Proceed to Pay", "Log in/Sign up", "Login or Create Account", "Continue", "Continue to payment", "Reserve", "Get OTP", "Continue with Google"]) {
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
  assert.equal(browseDeclarations.length, Object.keys(BROWSE_TOOLS).length);
  assert.ok(!Object.keys(BROWSE_TOOLS).some((name) => /book|pay|login|sign/.test(name)));
  assert.throws(() => parseBrowseCall("open_search", { site: "example.com", kind: "flights" }), VoiceError);
  assert.deepEqual(parseBrowseCall("click", { item: "4" }), { item: 4 });
});
