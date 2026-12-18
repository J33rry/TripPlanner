import { test } from "node:test";
import assert from "node:assert/strict";
import { functionDeclarations, parseCall, VOICE_TOOLS, VoiceError } from "./tools.js";
import { TRIP_EDITS } from "./tripEdits.js";
import { describeApp } from "./context.js";
import { keepProgress } from "../tripProgress.js";

const activity = (id, title, extra) => ({ id, title, description: "", location: title, cost: "", completed: false, ...extra });
const trip = () => ({
  tripId: "t",
  tripTitle: "Lisbon",
  stops: [
    { id: "day-1", day: 1, activities: [activity("act-0", "Museum"), activity("act-1", "Lunch"), activity("act-2", "Market")] },
    { id: "day-2", day: 2, activities: [activity("act-3", "Beach")] },
    { id: "day-3", day: 3, activities: [activity("act-4", "Fado")] },
  ],
  packingList: [{ text: "Sunscreen", checked: false }, { text: "Rain jacket", checked: false }, { text: "Denim jacket", checked: false }],
});
const freeze = (value) => {
  if (value && typeof value === "object") Object.values(Object.freeze(value)).forEach(freeze);
  return value;
};
const edit = (name, args, from = trip()) => TRIP_EDITS[name](freeze(from), parseCall(name, args));
const titles = (result, index) => result.trip.stops[index].activities.map((item) => item.title);

test("every action is declared to Gemini with its required arguments", () => {
  assert.equal(functionDeclarations.length, Object.keys(VOICE_TOOLS).length);
  const move = functionDeclarations.find((item) => item.name === "move_activity");
  assert.deepEqual(move.parameters.required, ["activity_id", "position"]);
  assert.equal(move.behavior, "BLOCKING");
  assert.ok(!JSON.stringify(functionDeclarations).includes('"optional"'));
});

test("calls are checked: unknown actions and bad arguments are refused", () => {
  assert.throws(() => parseCall("share_trip", {}), VoiceError);
  assert.throws(() => parseCall("toString", {}), VoiceError);
  assert.throws(() => parseCall("remove_day", {}), VoiceError);
  assert.throws(() => parseCall("go_to", { place: "admin" }), VoiceError);
  assert.throws(() => parseCall("draft_expense", { description: "Dinner", amount: -5 }), VoiceError);
  assert.deepEqual(parseCall("remove_day", { day: "2", extra: 1 }), { day: 2 });
});

test("activities can be moved, removed, marked and corrected", () => {
  assert.deepEqual(titles(edit("move_activity", { activity_id: "act-2", position: 1 }), 0), ["Market", "Museum", "Lunch"]);
  const moved = edit("move_activity", { activity_id: "act-0", position: 99, day: 2 });
  assert.deepEqual([titles(moved, 0), titles(moved, 1)], [["Lunch", "Market"], ["Beach", "Museum"]]);
  assert.deepEqual(titles(edit("remove_activity", { activity_id: "act-0" }), 0), ["Lunch", "Market"]);
  assert.equal(edit("mark_activity", { activity_id: "act-1", done: true }).trip.stops[0].activities[1].completed, true);
  const updated = edit("update_activity", { activity_id: "act-1", cost: "€20" }).trip.stops[0].activities[1];
  assert.deepEqual([updated.title, updated.cost], ["Lunch", "€20"]);
  assert.throws(() => edit("remove_activity", { activity_id: "act-99" }), /get_app_state/);
  assert.throws(() => edit("update_activity", { activity_id: "act-1" }), VoiceError);
});

test("days go by the number shown, even after one was deleted", () => {
  const gap = edit("remove_day", { day: 2 }).trip;
  assert.deepEqual(gap.stops.map((stop) => stop.day), [1, 3]);
  assert.throws(() => edit("remove_day", { day: 2 }, gap), /days 1, 3/);
  const moved = edit("move_day", { day: 3, position: 1 }, gap).trip;
  assert.deepEqual(moved.stops.map((stop) => [stop.id, stop.day]), [["day-3", 1], ["day-1", 2]]);
  const last = edit("remove_day", { day: 3 }, gap).trip;
  assert.throws(() => edit("remove_day", { day: 1 }, last), /only day/);
});

test("packing items match loosely, but never by guessing", () => {
  assert.equal(edit("pack_items", { items: ["sunscreen"], packed: true }).trip.packingList[0].checked, true);
  assert.equal(edit("pack_items", { items: ["rain"], packed: true }).trip.packingList[1].checked, true);
  assert.throws(() => edit("pack_items", { items: ["jacket"], packed: true }), /Ask which one/);
  const added = edit("add_packing_items", { items: ["Hat", "hat", "Sunscreen"] }).trip.packingList;
  assert.deepEqual(added.slice(3), [{ text: "Hat", checked: false }]);
});

test("reworking a trip keeps what was ticked off", () => {
  const before = trip();
  before.stops[0].activities[1].completed = true;
  before.packingList[0].checked = true;
  const after = keepProgress(before, {
    stops: [
      { day: 1, activities: [activity("act-0", "Gallery")] },
      { day: 2, activities: [activity("act-1", "lunch "), activity("act-2", "Lunch")] },
    ],
    packingList: ["Sunscreen", "Hat"],
  });
  assert.deepEqual(after.stops.flatMap((stop) => stop.activities.map((item) => item.completed)), [false, true, false]);
  assert.deepEqual(after.packingList, [{ text: "Sunscreen", checked: true }, { text: "Hat", checked: false }]);
});

test("the agent's view of the app has ids and no account details", () => {
  const state = describeApp({
    screen: "home", trip: trip(), viewOnly: true, panel: "itinerary", signedIn: true, today: "2026-12-18",
    saved: [{ id: "s1", title: "Tokyo", owned: false, teamId: "secret-team", data: { destination: { name: "Tokyo" }, stops: [1, 2] } }],
  });
  assert.equal(state.openTrip.days[0].activities[0].id, "act-0");
  assert.match(state.openTrip.access, /view only/);
  assert.deepEqual(state.savedTrips, [{ id: "s1", title: "Tokyo", place: "Tokyo", days: 2, sharedByFriend: true }]);
});
