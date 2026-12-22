import { bookingsOf } from "../bookings.js";
import { findsOf } from "../browse/handoff.js";

// What the voice agent knows about the app, kept short: it's sent as text at
// the start of a chat and again whenever the agent asks.

const MAX_SAVED = 30;
const short = (value, max) => (value && value.length > max ? `${value.slice(0, max - 1)}…` : value || undefined);

export function describeTrip(trip) {
  return {
    title: trip.tripTitle,
    destination: [trip.destination?.name, trip.destination?.country].filter(Boolean).join(", ") || undefined,
    budget: trip.totalBudgetEstimate || undefined,
    summary: short(trip.summary, 240),
    days: trip.stops.map((stop) => ({
      day: stop.day,
      date: stop.date || undefined,
      theme: stop.theme || undefined,
      activities: stop.activities.map((activity) => ({
        id: activity.id,
        title: activity.title,
        about: short(activity.description, 140),
        place: activity.location || undefined,
        cost: activity.cost || undefined,
        done: activity.completed || undefined,
      })),
    })),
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
      days: data.stops?.length,
      ...(!owned && { sharedByFriend: true }),
    })),
  };
}
