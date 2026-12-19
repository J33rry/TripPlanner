// What the side panel puts on screen, worked out from plain data: the request
// in hand and its answer, the parts of a travel option, and the chat history.

export const MAX_HISTORY = 100;

/** The latest thing the user asked and what Roam has said since. Earlier talk isn't shown. */
export function currentExchange(lines) {
  const at = lines.findLastIndex((line) => line.who === "you");
  return {
    id: at < 0 ? 0 : lines[at].id,
    request: at < 0 ? "" : lines[at].text,
    response: lines.slice(at + 1).filter((line) => line.who === "roam").map((line) => line.text).join(" "),
  };
}

const TIMES = /(\d{1,2}:\d{2}(?:\s?[ap]m)?)\s*(?:→|->|–|—|to)\s*(\d{1,2}:\d{2}(?:\s?[ap]m)?(?:\s?\+\d)?)/i;
const DURATION = /^\d+\s?h(?:rs?)?(?:\s?\d+\s?m(?:in)?)?$|^\d+\s?m(?:in)?$/i;

/** Splits “18:50 → 21:20 · 2h 30m · Non-stop” into times, duration and everything else. */
export function optionParts({ details = "", depart, arrive, duration }) {
  const parts = { depart, arrive, duration, notes: [] };
  for (let part of details.split("·").map((word) => word.trim()).filter(Boolean)) {
    const times = TIMES.exec(part);
    if (times) {
      parts.depart ||= times[1];
      parts.arrive ||= times[2];
      part = part.replace(times[0], "").replace(/^[\s,]+|[\s,]+$/g, "");
    }
    if (DURATION.test(part)) parts.duration ||= part;
    else if (part) parts.notes.push(part);
  }
  return parts;
}

/** History newest first; the same exchange is updated in place as its answer grows. */
export function withExchange(history, entry) {
  const at = history.findIndex(({ key }) => key === entry.key);
  if (at < 0) return [entry, ...history].slice(0, MAX_HISTORY);
  return history.map((old, index) => (index === at ? { ...entry, at: old.at } : old));
}
