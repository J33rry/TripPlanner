const key = (value) => (value || "").trim().toLowerCase();

/**
 * Carries what's already ticked off from `previous` to a reworked version of
 * the same trip: done activities are matched by title (on the same day first),
 * packed items by name. Flights and hotels saved to the trip stay on it.
 */
export function keepProgress(previous, next) {
  const done = previous.stops.flatMap((stop) =>
    stop.activities.filter((activity) => activity.completed).map((activity) => ({ day: stop.day, title: key(activity.title) }))
  );
  const packed = new Set((previous.packingList || []).filter((item) => item.checked).map((item) => key(item.text)));
  const completed = new Set();
  for (const { day, title } of done) {
    const matches = next.stops.flatMap((stop) =>
      stop.activities.filter((activity) => key(activity.title) === title && !completed.has(activity.id)).map((activity) => ({ day: stop.day, id: activity.id }))
    );
    const match = matches.find((item) => item.day === day) || matches[0];
    if (match) completed.add(match.id);
  }
  return {
    ...next,
    ...(previous.finds && { finds: previous.finds }),
    stops: next.stops.map((stop) => ({
      ...stop,
      activities: stop.activities.map((activity) => (completed.has(activity.id) ? { ...activity, completed: true } : activity)),
    })),
    packingList: (next.packingList || []).map((item) => {
      const entry = typeof item === "string" ? { text: item, checked: false } : item;
      return packed.has(key(entry.text)) ? { ...entry, checked: true } : entry;
    }),
  };
}
