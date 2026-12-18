import { VoiceSession } from "../../lib/voice/session.js";
import { SITE_IDS, SITES } from "../../lib/browse/sites.js";
import { BROWSE_TOOLS } from "../../lib/browse/tools.js";
import { RoamBrowser } from "./browser.js";

const ROAM_URL = process.env.ROAM_URL; // filled in by scripts/build-extension.mjs
const STATUS = {
  off: "Tap the mic to talk",
  connecting: "Connecting…",
  listening: "Listening",
  slow: "Slow connection, still waiting…",
  working: "Working on it…",
  speaking: "Roam is talking",
};
const IDLE_MS = 60 * 1000; // longer than on the site: people stop to look at the results

const $ = (id) => document.getElementById(id);
const use = $("use");

let sites = SITE_IDS;
let agreed = false;
let session = null;
let browser = null;
let chat = { status: "off", lines: [], mic: "starting" };
let activity = "";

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
  await chrome.storage.local.set({ agreed, sites });
  render();
});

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
  $("examples").hidden = chat.lines.length > 0;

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

async function start() {
  if (session || !agreed) return;
  showError("");
  activity = "";
  const { id: windowId } = await chrome.windows.getCurrent();
  if (session) return;
  browser = new RoamBrowser({
    windowId,
    getSites: () => sites,
    onActivity: (text) => {
      activity = text;
      render();
    },
  });
  const tabs = await browser.describe();
  if (session) return;
  const hands = browser;
  session = new VoiceSession({
    tools: BROWSE_TOOLS,
    tokenUrl: `${ROAM_URL}/api/voice/token`,
    workletUrl: "mic-worklet.js",
    idleMs: IDLE_MS,
    canHear: micAllowed,
    getContext: () => ({
      today: new Date().toLocaleDateString("en-CA"),
      weekday: new Date().toLocaleDateString("en", { weekday: "long" }),
      sites_you_may_use: sites,
      roam_tabs: tabs,
    }),
    runTool: (name, args) => hands.run(name, args),
    onUserTurn: () => { hands.paused = false; },
    onChange: (next) => {
      chat = next;
      render();
    },
    onLevel: (level) => $("orb").style.setProperty("--level", level.toFixed(3)),
    onEnd: ({ error }) => {
      hands.stopped = true;
      session = null;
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

const saved = await chrome.storage.local.get(["agreed", "sites"]);
agreed = saved.agreed === true;
if (Array.isArray(saved.sites)) sites = SITE_IDS.filter((id) => saved.sites.includes(id));
render();
if (!agreed) showUse();
