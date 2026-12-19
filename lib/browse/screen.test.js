import { test } from "node:test";
import assert from "node:assert/strict";
import { currentExchange, MAX_HISTORY, optionParts, withExchange } from "./screen.js";

test("only the latest request and its answer are shown", () => {
  const lines = [
    { id: 1, who: "you", text: "Plan Goa" },
    { id: 2, who: "roam", text: "Done." },
    { id: 3, who: "you", text: "Find flights" },
    { id: 4, who: "roam", text: "Checking ixigo." },
    { id: 5, who: "roam", text: "IndiGo is cheapest." },
  ];
  assert.deepEqual(currentExchange(lines), { id: 3, request: "Find flights", response: "Checking ixigo. IndiGo is cheapest." });
  assert.deepEqual(currentExchange(lines.slice(0, 3)), { id: 3, request: "Find flights", response: "" });
  assert.deepEqual(currentExchange([]), { id: 0, request: "", response: "" });
});

test("times and duration are picked out of an option's details", () => {
  assert.deepEqual(optionParts({ details: "18:50 → 21:20 · 2h 30m · Non-stop" }), { depart: "18:50", arrive: "21:20", duration: "2h 30m", notes: ["Non-stop"] });
  assert.deepEqual(optionParts({ details: "Return · 27 Jan · 22:00 - 06:30" }).notes, ["Return", "27 Jan", "22:00 - 06:30"]);
  assert.deepEqual(optionParts({ details: "22:00 – 06:30 +1, AC sleeper" }), { depart: "22:00", arrive: "06:30 +1", duration: undefined, notes: ["AC sleeper"] });
  assert.equal(optionParts({ depart: "07:00", details: "" }).depart, "07:00");
});

test("history keeps one entry per exchange, newest first, up to a limit", () => {
  let history = withExchange([], { key: "a", at: 1, response: "" });
  history = withExchange(history, { key: "a", at: 2, response: "Done." });
  assert.deepEqual(history, [{ key: "a", at: 1, response: "Done." }]);
  for (let i = 0; i < MAX_HISTORY + 5; i++) history = withExchange(history, { key: String(i), at: i });
  assert.equal(history.length, MAX_HISTORY);
  assert.equal(history[0].key, String(MAX_HISTORY + 4));
});
