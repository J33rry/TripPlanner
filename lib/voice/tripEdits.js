import { hasDays } from "../places.js";
import { VoiceError } from "./tools.js";

// Direct edits to the open trip. Each takes the trip and the checked arguments
// and returns the new trip plus a short note of what changed; the trip passed
// in is never modified, which is what makes undo possible.

const clamp = (value, max) => Math.min(Math.max(value, 1), max);

function findActivity(trip, id) {
  for (const stop of trip.stops) {
    const activity = stop.activities.find((item) => item.id === id);
    if (activity) return { stop, activity };
  }
  throw new VoiceError(`No activity has the id ${id}. Call trip_read for the current ids.`);
}

export function findDay(trip, day) {
  if (!hasDays(trip)) throw new VoiceError("This trip is one list of places, without days.");
  const stop = trip.stops.find((item) => item.day === day);
  if (!stop) throw new VoiceError(`There is no day ${day}. This trip has days ${trip.stops.map((item) => item.day).join(", ")}.`);
  return stop;
}

const withActivities = (trip, stopId, change) => ({
  ...trip,
  stops: trip.stops.map((stop) => (stop.id === stopId ? { ...stop, activities: change(stop.activities) } : stop)),
});

const changeActivity = (trip, { stop, activity }, updates) =>
  withActivities(trip, stop.id, (list) => list.map((item) => (item.id === activity.id ? { ...item, ...updates } : item)));

function insertAt(list, item, position) {
  const next = [...list];
  next.splice(clamp(position, list.length + 1) - 1, 0, item);
  return next;
}

/** The list item the user means: its exact name, else the only one containing it. */
function findPackingItem(list, name) {
  const wanted = name.toLowerCase();
  const exact = list.findIndex((item) => item.text.toLowerCase() === wanted);
  if (exact !== -1) return exact;
  const close = list.flatMap((item, index) => (item.text.toLowerCase().includes(wanted) ? [index] : []));
  if (close.length === 1) return close[0];
  if (close.length) throw new VoiceError(`“${name}” could be ${close.map((index) => list[index].text).join(" or ")}. Ask which one.`);
  throw new VoiceError(`“${name}” isn’t on the packing list.`);
}

export const TRIP_EDITS = {
  update_activity(trip, { activity_id, ...updates }) {
    const found = findActivity(trip, activity_id);
    const changes = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
    if (!Object.keys(changes).length) throw new VoiceError("Nothing to change was given.");
    return { trip: changeActivity(trip, found, changes), note: `Updated ${changes.title || found.activity.title}` };
  },

  remove_activity(trip, { activity_id }) {
    const { stop, activity } = findActivity(trip, activity_id);
    return {
      trip: withActivities(trip, stop.id, (list) => list.filter((item) => item.id !== activity_id)),
      note: `Removed ${activity.title}`,
    };
  },

  move_activity(trip, { activity_id, position, day }) {
    const { stop, activity } = findActivity(trip, activity_id);
    const target = day === undefined ? stop : findDay(trip, day);
    const without = withActivities(trip, stop.id, (list) => list.filter((item) => item.id !== activity_id));
    return {
      trip: withActivities(without, target.id, (list) => insertAt(list, activity, position)),
      note: target.id === stop.id ? `Moved ${activity.title}` : `Moved ${activity.title} to day ${target.day}`,
    };
  },

  mark_activity(trip, { activity_id, done }) {
    const found = findActivity(trip, activity_id);
    return {
      trip: changeActivity(trip, found, { completed: done }),
      note: `Marked ${found.activity.title} as ${done ? "done" : "not done"}`,
    };
  },

  remove_day(trip, { day }) {
    const stop = findDay(trip, day);
    if (trip.stops.length === 1) throw new VoiceError("It’s the trip’s only day, so it can’t be removed.");
    return { trip: { ...trip, stops: trip.stops.filter((item) => item.id !== stop.id) }, note: `Removed day ${day}` };
  },

  move_day(trip, { day, position }) {
    const stop = findDay(trip, day);
    const stops = insertAt(trip.stops.filter((item) => item.id !== stop.id), stop, position);
    return { trip: { ...trip, stops: stops.map((item, index) => ({ ...item, day: index + 1 })) }, note: `Moved day ${day}` };
  },

  pack_items(trip, { items, packed }) {
    const list = trip.packingList || [];
    const picked = new Set(items.map((name) => findPackingItem(list, name)));
    return {
      trip: { ...trip, packingList: list.map((item, index) => (picked.has(index) ? { ...item, checked: packed } : item)) },
      note: `${packed ? "Packed" : "Unpacked"} ${[...picked].map((index) => list[index].text).join(", ")}`,
    };
  },

  add_packing_items(trip, { items }) {
    const list = trip.packingList || [];
    const known = new Set(list.map((item) => item.text.toLowerCase()));
    const fresh = items.filter((name) => !known.has(name.toLowerCase()) && known.add(name.toLowerCase()));
    if (!fresh.length) throw new VoiceError("That’s already on the packing list.");
    return {
      trip: { ...trip, packingList: [...list, ...fresh.map((name) => ({ text: name, checked: false }))] },
      note: `Added ${fresh.join(", ")} to the packing list`,
    };
  },

  rename_trip(trip, { title }) {
    return { trip: { ...trip, tripTitle: title }, note: `Renamed the trip to ${title}` };
  },
};

/** Which of the edits above an action from the assistant means. */
export function toEdit(name, args) {
  switch (name) {
    case "trip_edit_activity": {
      const { activity_id, change, title, description, cost, position, day } = args;
      if (change === "update") return { edit: "update_activity", args: { activity_id, title, description, cost } };
      if (change === "remove") return { edit: "remove_activity", args: { activity_id } };
      if (change === "move") {
        if (position === undefined && day === undefined) throw new VoiceError("Say where to move it: a position, a day, or both.");
        return { edit: "move_activity", args: { activity_id, position: position ?? Infinity, day } };
      }
      return { edit: "mark_activity", args: { activity_id, done: change === "done" } };
    }
    case "trip_packing":
      return args.action === "add"
        ? { edit: "add_packing_items", args: { items: args.items } }
        : { edit: "pack_items", args: { items: args.items, packed: args.action === "pack" } };
    case "trip_edit_day":
      if (args.change === "remove") return null; // needs a tap first (hooks/useRoamBridge.js)
      if (args.position === undefined) throw new VoiceError("Say where to move the day to; 1 is first.");
      return { edit: "move_day", args };
    case "trip_rename":
      return { edit: "rename_trip", args };
    default:
      return null;
  }
}
