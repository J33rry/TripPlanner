// What the trip chat's answers do to a trip. The page asks app/api/chat, and
// everything here is plain code, so a bad answer can't do anything else.
import { addPlace, addSuggestions, findOnTrip, removePlace, suggestionsOf } from "./places.js";

const activitiesOf = (trip) => trip.stops.flatMap((stop) => stop.activities);

/** The places the chat can talk about: suggestions, then anything else on the trip. The ones on screen come first. */
export function chatPlaces(trip, shownIds = null) {
  const suggested = suggestionsOf(trip);
  const matched = new Set();
  const places = suggested.map((place) => {
    const stop = findOnTrip(trip, place);
    if (stop) matched.add(stop.id);
    return { id: place.id, name: place.name, kind: place.kind || place.type, dest: place.dest, added: Boolean(stop), shown: !shownIds || shownIds.includes(place.id) };
  });
  const others = activitiesOf(trip)
    .filter((activity) => !matched.has(activity.id))
    .map((activity) => ({ id: activity.id, name: activity.title, kind: activity.type, dest: "", added: true, shown: false }));
  const rank = (place) => (place.shown ? 0 : place.added ? 1 : 2);
  return [...places, ...others].sort((a, b) => rank(a) - rank(b));
}

/**
 * Applies an answer. Returns the trip (the same one if nothing changed), the ids
 * to show, and what `undoAnswer` needs to take the additions and removals back.
 */
export function applyAnswer(trip, { places = [], show = [], add = [], remove = [] }) {
  const { trip: listed, ids } = places.length ? addSuggestions(trip, places) : { trip, ids: [] };
  const byId = new Map(suggestionsOf(listed).map((place) => [place.id, place]));
  let next = listed;

  const removed = [];
  for (const id of remove) {
    const activity = byId.has(id) ? findOnTrip(next, byId.get(id)) : activitiesOf(next).find((item) => item.id === id);
    const stop = activity && next.stops.find((item) => item.activities.includes(activity));
    if (!stop) continue;
    removed.push({ stopId: stop.id, index: stop.activities.indexOf(activity), activity });
    next = { ...next, stops: next.stops.map((item) => (item === stop ? { ...item, activities: item.activities.filter((other) => other !== activity) } : item)) };
  }
  const added = add.map((id) => byId.get(id)).filter((place) => place && !findOnTrip(next, place));
  for (const place of added) next = addPlace(next, place);

  return { trip: next, shown: ids.length ? ids : show.filter((id) => byId.has(id)), undo: added.length || removed.length ? { added, removed } : null };
}

/** Takes back an answer's additions and removals, leaving any later change alone. */
export function undoAnswer(trip, { added, removed }) {
  let next = added.reduce(removePlace, trip);
  for (const { stopId, index, activity } of [...removed].reverse()) {
    if (activitiesOf(next).some((item) => item.id === activity.id)) continue;
    const target = next.stops.find((stop) => stop.id === stopId) || next.stops.at(-1);
    next = { ...next, stops: next.stops.map((stop) => (stop === target ? { ...stop, activities: stop.activities.toSpliced(index, 0, activity) } : stop)) };
  }
  return next;
}
