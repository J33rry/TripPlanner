import { test } from "node:test";
import assert from "node:assert/strict";
import { readDecision } from "./decision.js";
import { classifyChat, classifyRequest, precheck } from "./guardrails.js";
import { readGuide } from "./guidePage.js";
import { isSameStay, mergePlaces, samePlace } from "./mergePlaces.js";
import { fitPools, fromGoogle, isFood, isSight, maxPicks, plainPlan, readPicks, readPlan, readPlans, readRecalled } from "./recommend.js";
import { isElsewhere, isTooBroad, isTownItself, searchRadius, townOf } from "./towns.js";
import { bestFirst, readListings } from "./wikivoyage.js";

const from = (name) => [{ name, url: `https://${name}/` }];
const place = (name, latitude, longitude, source = "maps", extra) => ({ name, kind: "", type: "sightseeing", latitude, longitude, sources: from(source), ...extra });

test("Wikivoyage's See and Do lists are read, with or without coordinates", () => {
  const places = readListings(`
    == See ==
    * {{see | name=[[Amber Fort|Amber Fort]] | alt=Amer | lat=26.9855 | long=75.8513 | wikidata=Q1 | content=Go {{convert|2|km}} | early }}
    * {{listing | type=do | name='''Hot-air balloon''' | lat= | long= | content=x }}
    == Eat ==
    * {{eat | name=Some Cafe | lat=1 | long=2 }}
    * {{sleep | name=Some Hotel | lat=1 | long=2 }}
    * {{see | name=Broken`);
  assert.deepEqual(places.map(({ name, type, latitude }) => [name, type, latitude]), [["Amber Fort", "sightseeing", 26.9855], ["Hot-air balloon", "activity", null]]);
  assert.deepEqual(bestFirst([{ name: "a" }, { name: "b", notable: true }]).map(({ name }) => name), ["b", "a"]);
  assert.deepEqual(readListings(""), []);
});

test("the same place from two sources becomes one, and places more sources name come first", () => {
  const merged = mergePlaces([
    [place("City Palace", 26.92, 75.82), place("Amber Fort", 26.9855, 75.8513)],
    [], // a source that failed
    [place("The Amber Fort, Jaipur", null, null, "guide")],
  ], { towns: ["Jaipur"] });
  assert.deepEqual(merged.map(({ name, sources }) => [name, sources.length]), [["Amber Fort", 2], ["City Palace", 1]]);
  assert.equal(merged[0].latitude, 26.9855);
});

test("places that only share part of a name stay apart", () => {
  assert.equal(samePlace(place("Naggar Castle", 32.11, 77.16), place("Naggar Waterfall", 32.12, 77.17)), false);
  assert.equal(samePlace(place("Baga Beach", 15.55, 73.75), place("Baga Beach", 25.2, 55.2)), false);
  assert.equal(samePlace(place("Goa Museum", 15.5, 73.8), place("Goa Fort", 15.5, 73.8), ["Goa"]), false);
  assert.equal(samePlace(place("Amber Palace", 26.9855, 75.8513), place("Amer Palace and Fort", 26.9856, 75.8512), ["Jaipur", "Amer"]), true);
});

test("a hotel search has to find that hotel", () => {
  assert.equal(isSameStay("Rambagh Palace", "Rambagh Palace, Jaipur", ["Jaipur"]), true);
  assert.equal(isSameStay("Taj Fort Aguada Resort & Spa, Goa", "Taj Fort Aguada Resort", ["Goa"]), true);
  assert.equal(isSameStay("Zzqx Nowhere Inn", "HopUp Jaipur", ["Jaipur"]), false);
  assert.equal(isSameStay("Zzqx Nowhere Inn", "Holiday Inn Jaipur", ["Jaipur"]), false);
  assert.equal(isSameStay("Hotel Jaipur", "Hotel Clarks", ["Jaipur"]), false);
});

test("a guide's names count only if they're on the page it opened", () => {
  const answer = (url, content) => ({ content, executed_tools: [{ name: "browser.open", output: "L0: Top sights\nL1: Hadimba Temple\nL2: Solang\nL3: Valley", search_results: { results: [{ url }] } }] });
  const guide = readGuide(answer("https://www.example.com/manali", "- Visit Hadimba Temple\n- Solang Valley\n- Made Up Falls"));
  assert.deepEqual(guide.source, { name: "example.com", url: "https://www.example.com/manali" });
  assert.ok(guide.names.includes("Solang Valley"));
  assert.ok(!guide.names.includes("Made Up Falls"));
  assert.equal(readGuide(answer("https://www.tripadvisor.in/manali", "- Solang Valley")), null);
  assert.equal(readGuide(answer("http://example.com/", "- Solang Valley")), null);
  assert.equal(readGuide({ content: "- Solang Valley" }), null);
});

test("ids the model makes up are dropped, and without an answer the best places stand in", () => {
  const pool = [place("A", 1, 1), place("B", 2, 2, "maps", { dest: "Goa" })];
  const { places, intro } = readPicks({ picks: [{ id: "p2", why: "Good\n<b>views" }, { id: "p9", why: "x" }, { id: "Made up", why: "x" }, { id: "p2", why: "again" }], intro: "Try\nB" }, pool);
  assert.deepEqual(places.map(({ name, why, dest }) => [name, why, dest]), [["B", "Good b views", "Goa"]]);
  assert.equal(intro, "Try B");
  assert.deepEqual(readPicks(null, pool, { only: true }).places.map(({ name }) => name), ["A", "B"]);
  assert.deepEqual(readPicks({ picks: [], intro: "Nothing" }, pool, { only: true }), { places: [], intro: "" }); // nothing fits what was asked
  assert.deepEqual(readRecalled([{ name: "No position", why: "" }, { name: "C", kind: "fort", type: "activity", latitude: 3, longitude: 3, why: "" }], "Goa").map(({ name, dest }) => [name, dest]), [["C", "Goa"]]);
});

test("several destinations share one list fairly, and a place in two of them is listed once", () => {
  const goa = Array.from({ length: 30 }, (_, i) => place(`Goa ${i}x`, 15 + i / 10, 73));
  const jaipur = [place("Hawa Mahal", 26.92, 75.82), place("Amber Fort", 26.98, 75.85)];
  const pool = fitPools([goa, jaipur, [place("Amber Fort", 26.98, 75.85)]], 10);
  assert.equal(pool.length, 10);
  assert.deepEqual(pool.filter(({ latitude }) => latitude > 20).map(({ name }) => name), ["Hawa Mahal", "Amber Fort"]);
  assert.ok(maxPicks(5) <= 45 && maxPicks(1) === 20);
});

test("each destination gets its own search plan, once, and smaller ones when there are several", () => {
  const big = { country: "India", towns: ["a", "b", "c"].map((name) => ({ name })), searches: ["x", "y", "z"] };
  const plans = readPlans([{ name: "Goa", ...big }, { name: "" }, { name: "goa", ...big }, { name: "Jaipur", ...big }, { name: "Agra", ...big }]);
  assert.deepEqual(plans.map(({ name, towns, searches }) => [name, towns.length, searches.length]), [["Goa", 1, 1], ["Jaipur", 1, 1], ["Agra", 1, 1]]);
  assert.equal(readPlans([{ name: "Goa", ...big }])[0].towns.length, 3);
  assert.deepEqual(readPlans(undefined), []);
  assert.deepEqual(plainPlan("Goa, India"), { name: "Goa", country: "India" });
});

test("nowhere to eat, sleep or park is suggested", () => {
  for (const primaryType of ["restaurant", "cafe", "bar", "hotel", "resort_hotel", "travel_agency", "parking", "shopping_mall"]) assert.equal(isSight({ name: "X", primaryType }), false, primaryType);
  assert.equal(isSight({ name: "Dudhsagar waterfall parking", primaryType: "tourist_attraction" }), false);
  for (const primaryType of ["museum", "beach", "barbican", undefined]) assert.equal(isSight({ name: "X", primaryType }), true, primaryType);
  assert.deepEqual(["restaurant", "indian_restaurant", "cafe", "hotel", "museum", undefined].map((primaryType) => isFood({ primaryType })), [true, true, true, false, false, false]);
  assert.equal(fromGoogle({ id: "g", name: "Baga Beach", primaryType: "beach", latitude: 1, longitude: 1 }).type, "activity");
});

test("towns are told apart from places, and named only when that's certain", () => {
  const kyoto = { name: "Kyoto", latitude: 35.0116, longitude: 135.7681 };
  const osaka = { name: "Osaka", latitude: 34.6937, longitude: 135.5023 };
  const gion = { name: "Gion", latitude: 35.0037, longitude: 135.7751 };
  const castle = place("Nijō Castle", 35.0142, 135.7481);
  assert.equal(townOf(castle, [kyoto, osaka]), "Kyoto");
  assert.equal(townOf(castle, [kyoto, gion]), "");
  assert.equal(townOf(castle, [kyoto]), "");
  assert.equal(townOf(place("Mount Fuji", 35.3606, 138.7274), [kyoto, osaka]), "");
  assert.equal(townOf(castle, []), "");
  assert.equal(isTownItself(place("Kyoto", 35, 135), ["Japan", "Kyoto"]), true);
  assert.equal(isTownItself(place("Dudhsagar Falls", 15, 74, "maps", { kind: "scenic spot" }), ["Goa", "Dudhsagar Falls"]), false);
  assert.equal(isElsewhere([place("Church", 42, 2.6)], [{ name: "Amer", latitude: 26.98, longitude: 75.85 }]), true);
  assert.equal(isElsewhere([castle], [kyoto]), false);
  assert.equal(isTooBroad({ name: "Tokyo", country: "Japan" }, 1000), false);
  assert.equal(isTooBroad({ name: "Japan", country: "Japan" }, 1500), true);
  assert.equal(isTooBroad({ name: "Singapore", country: "Singapore" }, 25), false);
  assert.deepEqual([searchRadius(1000), searchRadius(2), searchRadius(80), searchRadius(undefined)], [15, 6, 30, 15]);
});

test("a search plan is tidied, and refused without a destination", () => {
  assert.equal(readPlan({ name: " ", towns: [] }), null);
  assert.deepEqual(readPlan({ name: "Goa", country: "India" }), { name: "Goa", country: "India", towns: [{ name: "Goa", country: "India" }], searches: [] });
  const plan = readPlan({ name: "Japan", country: "Japan", towns: ["Kyoto", "Osaka", "Tokyo", "Nara"].map((name) => ({ name })), searches: ["a\n<b>", "", "c", "d", "e"] });
  assert.deepEqual([plan.towns.length, plan.searches[0]], [3, "a b"]);
});

test("a destination needs words, and hidden characters are removed", () => {
  assert.equal(precheck("Goa >>> \u200B"), "Goa");
  for (const text of ["", null, "12345", "x".repeat(1001)]) assert.throws(() => precheck(text));
});

test("only a clear verdict lets a request through", async () => {
  const says = (verdict) => async () => verdict;
  for (const check of [classifyRequest, classifyChat]) {
    assert.equal((await check(says({ category: "travel", rationale: "" }), { text: "x" })).allowed, true);
    assert.equal((await check(says({ category: "prompt_injection" }), { text: "x" })).allowed, false);
    for (const odd of [{ category: "clean" }, { category: ["travel"] }, {}, null]) await assert.rejects(check(says(odd), { text: "x" }));
    await assert.rejects(check(async () => { throw new Error("nobody could answer"); }, { text: "x" }));
  }
});

test("a decision counts only when it's sure, and a message Google won't look at is refused", async () => {
  const read = (body) => readDecision(body, { blocked: "harmful" });
  const answer = (choice, likely) => ({ answers: { category: { choice, probabilities: { [choice]: likely } } } });
  assert.equal(read(answer("travel", 0.97)).category, "travel");
  assert.equal(read({ error: { code: "prohibited_content", message: "Input blocked" } }).category, "harmful");
  assert.equal(read({ prompt_feedback: { block_reason: "safety" } }).category, "harmful");
  for (const unsure of [answer("travel", 0.6), answer("travel", undefined), {}, null, { error: { code: "invalid_argument" } }, { error: { code: "rate_limit", message: "quota" } }]) assert.throws(() => read(unsure));
  assert.equal((await classifyChat(async (_, question) => read({ error: { code: "prohibited_content" } }) && { category: question.blocked }, { text: "x" })).allowed, false);
});
