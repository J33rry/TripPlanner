import { test } from "node:test";
import assert from "node:assert/strict";
import { bookingProblem, bookingsOf, draftFromFind, fileProblem, filesOf, fileType, readBooking, withBooking, withoutBooking, withoutPrivate } from "./bookings.js";
import { describeTrip } from "./voice/context.js";

const ticket = { id: "file1", name: "ticket.pdf", size: 1000 };
const flight = { id: "b1", kind: "flight", title: "IndiGo 6E 2134", start: "2027-01-23", end: "", cost: "₹5,400", reference: "SECRETPNR", notes: "Seat 12A", files: [ticket] };
const trip = { tripTitle: "Goa", destination: { name: "Goa" }, origin: { name: "Delhi" }, stops: [], packingList: [] };

test("bookings are kept by date, replaced by id, and removed", () => {
  const hotel = { ...flight, id: "b2", kind: "hotel", title: "Hotel", start: "2027-01-20", files: [] };
  const undated = { ...hotel, id: "b3", start: "" };
  const saved = [undated, flight, hotel].reduce(withBooking, trip);
  assert.deepEqual(bookingsOf(saved).map(({ id }) => id), ["b2", "b1", "b3"]);
  assert.equal(bookingsOf(withBooking(saved, { ...flight, title: "Changed" })).find(({ id }) => id === "b1").title, "Changed");
  assert.equal(bookingsOf(withoutBooking(saved, "b1")).length, 2);
  assert.deepEqual(filesOf(saved), [ticket]);
  assert.deepEqual(filesOf(undefined), []);
});

test("malformed bookings and files on someone else's trip are left out", () => {
  assert.equal(readBooking({ ...flight, kind: "yacht" }), null);
  assert.equal(readBooking({ ...flight, start: "2027-13-45" }), null);
  assert.deepEqual(bookingsOf({ bookings: [null, { junk: 1 }, flight] }), [flight]);
  const files = [ticket, { id: "../../x", name: "a.pdf", size: 1 }, { id: "x", name: "page.html", size: 1 }];
  assert.deepEqual(readBooking({ ...flight, files }).files, [ticket]);
});

test("files are only ever opened as documents or pictures", () => {
  assert.deepEqual(["a.PDF", "b.jpeg", "c.html", "d.pdf.svg", "pdf", ""].map(fileType), ["application/pdf", "image/jpeg", null, null, null, null]);
  assert.equal(fileProblem({ name: "a.pdf", size: 10 }, 5), "");
  assert.match(fileProblem({ name: "a.exe", size: 10 }, 1), /isn’t a PDF/);
  assert.match(fileProblem({ name: "a.pdf", size: 11 * 1024 * 1024 }, 1), /over 10 MB/);
  assert.match(fileProblem({ name: "a.pdf", size: 10 }, 6), /up to 5/);
});

test("the form says what needs fixing", () => {
  assert.equal(bookingProblem(flight), "");
  assert.match(bookingProblem({ ...flight, title: " " }), /name/);
  assert.match(bookingProblem({ ...flight, end: "2027-01-01" }), /ends before/);
});

test("a search result fills in the form", () => {
  const draft = draftFromFind({ id: "f", kind: "hotels", title: "Sea View", details: "Breakfast", price: 2400, basis: "per_night" });
  assert.deepEqual(draft, { kind: "hotel", title: "Sea View", cost: "₹2,400 per night", notes: "Breakfast" });
});

test("bookings stay out of share links and invites, and the assistant sees only what and when", () => {
  const saved = withBooking(trip, flight);
  const shown = withoutPrivate(saved);
  assert.equal(shown.tripTitle, "Goa");
  assert.ok(!("bookings" in shown) && !("origin" in shown));
  assert.deepEqual(describeTrip(saved).booked, [{ kind: "flight", title: "IndiGo 6E 2134", start: "2027-01-23", end: undefined }]);
  assert.ok(!/SECRETPNR|12A|ticket\.pdf|5,400/.test(JSON.stringify(describeTrip(saved))));
});
