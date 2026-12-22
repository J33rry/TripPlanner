// The itinerary sent along with a refinement comes from the browser, and its
// words may come from someone else (a friend editing a shared trip). It's rebuilt
// here from known fields only, with sane sizes, before a model or Google sees it.
import { z } from "zod";
import { cleanText } from "./cleanText.js";
import { TRAVEL_MODES } from "./travelModes.js";

const text = (max) => z.string().catch("").transform((value) => cleanText(value).slice(0, max));
const coordinate = (limit) => z.number().min(-limit).max(limit).nullable().catch(null);
const lines = (maxItems) =>
  z
    .array(z.preprocess((item) => (item && typeof item === "object" ? item.text : item), text(300)))
    .max(maxItems)
    .nullish()
    .transform((items) => (items || []).filter(Boolean));

const activity = z.object({
  title: text(200),
  description: text(1000),
  type: z.enum(["food", "sightseeing", "transport", "accommodation", "activity"]).catch("activity"),
  cost: text(60),
  location: text(200),
  latitude: coordinate(90),
  longitude: coordinate(180),
  travelMode: z.enum(TRAVEL_MODES).nullable().catch(null),
});

const existingTrip = z.object({
  tripTitle: text(200),
  summary: text(1500),
  totalBudgetEstimate: text(100),
  destination: z
    .object({ name: text(120), country: text(120), landmark: text(200), latitude: coordinate(90), longitude: coordinate(180) })
    .nullable()
    .catch(null),
  stops: z
    .array(z.object({ day: z.number().int().min(1).max(366), date: text(60), theme: text(200), activities: z.array(activity).max(40) }))
    .min(1)
    .max(60),
  packingList: lines(100),
  tips: lines(50),
});

/** A clean copy of the trip, or null if it isn't one. */
export function readExistingTrip(value) {
  const result = existingTrip.safeParse(value);
  return result.success ? result.data : null;
}

/** Every piece of free text in a trip (from readExistingTrip), once each, for the guardrail to read. */
export function tripText(trip) {
  const { destination } = trip;
  const all = [
    trip.tripTitle, trip.summary, trip.totalBudgetEstimate,
    destination?.name, destination?.country, destination?.landmark,
    ...trip.stops.flatMap((stop) => [
      stop.date, stop.theme, ...stop.activities.flatMap((item) => [item.title, item.description, item.cost, item.location]),
    ]),
    ...trip.packingList, ...trip.tips,
  ];
  return [...new Set(all.filter(Boolean))].join("\n");
}
