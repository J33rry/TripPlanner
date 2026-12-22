import { test } from "node:test";
import assert from "node:assert/strict";
import { addPlace, findOnTrip, hasDays, nearbyAnchors, newPlacesTrip, removePlace, suggestionsOf } from "./places.js";
import { tripSize } from "./tripDisplay.js";

const fort = { id: "s1", name: "Fort Aguada", kind: "fort", type: "sightseeing", area: "", latitude: 15.49, longitude: 73.77, why: "Sea views.", sources: [{ name: "Google Maps", url: "https://www.google.com/maps" }] };
const beach = { ...fort, id: "s2", name: "Baga Beach", type: "activity", latitude: 15.55, longitude: 73.75 };
const start = () => newPlacesTrip({ destination: { name: "Goa", country: "India", latitude: 15.5, longitude: 73.8 }, suggestions: [fort, beach], origin: "Delhi" });

test("ticking a place adds it once, and unticking removes it", () => {
  const trip = start();
  const picked = addPlace(addPlace(addPlace(trip, fort), beach), fort);
  assert.deepEqual(picked.stops[0].activities.map(({ title }) => title), ["Fort Aguada", "Baga Beach"]);
  assert.equal(trip.stops[0].activities.length, 0); // the original isn't changed
  assert.equal(findOnTrip(removePlace(picked, fort), fort), undefined);
  assert.equal(removePlace(picked, fort).stops[0].activities.length, 1);
  assert.deepEqual([hasDays(picked), tripSize(picked), tripSize(addPlace(trip, fort)), picked.origin.name], [false, "2 places", "1 place", "Delhi"]);
});

test("trips from before still have days, and a place joins the day it's near", () => {
  const old = { tripTitle: "Old", stops: [{ id: "a", day: 1, activities: [{ id: "x", title: "Lunch", location: "Cafe" }] }, { id: "b", day: 2, activities: [] }] };
  assert.deepEqual([hasDays(old), tripSize(old)], [true, "2 days"]);
  assert.equal(addPlace(old, fort, { nearId: "x" }).stops[0].activities.length, 2);
  assert.equal(addPlace(old, fort).stops[1].activities.length, 1);
  assert.deepEqual(suggestionsOf(old), []);
});

test("suggestions on someone else's trip are checked before they're shown", () => {
  const bad = [null, { ...fort, name: "" }, { ...fort, latitude: 900 }, { ...fort, id: "s3", sources: [{ name: "x", url: "javascript:alert(1)" }, fort.sources[0]] }];
  const read = suggestionsOf({ suggestions: bad });
  assert.deepEqual(read.map(({ id, sources }) => [id, sources.length]), [["s3", 1]]);
});

test("things nearby can start from any placed stop or saved hotel, once each", () => {
  const picked = addPlace(start(), fort);
  picked.stops[0].activities.push({ id: "bus", title: "Bus", type: "transport", latitude: 1, longitude: 1 }, { id: "x", title: "No position" });
  picked.bookings = [{ id: "h", kind: "hotel", title: "Sea View" }, { id: "f", kind: "flight", title: "IndiGo" }];
  picked.finds = [{ id: "g", kind: "hotels", title: "sea view", price: 1, basis: "total", url: "https://www.ixigo.com/hotels", checkedAt: 1 }];
  const anchors = nearbyAnchors(picked);
  assert.deepEqual(anchors.map(({ name }) => name), ["Fort Aguada", "Sea View"]);
  assert.equal(anchors[0].activityId, picked.stops[0].activities[0].id);
  assert.equal(anchors[1].latitude, undefined);
});
