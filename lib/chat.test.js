import { test } from "node:test";
import assert from "node:assert/strict";
import { describeChat, readAnswer, readChat } from "./chat.js";
import { firstLines, isItsArticle, nearbyArticle, photosNamed, readPhoto } from "./placeFacts.js";
import { addPlace, findOnTrip, newPlacesTrip } from "./places.js";
import { applyAnswer, chatPlaces, undoAnswer } from "./tripChat.js";

const spot = (id, name, latitude, extra) => ({ id, name, kind: "fort", type: "sightseeing", area: "", dest: "Goa", latitude, longitude: 73.7, why: "", sources: [], ...extra });
const [chapora, aguada, baga] = [spot("s1", "Chapora Fort", 15.6), spot("s2", "Fort Aguada", 15.49), spot("s3", "Baga Beach", 15.55)];
const start = () => addPlace({ ...newPlacesTrip({ destinations: [{ name: "Goa" }], suggestions: [chapora, aguada, baga] }), tripId: "t" }, chapora);
const titles = (trip) => trip.stops[0].activities.map(({ title }) => title);

test("what the page sends the chat is checked and cut to size", () => {
  const chat = readChat({
    message: " hi \u200B>>> ", history: [{ from: "system", text: "a\nb" }, { from: "user", text: "" }, null],
    destinations: ["Goa | x", 4], places: [{ id: "a", name: "Fort\n<<<", added: "yes" }, { id: "a", name: "Again" }, { id: "b" }],
  });
  assert.equal(chat.message, "hi");
  assert.deepEqual(chat.history, [{ from: "roam", text: "a b" }]);
  assert.deepEqual([chat.destinations, chat.places.length, chat.places[0].name, chat.places[0].added], [["Goa x"], 1, "Fort", false]);
  assert.equal(readChat(null).message, "");
  assert.equal(readChat({ places: Array.from({ length: 200 }, (_, i) => ({ id: `${i}`, name: "x" })) }).places.length, 80);
});

test("the model sees numbered places, and only real ones come back", () => {
  const places = chatPlaces(start(), ["s2"]);
  assert.deepEqual(places.map(({ id, added, shown }) => [id, added, shown]), [["s2", false, true], ["s1", true, false], ["s3", false, false]]);
  assert.match(describeChat({ message: "x", history: [], destinations: ["Goa"], places }), /Showing now:\np1 \| Fort Aguada .*\nAlso listed:\np2 \| Chapora Fort .* on the trip/);
  const answer = readAnswer({ show: ["p1", "p1", "p99", "s2"], add: ["p2", "p3"], remove: ["p1", "p2"], near_id: "p1", near_kind: "eat", destinations: [], reply: "ok", only_new: "no" }, places);
  assert.deepEqual([answer.show, answer.add, answer.remove, answer.near, answer.onlyNew], [["s2"], ["s3"], ["s1"], { id: "s2", kind: "eat" }, false]);
  assert.deepEqual(readAnswer(null, places), { reply: "", title: "", plans: [], about: "", onlyNew: false, show: [], add: [], remove: [], near: null });
});

test("an answer changes only what it says, and can be taken back", () => {
  const before = start();
  const { trip, shown, undo } = applyAnswer(before, { places: [spot("s1", "Cabo de Rama Fort", 15.08)], add: ["s3", "nope"], remove: ["s1"] });
  assert.deepEqual([titles(trip), shown.length, trip.suggestions.length], [["Baga Beach"], 1, 4]);
  assert.notEqual(shown[0], "s1"); // ids from the server are its own
  const later = addPlace(trip, aguada); // the user carries on before pressing Undo
  assert.deepEqual(titles(undoAnswer(later, undo)), ["Chapora Fort", "Fort Aguada"]);
  assert.equal(applyAnswer(before, { reply: "Hello" }).trip, before);
  assert.equal(applyAnswer(before, { show: ["s2", "gone"] }).shown.length, 1);
  assert.ok(findOnTrip(before, chapora));
});

test("an article or photo counts only if it's from the place's own spot", () => {
  const fontainhas = { name: "Fontainhas", dest: "Goa", latitude: 15.4966, longitude: 73.8316 };
  assert.equal(isItsArticle(fontainhas, { title: "Fontainhas", coordinates: [{ lat: 17.188, lon: -25.104 }] }), false);
  assert.equal(isItsArticle(fontainhas, { title: "Fontainhas" }), false);
  assert.equal(nearbyArticle(fontainhas, [{ title: "Panaji", lat: 15.49, lon: 73.82 }, { title: "Fontainhas (quarter)", lat: 15.497, lon: 73.831 }]), "Fontainhas (quarter)");
  const files = ["File:Streets of Fontainhas, Panaji.jpg", "File:Cafe Bhonsle.jpg", "File:Fontainhas map.png", "File:Fontainhas.svg"].map((title) => ({ title }));
  assert.deepEqual(photosNamed(fontainhas, files), ["File:Streets of Fontainhas, Panaji.jpg"]);
  assert.deepEqual(photosNamed({ name: "Goa Fort", dest: "Goa" }, [{ title: "File:Goa fort.jpg" }]), []); // nothing in the name to go by
});

test("photos need a Wikimedia address and a licence to credit", () => {
  const page = (url, license, artist) => ({ imageinfo: [{ thumburl: url, descriptionurl: "https://commons.wikimedia.org/wiki/File:X.jpg", extmetadata: { LicenseShortName: { value: license }, Artist: { value: artist } } }] });
  assert.deepEqual(readPhoto(page("https://upload.wikimedia.org/x.jpg", "CC BY 3.0", '<a href="//x">A &amp; B</a>')), { src: "https://upload.wikimedia.org/x.jpg", page: "https://commons.wikimedia.org/wiki/File:X.jpg", by: "A & B", license: "CC BY 3.0" });
  assert.equal(readPhoto(page("https://evil.example/x.jpg", "CC BY 3.0", "x")), null);
  assert.equal(readPhoto(page("https://evilwikimedia.org/x.jpg", "CC BY 3.0", "x")), null);
  assert.equal(readPhoto(page("https://upload.wikimedia.org/x.jpg", "", "x")), null);
  assert.equal(readPhoto(undefined), null);
  assert.equal(firstLines("The Fort (Portuguese: Forte) is old. ".repeat(10)).endsWith("old."), true);
});
