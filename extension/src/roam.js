import { VoiceError } from "../../lib/voice/schema.js";
import { readFind } from "../../lib/browse/handoff.js";

// Puts a result on the trip that's open on the Roam site. The page itself
// decides (view-only trips refuse), saves it and answers.

function deliver(find, tripId) {
  const detail = { find, tripId, answer: null };
  window.dispatchEvent(new CustomEvent("roam-extension-found", { detail }));
  return detail.answer;
}

/** Brings the Roam tab to the front: the one that sent the search, else the last one used on a trip. */
export async function showTrip({ tabId } = {}) {
  const tabs = await chrome.tabs.query({ url: `${process.env.ROAM_URL}/*` });
  const onTrip = (tab) => new URL(tab.url).pathname.startsWith("/trips/");
  tabs.sort((a, b) => (b.id === tabId) - (a.id === tabId) || onTrip(b) - onTrip(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  const [tab] = tabs;
  if (!tab) {
    await chrome.tabs.create({ url: `${process.env.ROAM_URL}/trips` });
    return { shown: "Roam wasn't open, so its list of saved trips was opened in a new tab." };
  }
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  return { shown: "The Roam tab is in front." };
}

/** Resolves to the title of the trip it was saved to. `tabId` is the Roam tab that asked, if one did. */
export async function saveToTrip(find, { tripId, tabId }) {
  const checked = readFind(find);
  if (!checked) throw new VoiceError("That result can’t be saved.");
  const tabs = await chrome.tabs.query({ url: `${process.env.ROAM_URL}/*` });
  if (!tabs.length) throw new VoiceError("Roam isn’t open in this browser. Ask the user to open their trip in Roam, then try again.");
  tabs.sort((a, b) => (b.id === tabId) - (a.id === tabId) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
  let problem = "";
  for (const tab of tabs) {
    const [run] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: deliver, args: [checked, tripId] }).catch(() => []);
    if (run?.result?.ok) return run.result.trip;
    problem ||= run?.result?.error;
  }
  throw new VoiceError(problem || "The trip isn’t open in Roam. Ask the user to open it there, then try again.");
}
