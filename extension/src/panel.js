import { VoiceSession } from "../../lib/voice/session.js";
import { VoiceError } from "../../lib/voice/schema.js";
import { SITE_IDS, SITES } from "../../lib/browse/sites.js";
import { ASSISTANT_TOOLS, createPageGuard, parseBrowseCall } from "../../lib/browse/tools.js";
import { shareableAddress } from "../../lib/browse/handoff.js";
import { APP_TOOLS, parseCall } from "../../lib/voice/tools.js";
import { RoamBrowser } from "./browser.js";
import { checklist, compare, fullPrice, rupees, titleOf } from "../../lib/browse/job.js";
import { currentExchange, withExchange } from "../../lib/browse/screen.js";
import { make, optionList, result } from "./cards.js";
import { createMenu } from "./menu.js";
import { createVoiceGlobe } from "./voiceGlobe.js";
import { JobBook } from "./jobs.js";
import { RoamApp } from "./roam.js";
import { listenForWake, wakeWordSupported } from "./wake.js";

const ROAM_URL = process.env.ROAM_URL; // filled in by scripts/build-extension.mjs
const STATUS = {
  connecting: "Connecting…",
  listening: "Listening",
  slow: "Slow connection, still waiting…",
  working: "Working on it…",
  speaking: "Roam is talking",
};
const IDLE_MS = 60 * 1000; // people stop to look at the results
const CONFIRM_MS = 60 * 1000;
const TERMS = 2; // raised when what's sent or done changes, so people are asked again

const $ = (id) => document.getElementById(id);
const use = $("use");
const voiceGlobe = createVoiceGlobe($("orb").querySelector("canvas"));

let sites = SITE_IDS;
let agreed = false;
let session = null;
let browser = null;
let arrived = null; // a search from Roam, waiting while another one is running
let chat = { status: "off", lines: [], mic: "starting" };
let activity = "";
let wakeOn = false;
let wakeBlocked = false;
let stopWake = null;
let chatId = 0;
let shown = { key: "", items: [] }; // what's on screen for the request in hand
let history = [];
let keepHistory = true;

// ---------- The screens and the side menu ----------

const SCREENS = [
  { id: "ai", label: "AI", title: "Roam AI" },
  { id: "saved", label: "Saved items", title: "Saved" },
  { id: "history", label: "History", title: "History" },
  { id: "settings", label: "Settings", title: "Settings" },
];
let screen = "ai";

const menu = createMenu({ dialog: $("menu"), toggle: $("menu-toggle"), items: SCREENS, onSelect: (id) => openScreen(id) });

function openScreen(id) {
  const changed = screen !== id;
  screen = id;
  for (const item of SCREENS) $(`screen-${item.id}`).hidden = item.id !== id;
  $("screen-title").textContent = SCREENS.find((item) => item.id === id).title;
  document.querySelector("footer").hidden = id !== "ai";
  document.querySelector("main").scrollTop = 0;
  menu.show(id);
  if (changed) $("screen-title").animate([{ opacity: 0 }, { opacity: 1 }], 380);
  if (id === "history") showHistory();
  if (id === "settings") showSettings();
  if (id === "saved") return showSaved(); // resolves to what's shown
}

// ---------- Light or dark ----------

function applyTheme(theme = "system") {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  document.querySelector(`input[name="theme"][value="${theme}"]`).checked = true;
  menu.redraw();
}
// Applied before anything else is loaded, so the panel doesn't flash the other one.
chrome.storage.local.get("theme").then(({ theme }) => applyTheme(theme));
for (const choice of document.querySelectorAll('input[name="theme"]')) {
  choice.addEventListener("change", async () => {
    applyTheme(choice.value);
    await chrome.storage.local.set({ theme: choice.value });
  });
}

// ---------- Saved items of the trip open in Roam ----------

async function showSaved() {
  const note = (text) => {
    $("saved-note").textContent = text;
    return { note: text };
  };
  note("Looking in Roam…");
  try {
    const saved = await roam.saved();
    $("saved-list").replaceChildren();
    $("saved-title").textContent = saved?.title || "Saved items";
    if (!saved) return note("Open Roam in a tab to see a trip’s saved items.");
    if (!saved.title) return note("No trip is open in Roam. Open one to see what’s saved on it.");
    if (!saved.finds.length) return note("Nothing saved on this trip yet. Flights, trains, buses and stays you save appear here.");
    note("Found, not booked. Prices are as they were when saved.");
    for (const kind of ["flights", "trains", "buses", "hotels"]) {
      const options = saved.finds.filter((find) => find.kind === kind);
      if (options.length) $("saved-list").append(optionList(kind, options));
    }
    return { trip: saved.title, items: saved.finds.map(({ id, kind, title, details, price, basis }) => ({ id, kind, title, details, price, basis })) };
  } catch (error) {
    $("saved-list").replaceChildren();
    return note(error.message);
  }
}
$("saved-refresh").addEventListener("click", showSaved);

// ---------- Chat history ----------

let historyTimer = null;

/** Notes the exchange in hand, a moment after it stops changing. */
function record() {
  const { id, request, response } = currentExchange(chat.lines);
  if (!keepHistory || !request) return;
  const key = `${chatId}:${id}`;
  history = withExchange(history, { key, at: Date.now(), request, response, results: shown.key === key ? shown.items : [] });
  historyTimer ??= setTimeout(() => {
    historyTimer = null;
    chrome.storage.local.set({ history });
    if (screen === "history") showHistory();
  }, 600);
}

function showHistory() {
  const open = new Set([...$("history-list").querySelectorAll("details[open]")].map((item) => item.dataset.key));
  $("history-note").textContent = history.length ? "" : keepHistory ? "Nothing yet. What you ask Roam appears here." : "History is off. Turn it on in Settings.";
  let day = "";
  $("history-list").replaceChildren(
    ...history.flatMap((entry) => {
      const date = new Date(entry.at).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
      const heading = date === day ? null : make("h2", date);
      day = date;
      const item = document.createElement("details");
      item.dataset.key = entry.key;
      item.open = open.has(entry.key);
      item.append(make("summary", entry.request), make("p", entry.response || "No reply."), ...entry.results.map(result));
      return heading ? [heading, item] : [item];
    })
  );
}

async function clearHistory() {
  clearTimeout(historyTimer);
  historyTimer = null;
  history = [];
  await chrome.storage.local.remove("history");
  showHistory();
}

// ---------- Settings ----------

const settingBoxes = SITE_IDS.map((id) => {
  const box = Object.assign(document.createElement("input"), { type: "checkbox", value: id });
  const label = make("label", "", "setting");
  label.append(make("span", SITES[id].name), box);
  $("setting-sites").append(label);
  box.addEventListener("change", async () => {
    const chosen = settingBoxes.filter((other) => other.checked).map((other) => other.value);
    if (!chosen.length) return (box.checked = true); // at least one stays on
    sites = chosen;
    await chrome.storage.local.set({ sites });
  });
  return box;
});

async function showSettings() {
  for (const box of settingBoxes) box.checked = sites.includes(box.value);
  $("keep-history").checked = keepHistory;
  const allowed = await micAllowed();
  $("mic-state").textContent = allowed ? "Allowed" : "Not allowed yet. You can still type.";
  $("mic-settings").hidden = allowed;
}

$("keep-history").addEventListener("change", async () => {
  keepHistory = $("keep-history").checked;
  await chrome.storage.local.set({ keepHistory });
});
$("history-clear").addEventListener("click", async () => {
  await clearHistory();
  $("history-clear").textContent = "Cleared";
  setTimeout(() => ($("history-clear").textContent = "Clear"), 2000);
});

// ---------- What Roam can do, and which sites it may use ----------

const siteBoxes = SITE_IDS.map((id) => {
  const box = Object.assign(document.createElement("input"), { type: "checkbox", value: id });
  const words = document.createElement("span");
  words.append(SITES[id].name, Object.assign(document.createElement("small"), { textContent: SITES[id].note }));
  const label = document.createElement("label");
  label.append(box, words);
  $("sites").append(label);
  box.addEventListener("change", () => {
    $("agree").disabled = !siteBoxes.some((other) => other.checked);
  });
  return box;
});

function showUse() {
  for (const box of siteBoxes) box.checked = sites.includes(box.value);
  $("agree").disabled = false;
  $("agree").textContent = agreed ? "Done" : "Agree and continue";
  use.showModal();
  use.scrollTop = 0;
}

// The first time, there's no way round the dialog except agreeing.
use.addEventListener("cancel", (event) => {
  if (!agreed) event.preventDefault();
});
use.addEventListener("close", async () => {
  if (use.returnValue !== "agree") {
    if (!agreed) showUse();
    return;
  }
  sites = siteBoxes.filter((box) => box.checked).map((box) => box.value);
  agreed = true;
  await chrome.storage.local.set({ agreed, sites, asked: SITE_IDS, terms: TERMS });
  render();
  takeRequest();
});

// ---------- The Roam app: its taps and undo ----------

let answerConfirm = null;

/** Shows a Confirm card and resolves to true only if it's tapped. */
function askUser({ title, detail, action }) {
  answerConfirm?.(false);
  $("confirm-title").textContent = title;
  $("confirm-detail").textContent = detail || "";
  $("confirm-yes").textContent = action;
  $("confirm").hidden = false;
  menu.close();
  openScreen("ai");
  return new Promise((resolve) => {
    const settle = (yes) => {
      clearTimeout(timer);
      if (answerConfirm === settle) {
        answerConfirm = null;
        $("confirm").hidden = true;
      }
      resolve(yes);
    };
    const timer = setTimeout(() => settle(false), CONFIRM_MS);
    answerConfirm = settle;
    $("confirm").scrollIntoView({ block: "nearest" });
  });
}
$("confirm-yes").addEventListener("click", () => answerConfirm?.(true));
$("confirm-no").addEventListener("click", () => answerConfirm?.(false));

function showUndo(note) {
  $("undo").hidden = !note;
  $("undo-note").textContent = note || "";
}

const roam = new RoamApp({ confirm: askUser, onUndo: showUndo });
const guard = createPageGuard();

$("undo-button").addEventListener("click", async () => {
  showError("");
  try {
    await roam.run("trip_undo", {});
    session?.tell("The user undid your last trip change by pressing Undo. Don't redo it. Reply with only a word or two.");
  } catch (error) {
    showError(error.message);
  }
});

// ---------- The search from Roam, and its checklist ----------

const { id: windowId } = await chrome.windows.getCurrent();
const requestKey = `request-${windowId}`;
const book = new JobBook({ windowId, getSites: () => sites, getPage: () => browser.evidence(), fromTrip: (said) => roam.run("search_request", said), onChange: () => renderJob() });

function renderJob() {
  const { job } = book;
  $("job").hidden = !job;
  $("arrived").hidden = !arrived;
  if (arrived) $("arrived-title").textContent = arrived.request;
  if (!job) return;
  $("job-title").textContent = `${job.tripId ? "From Roam: " : ""}${titleOf(job)}`;
  $("job-steps").replaceChildren(
    ...checklist(job).map(({ label, state }) => {
      const item = make("li", label, state);
      if (state === "failed") item.append(make("span", "nothing found"));
      return item;
    })
  );
  const saveButton = (option) => {
    const saved = job.saved.includes(option.number);
    const button = Object.assign(make("button", saved ? "Saved" : "Save", "outline"), { type: "button", disabled: saved });
    button.setAttribute("aria-label", `${saved ? "Saved" : "Save"} ${option.title}${saved ? "" : " to your trip"}`);
    button.addEventListener("click", () => saveOption(option));
    return button;
  };
  $("job-options").replaceChildren(
    ...job.kinds
      .map((kind) => [kind, job.options.filter((option) => option.kind === kind)])
      .filter(([, options]) => options.length)
      .map(([kind, options]) =>
        optionList(kind, options.map((option) => ({ ...option, details: [option.key.endsWith("-back") ? "Return" : "", option.details].filter(Boolean).join(" · ") })), { action: saveButton })
      )
  );
  const { total, budget, left, picks } = compare(job);
  const summed = budget || picks.length > 1;
  $("job-total").textContent = picks.length && summed
    ? `Lowest total from these${picks.some((pick) => fullPrice(pick, job.details) !== pick.price) ? ", for everyone" : ""}: ${rupees(total)}${budget ? ` (${left >= 0 ? `${rupees(left)} under` : `${rupees(-left)} over`} budget)` : ""}`
    : "";
  $("job-resume").hidden = Boolean(session) || job.saved.length > 0;
  $("job-clear").hidden = Boolean(session);
}

async function saveOption(option) {
  $("job-note").textContent = "";
  try {
    const { trip } = await book.save(option.number);
    $("job-note").textContent = `Saved to “${trip}” as found, not booked.`;
    if (screen === "saved") showSaved();
    session?.tell(`The user saved option ${option.number} to their trip by pressing Save. It worked, so don't save it again. Reply with only a word or two.`);
  } catch (error) {
    $("job-note").textContent = error.message.replace(/ Ask the user to /, " Please ");
  }
}

async function begin(request) {
  openScreen("ai");
  arrived = null;
  stop();
  $("job-note").textContent = "";
  roam.tabId = request.tabId; // the tab that asked
  await book.accept(request);
  say(request.request);
}

/** Picks up what the Roam site left for this window. A search that's running is only replaced if the user says so. */
async function takeRequest() {
  if (!agreed) return; // the dialog comes first; it's still there afterwards
  const { [requestKey]: request } = await chrome.storage.session.get(requestKey);
  if (!request) return;
  await chrome.storage.session.remove(requestKey);
  if (!session) return begin(request);
  arrived = request;
  openScreen("ai");
  renderJob();
}
chrome.storage.session.onChanged.addListener((changes) => {
  if (changes[requestKey]?.newValue) takeRequest();
});

$("arrived-start").addEventListener("click", () => begin(arrived));
$("arrived-skip").addEventListener("click", () => {
  arrived = null;
  renderJob();
});
$("job-continue").addEventListener("click", () => say("Carry on with the search"));
$("job-restart").addEventListener("click", async () => {
  await book.restart();
  say("Start the search again");
});
$("job-clear").addEventListener("click", () => book.keep(null));

// Gemini sometimes ends its turn with searches still to do. It's reminded of
// the next one, but not more than twice without getting anywhere.
const REMIND_AFTER_MS = 4000;
const MAX_REMINDERS = 2;
let reminder = null;
let reminders = { next: "", count: 0 };

function remindIfStuck(waiting) {
  if (!waiting) {
    clearTimeout(reminder);
    reminder = null;
  } else {
    reminder ??= setTimeout(() => {
      const next = session && !browser.paused && book.unfinished();
      if (!next) return;
      if (reminders.next !== next) reminders = { next, count: 0 };
      if (++reminders.count > MAX_REMINDERS) return;
      session.tell(`The checklist isn't finished (this is from the app, not the user). Unless you just asked the user something, carry on from the page you have open: ${next}`);
    }, REMIND_AFTER_MS);
  }
}

// ---------- What's shown for the request in hand ----------

let drawn = "";

/** Puts options or a table under the answer. Options are only shown with prices that were really read. */
function show(name, args, hands) {
  const { id } = currentExchange(chat.lines);
  const key = `${chatId}:${id}`;
  let item;
  if (name === "search_show_table") {
    if (args.rows.some(({ cells }) => cells.length !== args.columns.length)) throw new VoiceError("Every row needs one cell for each column.");
    item = { type: "table", ...args };
  } else {
    const pages = args.options.map(({ price }) => hands.pageWithPrice(price));
    const unseen = args.options.filter((_, index) => pages[index] === null);
    if (unseen.length) throw new VoiceError(`These prices aren’t on any page you read: ${unseen.map(({ price }) => price).join(", ")}. Read it again and copy them exactly.`);
    item = { type: "options", kind: args.kind, heading: args.heading || "", options: args.options.map((option, index) => ({ ...option, url: pages[index] && shareableAddress(pages[index]) })) };
  }
  // A second call of the same sort replaces the first; different kinds sit together.
  const others = shown.key === key ? shown.items.filter((old) => old.type !== item.type || old.kind !== item.kind || old.heading !== item.heading) : [];
  shown = { key, items: [...others, item] };
  render();
  record();
  return { shown: true };
}

function renderExchange() {
  const { id, request, response } = currentExchange(chat.lines);
  $("request").textContent = request;
  $("request").hidden = !request;
  $("response").textContent = response;
  $("response").hidden = !response;
  const items = shown.key === `${chatId}:${id}` ? shown.items : [];
  const next = JSON.stringify(items);
  if (next === drawn) return; // left alone, so a table stays where it was scrolled to
  drawn = next;
  $("shown").replaceChildren(...items.map(result));
}

// ---------- What Roam can do to the panel ----------

let heard = null; // the id of the latest request
let pagedAt = 0; // when Roam last chose a page
const PAGED_MS = 3000; // the words that asked for a page can arrive after it

/** A new request is answered on the main screen, so that's where it takes the user. */
function followRequest(lines) {
  const { id, request } = currentExchange(lines);
  if (!request || id === heard) return;
  heard = id;
  if (Date.now() - pagedAt > PAGED_MS) openScreen("ai");
}

async function panel(name, args) {
  if (name === "panel_open") {
    pagedAt = Date.now();
    menu.close();
    const contents = await openScreen(args.page);
    const asked = args.page === "history" && { earlier_requests: history.slice(0, 10).map(({ request }) => request) };
    return { shown: true, ...contents, ...asked };
  }
  if (name === "panel_settings") {
    if (args.theme) {
      applyTheme(args.theme);
      await chrome.storage.local.set({ theme: args.theme });
    }
    if (args.keep_history !== undefined) {
      keepHistory = args.keep_history;
      await chrome.storage.local.set({ keepHistory });
    }
    if (screen === "settings") await showSettings();
    return { done: true };
  }
  if (args.what === "search") {
    if (!book.job) return { note: "There’s no search checklist." };
    await book.keep(null);
    render();
    return { done: "Cleared the search checklist" };
  }
  if (!(await askUser({ title: "Clear chat history?", detail: "This can’t be undone.", action: "Clear" }))) {
    throw new VoiceError("The user didn’t confirm, so nothing was cleared.");
  }
  await clearHistory();
  if (screen === "history") showHistory();
  return { done: "Cleared the chat history" };
}

// ---------- The chat ----------

function render() {
  const on = Boolean(session);
  const { status, mic } = chat;
  voiceGlobe.listen(on);
  $("orb").classList.toggle("is-on", on); // the badge turns from a mic into a stop square
  $("orb").setAttribute("aria-label", on ? "Stop talking to Roam" : "Talk to Roam");
  $("status").textContent = on && mic === "blocked" && status === "listening" ? "Ready, type below" : on ? STATUS[status] : "";
  $("activity").textContent = on ? activity : "";
  $("stop").hidden = !on;
  $("mic-help").hidden = mic !== "blocked";
  const busy = chat.lines.length > 0 || Boolean(book.job);
  $("examples").hidden = busy;
  $("voice").classList.toggle("compact", busy); // the globe makes room for what's shown
  renderJob();
  syncWake();

  renderExchange();
}

function showError(message) {
  $("error").textContent = message || "";
  $("error").hidden = !message;
}

// A side panel can't show Chrome's microphone question (asking there just
// hangs), so it's asked from a tab of its own.
async function micAllowed() {
  return (await navigator.permissions.query({ name: "microphone" })).state === "granted";
}
const askForMic = () => chrome.tabs.create({ url: "mic.html" });

async function talk() {
  if (!agreed) return;
  if (await micAllowed()) return start();
  chat = { ...chat, mic: "blocked" };
  render();
  askForMic();
}

/** Listens for "Hey Roam" only while there's no chat, and only if it was turned on. */
function syncWake() {
  const wanted = agreed && wakeOn && !wakeBlocked && !session && !use.open;
  if (wanted && !stopWake) {
    stopWake = listenForWake(
      () => {
        stopWake = null;
        talk();
      },
      () => {
        stopWake = null;
        wakeBlocked = true;
        renderWake();
      }
    );
  } else if (!wanted && stopWake) {
    stopWake();
    stopWake = null;
  }
}

function renderWake() {
  $("wake-row").hidden = !wakeWordSupported();
  $("wake").checked = wakeOn && !wakeBlocked;
  $("wake-note").textContent = wakeBlocked
    ? "Chrome blocked the microphone for this."
    : "Keeps the mic on while this panel is open. Chrome may send what it hears to its own speech service.";
  syncWake();
}

$("wake").addEventListener("change", async () => {
  wakeOn = $("wake").checked;
  wakeBlocked = false;
  await chrome.storage.local.set({ wake: wakeOn });
  if (wakeOn && !(await micAllowed())) askForMic();
  renderWake();
});

async function start() {
  if (session || !agreed) return;
  stopWake?.(); // the chat needs the microphone to itself
  stopWake = null;
  showError("");
  activity = "";
  chatId = Date.now();
  heard = null;
  browser = new RoamBrowser({
    windowId,
    getSites: () => sites,
    runOther: (name, args) => book.run(name, args),
    onActivity: (text) => {
      activity = text;
      render();
    },
  });
  const [tabs, app] = await Promise.all([browser.describe(), roam.state()]);
  if (session) return;
  const hands = browser;
  session = new VoiceSession({
    tools: ASSISTANT_TOOLS,
    tokenUrl: `${ROAM_URL}/api/voice/token`,
    workletUrl: "mic-worklet.js",
    idleMs: IDLE_MS,
    canHear: micAllowed,
    getContext: () => ({
      today: new Date().toLocaleDateString("en-CA"),
      weekday: new Date().toLocaleDateString("en", { weekday: "long" }),
      sites_you_may_use: sites,
      roam_app: app || "Not open in a tab yet. The first trip action opens it.",
      roam_tabs: tabs,
      ...(book.job && { search_checklist: { ...(book.job.tripTitle && { from_roam_trip: book.job.tripTitle }), searching_for: book.job.kinds, ...book.guide() } }),
    }),
    runTool: async (name, args) => {
      guard.check(name);
      try {
        if (Object.hasOwn(APP_TOOLS, name)) {
          if (hands.stopped) throw new VoiceError("The user stopped you.");
          activity = "Working in Roam";
          render();
          try {
            const result = await roam.run(name, parseCall(name, args));
            if (screen === "saved") await showSaved();
            return result;
          } finally {
            activity = "";
            render();
          }
        }
        if (name === "search_show_options" || name === "search_show_table") return show(name, parseBrowseCall(name, args), hands);
        if (name.startsWith("panel_")) return await panel(name, parseBrowseCall(name, args));
        if (name === "web_search") book.beforeSearch();
        return await hands.run(name, args);
      } finally {
        guard.ran(name);
      }
    },
    onUserTurn: () => {
      hands.paused = false;
      guard.userSpoke();
    },
    onChange: (next) => {
      chat = next;
      followRequest(next.lines);
      record();
      remindIfStuck(next.waiting);
      render();
    },
    onLevel: (level) => voiceGlobe.level(level),
    onEnd: ({ error }) => {
      hands.stopped = true;
      session = null;
      answerConfirm?.(false);
      remindIfStuck(false);
      chat = { ...chat, status: "off" };
      showError(error);
      render();
    },
  });
  chat = { status: "connecting", lines: [], mic: "starting" };
  render();
  session.start();
}

const stop = () => session?.end();

async function say(text) {
  openScreen("ai");
  if (!session) await start();
  session?.say(text);
}

$("orb").addEventListener("click", () => (session ? stop() : talk()));
$("stop").addEventListener("click", stop);
$("how").addEventListener("click", showUse);
$("mic-settings").addEventListener("click", askForMic);
$("mic-allow").addEventListener("click", askForMic);
$("text").addEventListener("input", () => session?.touch());
$("type").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = $("text").value.trim();
  if (!text) return;
  $("text").value = "";
  say(text);
});
for (const button of $("examples").querySelectorAll("button")) button.addEventListener("click", () => say(button.textContent));
addEventListener("keydown", (event) => {
  if (event.key === "Escape" && !use.open) stop();
});

chrome.runtime.onMessage.addListener(async (message, sender) => {
  if (sender.id !== chrome.runtime.id) return;
  if (message?.roam === "mic-allowed") {
    wakeBlocked = false;
    renderWake();
    if (screen === "settings") showSettings();
    // Pick the microphone up if a typed chat is already going.
    if (session) session.startMic();
    else {
      chat = { ...chat, mic: "starting" };
      render();
    }
    return;
  }
  if (!session || !sender.tab || !(await browser.owns(sender.tab.id))) return;
  if (message?.roam === "stop") stop();
  else if (message?.roam === "user-acted") browser.paused = true;
});

const saved = await chrome.storage.local.get(["agreed", "sites", "asked", "terms", "wake", "history", "keepHistory"]);
// A site added since they agreed: ask again, with their earlier choices kept.
const asked = saved.asked || ["ixigo", "makemytrip", "redbus"];
const added = SITE_IDS.filter((id) => !asked.includes(id));
agreed = saved.agreed === true && saved.terms === TERMS && !added.length;
wakeOn = saved.wake === true;
keepHistory = saved.keepHistory !== false;
if (Array.isArray(saved.history)) history = saved.history;
if (Array.isArray(saved.sites)) sites = SITE_IDS.filter((id) => saved.sites.includes(id) || added.includes(id));
await book.load();
render();
if (agreed) takeRequest();
else showUse();
renderWake();
