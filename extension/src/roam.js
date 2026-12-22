import { VoiceError } from "../../lib/voice/schema.js";
import { readFind } from "../../lib/browse/handoff.js";

// Works the Roam site that's open in a tab. The page itself decides what's
// allowed (view-only trips refuse), does it and answers.

const ROAM_URL = process.env.ROAM_URL;
const WAIT_MS = 20 * 1000; // a tab that was just opened has to load, sign in and fetch the saved trips
const PEEK_MS = 3 * 1000;
// Actions the user wants to watch happen, so the Roam tab comes to the front.
const SHOWN = new Set(["app_show", "trip_plan", "trip_find_places", "trip_open", "trip_add_expense"]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Runs in the page (hooks/useRoamBridge.js listens). Null means it isn't listening yet. */
function deliverCall(call) {
  const detail = { ...call, answer: null };
  window.dispatchEvent(new CustomEvent("roam-extension-call", { detail }));
  return detail.answer;
}

/** Runs in the page (hooks/useRoamExtension.js listens). */
function deliverFind(find, tripId) {
  const detail = { find, tripId, answer: null };
  window.dispatchEvent(new CustomEvent("roam-extension-found", { detail }));
  return detail.answer;
}

/** Roam's tabs, best first: the one asked for, then ones on a trip, then the last one used. */
async function roamTabs(tabId) {
  const tabs = await chrome.tabs.query({ url: `${ROAM_URL}/*` });
  const onTrip = (tab) => new URL(tab.url).pathname.startsWith("/trips/");
  return tabs.sort((a, b) => (b.id === tabId) - (a.id === tabId) || onTrip(b) - onTrip(a) || (b.lastAccessed || 0) - (a.lastAccessed || 0));
}

async function bringToFront(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
}

export class RoamApp {
  /**
   * `confirm(question)` resolves to true only if the user taps it;
   * `onUndo(note)` says what can be taken back now, or null.
   */
  constructor({ confirm, onUndo }) {
    Object.assign(this, { confirm, onUndo });
    this.tabId = null; // the Roam tab being worked on; undo belongs to it
  }

  /** One call to the page. It's only ever sent again when the page says it did nothing. */
  async send(tabId, call, wait = WAIT_MS) {
    const until = Date.now() + wait;
    for (;;) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) throw new VoiceError("The Roam tab was closed.");
      if (tab.discarded) await chrome.tabs.reload(tabId);
      else if (tab.status === "complete") {
        let run;
        try {
          [run] = await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: deliverCall, args: [call] });
        } catch (error) {
          console.warn("Roam didn’t answer:", error?.message);
          throw new VoiceError("The Roam page changed while doing that. Check with trip_read before trying again.");
        }
        if (run?.result && !run.result.loading) return run.result;
      }
      if (Date.now() > until) throw new VoiceError("Roam didn’t answer. Ask the user to reload the Roam tab, then try again.");
      await sleep(400);
    }
  }

  /** What's open in Roam, without opening it: null if it isn't open or isn't ready. */
  async state() {
    const [tab] = await roamTabs(this.tabId);
    if (!tab) return null;
    this.tabId = tab.id;
    const answer = await this.send(tab.id, { name: "trip_read", args: {} }, PEEK_MS).catch(() => null);
    if (!answer?.ok) return null;
    this.onUndo(answer.undo);
    return answer.result.state;
  }

  /** The open trip's saved results. Never opens or fronts Roam: null if it isn't open. */
  async saved() {
    const [tab] = await roamTabs(this.tabId);
    if (!tab) return null;
    this.tabId = tab.id;
    const answer = await this.send(tab.id, { name: "saved_read", args: {}, confirmed: [] }, PEEK_MS);
    if (!answer.ok) throw new VoiceError("Couldn’t read the saved items. Reload the Roam tab and try again.");
    return answer.result;
  }

  /** Does one action in Roam, opening it first if need be. */
  async run(name, args) {
    let [tab] = await roamTabs(this.tabId);
    if (!tab) tab = await chrome.tabs.create({ url: `${ROAM_URL}/`, active: true });
    else if (SHOWN.has(name)) await bringToFront(tab);
    this.tabId = tab.id;

    const confirmed = [];
    for (;;) {
      const answer = await this.send(tab.id, { name, args, confirmed });
      this.onUndo(answer.undo);
      if (answer.ok) return answer.result;
      if (!answer.confirm) throw new VoiceError(answer.error);
      if (confirmed.includes(answer.confirm.key) || !(await this.confirm(answer.confirm))) {
        throw new VoiceError("The user didn’t confirm, so nothing was changed.");
      }
      confirmed.push(answer.confirm.key);
    }
  }
}

/** Puts a result on the trip. Resolves to the trip's title. `tabId` is the Roam tab that asked, if one did. */
export async function saveToTrip(find, { tripId, tabId }) {
  const checked = readFind(find);
  if (!checked) throw new VoiceError("That result can’t be saved.");
  const tabs = await roamTabs(tabId);
  if (!tabs.length) throw new VoiceError("Roam isn’t open in this browser. Open the trip with trip_open, then try again.");
  let problem = "";
  for (const tab of tabs) {
    const [run] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", func: deliverFind, args: [checked, tripId] }).catch(() => []);
    if (run?.result?.ok) return run.result.trip;
    problem ||= run?.result?.error;
  }
  throw new VoiceError(problem || "The trip isn’t open in Roam. Open it with trip_open, then try again.");
}
