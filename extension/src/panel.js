import { VoiceSession } from "../../lib/voice/session.js";
import { VoiceError } from "../../lib/voice/schema.js";
import { SITE_IDS, SITES } from "../../lib/browse/sites.js";
import { ASSISTANT_TOOLS, createPageGuard } from "../../lib/browse/tools.js";
import { APP_TOOLS, parseCall } from "../../lib/voice/tools.js";
import { RoamBrowser } from "./browser.js";
import { checklist, compare, fullPrice, rupees, titleOf } from "../../lib/browse/job.js";
import { JobBook } from "./jobs.js";
import { RoamApp } from "./roam.js";
import { listenForWake, wakeWordSupported } from "./wake.js";

const ROAM_URL = process.env.ROAM_URL; // filled in by scripts/build-extension.mjs
const STATUS = {
  off: "Tap the mic to talk",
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

const make = (tag, text, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });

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
  $("job-options").replaceChildren(
    ...job.options.map((option) => {
      const words = document.createElement("div");
      words.append(make("strong", option.title), make("small", [option.details, `${rupees(option.price)} ${option.basis.replace("_", " ")}`].filter(Boolean).join(" · ")));
      const saved = job.saved.includes(option.number);
      const button = Object.assign(make("button", saved ? "Saved" : "Save", "outline"), { type: "button", disabled: saved });
      button.setAttribute("aria-label", `${saved ? "Saved" : "Save"} ${option.title}${saved ? "" : " to your trip"}`);
      button.addEventListener("click", () => saveOption(option));
      const item = document.createElement("li");
      item.append(words, button);
      return item;
    })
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
    session?.tell(`The user saved option ${option.number} to their trip by pressing Save. It worked, so don't save it again. Reply with only a word or two.`);
  } catch (error) {
    $("job-note").textContent = error.message.replace(/ Ask the user to /, " Please ");
  }
}

async function begin(request) {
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

// ---------- The chat ----------

function render() {
  const on = Boolean(session);
  const { status, mic } = chat;
  $("orb").className = `orb is-${on ? status : "off"}`;
  $("orb").setAttribute("aria-label", on ? "Stop talking to Roam" : "Talk to Roam");
  $("status").textContent = on && mic === "blocked" && status === "listening" ? "Ready, type below" : STATUS[on ? status : "off"];
  $("activity").textContent = on ? activity : "";
  $("stop").hidden = !on;
  $("mic-help").hidden = mic !== "blocked";
  $("examples").hidden = chat.lines.length > 0 || Boolean(book.job);
  renderJob();
  syncWake();

  const list = $("lines");
  const atEnd = list.parentElement.scrollHeight - list.parentElement.scrollTop - list.parentElement.clientHeight < 80;
  list.replaceChildren(
    ...chat.lines.map((line) => Object.assign(document.createElement("li"), { className: line.who, textContent: line.text }))
  );
  if (atEnd) list.parentElement.scrollTop = list.parentElement.scrollHeight;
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
            return await roam.run(name, parseCall(name, args));
          } finally {
            activity = "";
            render();
          }
        }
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
      remindIfStuck(next.waiting);
      render();
    },
    onLevel: (level) => $("orb").style.setProperty("--level", level.toFixed(3)),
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
  if (!session) await start();
  session?.say(text);
}

$("orb").addEventListener("click", () => (session ? stop() : talk()));
$("stop").addEventListener("click", stop);
$("how").addEventListener("click", showUse);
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

const saved = await chrome.storage.local.get(["agreed", "sites", "asked", "terms", "wake"]);
// A site added since they agreed: ask again, with their earlier choices kept.
const asked = saved.asked || ["ixigo", "makemytrip", "redbus"];
const added = SITE_IDS.filter((id) => !asked.includes(id));
agreed = saved.agreed === true && saved.terms === TERMS && !added.length;
wakeOn = saved.wake === true;
if (Array.isArray(saved.sites)) sites = SITE_IDS.filter((id) => saved.sites.includes(id) || added.includes(id));
await book.load();
render();
if (agreed) takeRequest();
else showUse();
renderWake();
