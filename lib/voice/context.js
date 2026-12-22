import { bookingsOf } from "../bookings.js";
import { findsOf } from "../browse/handoff.js";
import { destinationsOf, findOnTrip, hasDays, suggestionsOf } from "../places.js";

// What the voice agent knows about the app, kept short: it's sent as text at
// the start of a chat and again whenever the agent asks.

const MAX_SAVED = 30;
const MAX_SUGGESTED = 60;
const short = (value, max) => (value && value.length > max ? `${value.slice(0, max - 1)}…` : value || undefined);

const describeActivity = (activity) => ({
  id: activity.id,
  title: activity.title,
  about: short(activity.description, 140),
  place: activity.location && activity.location !== activity.title ? activity.location : undefined,
  cost: activity.cost || undefined,
  done: activity.completed || undefined,
});

export function describeTrip(trip) {
  const suggested = suggestionsOf(trip).filter((place) => !findOnTrip(trip, place));
  return {
    title: trip.tripTitle,
    destinations: destinationsOf(trip).map(({ name, country }) => [name, country].filter(Boolean).join(", ")),
    budget: trip.totalBudgetEstimate || undefined,
    summary: short(trip.summary, 240),
    travellingFrom: trip.origin?.name || undefined,
    // A trip is one list of places; ones made before that have days.
    ...(hasDays(trip)
      ? { days: trip.stops.map((stop) => ({ day: stop.day, date: stop.date || undefined, theme: stop.theme || undefined, activities: stop.activities.map(describeActivity) })) }
      : { places: trip.stops.flatMap((stop) => stop.activities.map(describeActivity)) }),
    suggestedNotAdded: suggested.length ? suggested.slice(0, MAX_SUGGESTED).map(({ name }) => name) : undefined,
    packingList: (trip.packingList || []).map((item) => (item.checked ? `${item.text} (packed)` : item.text ?? item)),
    // Never the reference, notes or files: those stay out of what's sent to the assistant.
    booked: bookingsOf(trip).map(({ kind, title, start, end }) => ({ kind, title, start: start || undefined, end: end || undefined })),
    foundNotBooked: findsOf(trip).map(({ title, details, price, basis }) => `${title}${details ? `, ${details}` : ""}: ₹${price} ${basis.replace("_", " ")}`),
    tips: trip.tips?.length ? trip.tips.map((tip) => short(tip, 140)) : undefined,
  };
}

/** `saved` are saved trips with an `owned` flag; `spending` is null when the trip has no expenses. */
export function describeApp({ screen, trip, viewOnly, saveState, panel, currency, spending, saved, signedIn, today }) {
  return {
    today,
    screen: trip ? `trip (${panel} tab)` : screen,
    signedIn,
    openTrip: trip ? { ...describeTrip(trip), access: viewOnly ? "view only: it can't be changed" : "can edit", saved: saveState, currency, spending: spending || undefined } : null,
    savedTrips: saved.slice(0, MAX_SAVED).map(({ id, title, data, owned }) => ({
      id,
      title,
      place: data.destination?.name || undefined,
      ...(hasDays(data) ? { days: data.stops?.length } : { places: data.stops?.flatMap((stop) => stop.activities).length }),
      ...(!owned && { sharedByFriend: true }),
    })),
  };
}
