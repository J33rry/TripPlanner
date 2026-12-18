import { refuseClick, refuseField } from "../../lib/browse/guard.js";

// Runs inside a Roam tab, in Chrome's isolated world: the website can't see or
// call it. Reads the page as text with numbered controls, and works them.
// Added only to tabs in the Roam group (see browser.js).

const LINE_MAX = 320;
const LINE_HEIGHT_MAX = 460;
const PART_CHARS = 5000;
const CONTROL = 'a[href], button, input, select, textarea, summary, [role="button"], [role="link"], [role="tab"], [role="option"], [role="checkbox"], [role="radio"], [role="switch"], [role="menuitem"], [role="combobox"], [contenteditable="true"]';
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "IFRAME", "CANVAS", "VIDEO", "AUDIO", "HEAD"]);
const SIGN_IN_TEXT = /log ?in|sign ?in|sign ?up|mobile number|otp/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const squash = (text) => (text || "").replace(/\s+/g, " ").trim();
const isField = (el) => /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable;
const isTextField = (el) => el.isContentEditable || el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|reset|image|file|range|color|hidden)$/.test(el.type));

class Refusal extends Error {}

const numbers = new WeakMap(); // element → number, kept while the page lives so numbers stay valid
const items = new Map();
let lastNumber = 0;

function numberOf(el) {
  if (!numbers.has(el)) {
    numbers.set(el, ++lastNumber);
    items.set(lastNumber, new WeakRef(el));
  }
  return numbers.get(el);
}

function visible(el) {
  // A wrapper without a box of its own counts as hidden to Chrome, though what's inside it shows.
  if (getComputedStyle(el).display === "contents") return true;
  return el.checkVisibility({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: false });
}

const TICK = 'input[type="checkbox"], input[type="radio"]';

/** Sites often lay a see-through tick box over a drawn one. It can't be seen, but it's the one that works. */
const hiddenTicks = (el) => {
  if (!el.checkVisibility({ visibilityProperty: true })) return [];
  return el.matches(TICK) ? [el] : [...el.querySelectorAll(TICK)];
};

/** Many travel sites use plain boxes as buttons: a click handler (see markPressable in browser.js) or the pointer cursor gives them away. */
function looksPressable(el, style) {
  if (el.hasAttribute("data-roam-press")) return true;
  if (style.cursor !== "pointer") return false;
  const parent = el.parentElement;
  return !parent || getComputedStyle(parent).cursor !== "pointer";
}

function labelledBy(el) {
  const ids = el.getAttribute("aria-labelledby");
  return ids ? squash(ids.split(/\s+/).map((id) => document.getElementById(id)?.textContent || "").join(" ")) : "";
}

/** What a control is called: its text, or the best hint an icon button gives. */
function labelOf(el) {
  if (isField(el)) {
    const direct = el.getAttribute("aria-label") || labelledBy(el) || squash(el.labels?.[0]?.textContent) || el.placeholder;
    return squash(direct || el.title || nearbyText(el) || el.name || el.id).slice(0, 80);
  }
  const text = squash(el.innerText);
  if (text) return text;
  const hint = el.getAttribute("aria-label") || labelledBy(el) || el.title || el.querySelector("img[alt]:not([alt=''])")?.alt || el.querySelector("svg title")?.textContent;
  if (hint) return squash(hint);
  const names = [el, ...el.querySelectorAll("*")].slice(0, 6).map((node) => `${node.getAttribute("data-cy") || ""} ${node.getAttribute("data-testid") || ""} ${node.id} ${node.getAttribute("class") || ""}`).join(" ");
  return /close|cross|dismiss/i.test(names) ? "close" : "";
}

function nearbyText(el) {
  for (let up = el.parentElement, steps = 0; up && steps < 5; up = up.parentElement, steps++) {
    const text = squash(up.innerText);
    if (text) return text.slice(0, 60);
  }
  return "";
}

/** Some sites only show a choice through a style name. */
const drawnSelected = (el) =>
  squash(el.textContent).length < 40 && [el, ...el.children].some((node) => /(^|[\s_-])(selected|active|checked)([\s_-]|$)/i.test(node.getAttribute("class") || ""));

function stateOf(el) {
  const states = [];
  if (el.checked || el.getAttribute("aria-checked") === "true") states.push("ticked");
  if (el.getAttribute("aria-selected") === "true" || el.getAttribute("aria-pressed") === "true" || drawnSelected(el)) states.push("selected");
  if (el.disabled || el.getAttribute("aria-disabled") === "true") states.push("unavailable");
  return states.length ? ` (${states.join(", ")})` : "";
}

function describeField(el) {
  const label = labelOf(el);
  if (isTextField(el)) {
    // Personal fields are named but never read out.
    const value = refuseField({ type: el.type, autocomplete: el.autocomplete, label }) ? "" : squash(el.value ?? el.innerText).slice(0, 60);
    return `[${numberOf(el)} field: ${label}${value ? ` = "${value}"` : ""}]`;
  }
  if (el.tagName === "SELECT") return `[${numberOf(el)} list: ${label} = "${squash(el.selectedOptions[0]?.textContent)}"]`;
  if (el.type === "checkbox" || el.type === "radio") return `[${numberOf(el)} ${el.type}: ${label}${stateOf(el)}]`;
  return `[${numberOf(el)} ${el.value || label}]`;
}

/**
 * The page as lines. Small boxes, like one flight in a list, become one line;
 * bigger ones are split into what's inside them.
 */
function readLines(root) {
  const build = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return { text: squash(node.data), lines: null };
    if (node.nodeType !== Node.ELEMENT_NODE || SKIP.has(node.tagName.toUpperCase())) return null;
    if (!visible(node)) {
      const ticks = hiddenTicks(node);
      return ticks.length ? { text: ticks.map(describeField).join(" "), lines: null } : null;
    }
    if (isField(node)) return node.type === "hidden" || node.type === "file" ? null : { text: describeField(node), lines: null };
    const style = getComputedStyle(node);
    const control = node.matches(CONTROL) || looksPressable(node, style);
    const children = [];
    for (const child of (node.shadowRoot || node).childNodes) {
      const built = build(child);
      if (!built || !(built.text || built.lines)) continue;
      // Screen-reader copies and animations say the same words again and again.
      if (built.text?.length > 3 && built.text === children.at(-1)?.text) continue;
      children.push(built);
    }
    const height = node.getBoundingClientRect().height;
    const text = children.every((child) => !child.lines) ? children.map((child) => child.text).filter(Boolean).join(" ") : "";
    const fits = text && text.length <= LINE_MAX && (height <= LINE_HEIGHT_MAX || children.length === 1);
    // A button in a wrapper that also listens: one number is enough.
    if (control && fits && /^\[\d+ [^[\]]*\]$/.test(text)) return { text, lines: null };
    if (control && (fits || !children.length)) {
      const label = text || labelOf(node);
      return label ? { text: `[${numberOf(node)} ${label}${stateOf(node)}]`, lines: null } : null;
    }
    if (fits) return { text, lines: null };
    if (!children.length) return null;
    const lines = children.flatMap((child) => child.lines || [child.text]);
    // A big box that can be pressed, like a whole hotel card: say so on its first line.
    if (control && lines.length <= 15) lines[0] = `[${numberOf(node)} open this] ${lines[0]}`;
    return { text: "", lines };
  };
  const built = build(root);
  const lines = built ? built.lines || [built.text] : [];
  const seen = new Set(); // many sites carry their menu twice
  return lines.map((line) => line.slice(0, 1200)).filter((line) => {
    const words = withoutNumbers(line);
    if (!line || (line.length > 60 && seen.has(words))) return false;
    seen.add(words);
    return true;
  });
}

/** A box covering the middle of the page, such as a sign-in pop-up. */
function popUp() {
  let el = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  let found = null;
  for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    if (el.matches('dialog[open], [role="dialog"], [aria-modal="true"]') || (style.position === "fixed" && +style.zIndex > 5)) found = el;
  }
  return found && squash(found.innerText) ? found : null;
}

const PRICE = /(?:₹|Rs\.?)\s?\d/g;
const NOTHING = /no (flights|trains|buses|hotels|results)|not found/i;

/** Waits for the page to stop changing. With `prices`, waits for results to finish arriving. */
async function settle({ most = 5000, prices = false } = {}) {
  const started = Date.now();
  let changedAt = started;
  const observer = new MutationObserver(() => { changedAt = Date.now(); });
  observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  let count = -1;
  let countedAt = started;
  const enough = () => {
    if (!prices) return true;
    const text = document.body?.innerText || "";
    const now = text.match(PRICE)?.length || 0;
    if (now !== count) {
      count = now;
      countedAt = Date.now();
      return false;
    }
    return Date.now() - started > 2500 && Date.now() - countedAt > 1200 && (count > 0 || NOTHING.test(text));
  };
  await sleep(300);
  while (Date.now() - started < most) {
    // Countdown clocks and banners never go quiet, so don't hold out for them.
    const quiet = Date.now() - changedAt > 500 || Date.now() - started > 1500;
    if (enough() && quiet && document.readyState !== "loading") break;
    await sleep(prices ? 400 : 150);
  }
  observer.disconnect();
}

/** A line without item numbers or countdown clocks, to tell whether it's really new. */
const withoutNumbers = (line) => line.replace(/\[\d+ /g, "[").replace(/\d+ (hr|min|sec)s?\b/g, "");
let shown = new Set(); // what the last reading or scroll already gave

/** The part of the page that scrolls: the page itself, or the panel in the middle that holds the results. */
function scroller() {
  const page = document.scrollingElement;
  if (page.scrollHeight > innerHeight + 200) return page;
  let best = page;
  for (const x of [0.5, 0.65, 0.35]) {
    for (let el = document.elementFromPoint(innerWidth * x, innerHeight * 0.7); el && el !== document.body; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 80 && /auto|scroll/.test(getComputedStyle(el).overflowY) && (best === page || el.clientWidth > best.clientWidth)) best = el;
    }
  }
  return best;
}

function read({ part = 1, find = "" } = {}) {
  const cover = popUp();
  const lines = readLines(document.body);
  shown = new Set(lines.map(withoutNumbers));
  const result = { title: document.title.slice(0, 120), address: location.hostname + location.pathname.slice(0, 80) };
  if (cover) {
    const text = squash(cover.innerText);
    result.covered_by = SIGN_IN_TEXT.test(text) ? "a sign-in box" : "a pop-up";
    result.cover = readLines(cover).join("\n").slice(0, 3500);
    // A whole panel, like a seat map, is what the page is about now.
    if (result.cover.length > 1000 && !find) return { ...result, part: 1, parts: 1, text: "(covered)" };
  }
  if (find) {
    const words = find.toLowerCase().split(/\s+/);
    const hits = lines.filter((line) => words.every((word) => line.toLowerCase().includes(word)));
    result.text = hits.join("\n").slice(0, PART_CHARS);
    result.matches = hits.length;
    return result;
  }
  const parts = [""];
  for (const line of lines) {
    if (parts.at(-1).length + line.length > PART_CHARS && parts.at(-1)) parts.push("");
    parts[parts.length - 1] += `${line}\n`;
  }
  const at = Math.min(part, parts.length);
  // Said with every reading, because "cheapest" from half a list is a guess.
  const area = scroller();
  const more = parts.length > 1 || area.scrollHeight > area.clientHeight + 200;
  return {
    ...result, part: at, parts: parts.length, text: parts[at - 1].trim(),
    ...(more && { incomplete: "Not everything on this page. Before saying which is cheapest, earliest or best, press the site’s own sort for it, once (a second press can undo it), then use the top result." }),
  };
}

function locate(number) {
  const el = items.get(number)?.deref();
  if (!el?.isConnected) throw new Refusal("That item is no longer on the page. Read the page again.");
  return el;
}

let ring;
function highlight(el, lasting = 1200) {
  ring?.remove();
  const box = el.getBoundingClientRect();
  ring = document.createElement("div");
  Object.assign(ring.style, {
    position: "fixed", left: `${box.left - 5}px`, top: `${box.top - 5}px`, width: `${box.width + 10}px`, height: `${box.height + 10}px`,
    border: "3px solid #7a4fd4", borderRadius: "10px", boxShadow: "0 0 0 5px rgba(139, 92, 246, 0.28)", boxSizing: "border-box",
    pointerEvents: "none", zIndex: "2147483647", transition: "opacity 0.3s",
  });
  document.documentElement.append(ring);
  const mine = ring;
  const follow = () => {
    if (!mine.isConnected) return;
    const now = el.getBoundingClientRect();
    mine.style.left = `${now.left - 5}px`;
    mine.style.top = `${now.top - 5}px`;
    requestAnimationFrame(follow);
  };
  follow();
  setTimeout(() => mine.remove(), lasting);
}

async function bringIntoView(el) {
  const box = el.getBoundingClientRect();
  if (box.top < 60 || box.bottom > innerHeight - 20) el.scrollIntoView({ block: "center", behavior: "instant" });
  await sleep(120);
}

/** The result a small thing belongs to, so the whole flight is ringed and not just its price. */
function cardOf(el) {
  let card = el;
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    const box = up.getBoundingClientRect();
    if (box.height > 320 || box.width > innerWidth * 0.95) break;
    card = up;
  }
  return card;
}

const cardOfTick = (el) => el.closest('label, li, [role="listitem"]') || el.parentElement.parentElement || el;

/** `direct` presses the box itself, when something that mustn’t be pressed sits in its middle. */
function press(el, direct = false) {
  if (el.matches(TICK)) return el.click(); // often see-through, so there's nothing to aim at
  const box = el.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const top = document.elementFromPoint(x, y);
  const reachable = top && (el.contains(top) || top.contains(el) || top.closest("label")?.contains(el));
  if (!reachable) {
    const cover = popUp();
    if (cover && !cover.contains(el)) throw new Refusal(`${SIGN_IN_TEXT.test(cover.innerText) ? "A sign-in box" : "A pop-up"} is covering the page. Close it first, or ask the user to.`);
  }
  const target = !direct && reachable && el.contains(top) ? top : el;
  const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y, button: 0 };
  target.dispatchEvent(new PointerEvent("pointerover", init));
  target.dispatchEvent(new MouseEvent("mouseover", init));
  target.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerId: 1, isPrimary: true, buttons: 1 }));
  target.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
  if (isTextField(el)) el.focus();
  target.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerId: 1, isPrimary: true }));
  target.dispatchEvent(new MouseEvent("mouseup", init));
  if (typeof target.click === "function") target.click();
  else target.dispatchEvent(new MouseEvent("click", init));
}

const SMALL = 60; // longer than this is a whole card, not a button's own words

/** Why an element can't be pressed. A press also reaches the boxes around it, so a button's inner text counts as the button. */
function pressRefusal(el) {
  if (isTextField(el)) return null;
  if (el.closest('[class*="seat" i], [id*="seat" i], [aria-label*="seat" i]') && /^(₹\s?[\d,]+|\d{0,2}[A-Z]?\d{0,2})$/.test(squash(el.innerText))) return "Choosing a seat is for the user to do.";
  const own = refuseClick(labelOf(el)) || refuseClick(el.getAttribute("aria-label")) || (isField(el) && refuseClick(el.value));
  if (own) return own;
  for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
    const words = squash(up.textContent);
    if (words.length > SMALL) break;
    if (refuseClick(words)) return refuseClick(words);
  }
  return null;
}

/** Does the middle of a box land on something inside it that mustn't be pressed, like Book on a flight? */
function middleIsRefused(el) {
  const box = el.getBoundingClientRect();
  const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
  return Boolean(hit && hit !== el && el.contains(hit) && squash(hit.textContent).length <= SMALL && pressRefusal(hit));
}

const actions = {
  async settle(options) {
    await settle(options);
    return {};
  },
  async read(options) {
    return read(options);
  },
  async click({ item }) {
    const el = locate(item);
    const refusal = pressRefusal(el);
    if (refusal) throw new Refusal(refusal);
    if (el.disabled || el.getAttribute("aria-disabled") === "true") throw new Refusal("That button isn’t available right now.");
    await bringIntoView(el);
    highlight(visible(el) ? el : cardOfTick(el));
    await sleep(250);
    // Checked again right before pressing, as pages change under you.
    const late = pressRefusal(el);
    if (late) throw new Refusal(late);
    press(el, middleIsRefused(el));
    return { pressed: labelOf(el).slice(0, 80) };
  },
  async type({ item, text }) {
    let el = locate(item);
    if (!isTextField(el)) {
      const inner = [...el.querySelectorAll("input, textarea")].find((field) => isTextField(field) && visible(field));
      if (!inner) throw new Refusal("That isn’t a text field. Click it first, then read the page to find the field.");
      el = inner;
    }
    const refusal = refuseField({ type: el.type, autocomplete: el.autocomplete, label: `${labelOf(el)} ${el.name || ""} ${el.placeholder || ""} ${el.id}` });
    if (refusal) throw new Refusal(refusal);
    await bringIntoView(el);
    highlight(el);
    press(el);
    if (el.isContentEditable) {
      el.textContent = text;
    } else {
      // React keeps its own copy of the value, so it has to be set the way typing would.
      const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const set = Object.getOwnPropertyDescriptor(proto, "value").set;
      set.call(el, "");
      el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "deleteContentBackward" }));
      set.call(el, text);
    }
    el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }));
    el.dispatchEvent(new KeyboardEvent("keyup", { bubbles: true, key: text.at(-1) }));
    return { typed: text, field: labelOf(el) };
  },
  async scroll({ direction }) {
    const area = scroller();
    const height = area === document.scrollingElement ? innerHeight : area.clientHeight;
    const to = { down: area.scrollTop + height * 0.85, up: area.scrollTop - height * 0.85, top: 0, bottom: area.scrollHeight }[direction];
    area.scrollTo({ top: to, behavior: "smooth" });
    await sleep(1000);
    const fresh = readLines(document.body).filter((line) => !shown.has(withoutNumbers(line)));
    for (const line of fresh) shown.add(withoutNumbers(line));
    return {
      at_top: area.scrollTop < 5,
      at_bottom: area.scrollTop + height > area.scrollHeight - 5,
      newly_shown: fresh.join("\n").slice(0, PART_CHARS) || "nothing new",
    };
  },
  async point({ item }) {
    const el = cardOf(locate(item));
    await bringIntoView(el);
    highlight(el, 8000);
    return { shown: true };
  },
};

if (!globalThis.__roam) {
  globalThis.__roam = async (name, args) => {
    try {
      return { ok: true, value: await actions[name](args || {}) };
    } catch (error) {
      if (!(error instanceof Refusal)) console.error("Roam:", error);
      return { ok: false, error: error instanceof Refusal ? error.message : "That didn’t work on this page." };
    }
  };
  // The user's own mouse and keyboard always win. Roam's presses aren't "trusted", so they don't count.
  const tell = (event) => {
    if (!event.isTrusted) return;
    chrome.runtime.sendMessage({ roam: event.key === "Escape" ? "stop" : "user-acted" }).catch(() => {});
  };
  addEventListener("pointerdown", tell, true);
  addEventListener("keydown", tell, true);
}
