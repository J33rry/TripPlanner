import { VoiceError } from "../../lib/voice/schema.js";
import { SITES, isPrivatePage, lowestStay, searchAddress, siteOf } from "../../lib/browse/sites.js";
import { parseBrowseCall } from "../../lib/browse/tools.js";

// Roam's hands: opens and works tabs in its own "Roam" tab group, and no
// others. Every action checks the tab's group and address again first.

const GROUP_TITLE = "Roam";
const LOAD_MS = 9 * 1000; // adverts and trackers can keep a page "loading" long after it can be used
const MAX_TABS = 6;

const PAUSED = "Paused, because the user clicked or typed in the page. Do nothing more. Just tell them you’ve paused and they can ask when they want you to carry on.";
const PRIVATE = "This page is for signing in, traveller details or paying. You can’t see or use it; the user takes over from here.";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Runs in the page's own world, where React keeps its click handlers, and
 * marks the boxes that have one. It only adds an attribute; the labels are
 * still checked before anything is pressed.
 */
function markPressable() {
  for (const el of document.body?.querySelectorAll("div, li, p, span, img, label, td") || []) {
    const key = Object.keys(el).find((name) => name.startsWith("__reactProps$"));
    if (key && typeof el[key]?.onClick === "function") el.setAttribute("data-roam-press", "");
  }
}

export class RoamBrowser {
  /**
   * `getSites()` returns the ids of the sites the user has left on;
   * `onActivity(text)` says what's happening; `runOther(name, args)` does the
   * actions that aren't about tabs (see jobs.js).
   */
  constructor({ windowId, getSites, onActivity, runOther }) {
    Object.assign(this, { windowId, getSites, onActivity, runOther });
    this.seen = []; // the latest readings: { tabId, text }
    this.groupKey = `group-${windowId}`;
    this.groupId = null;
    this.tabId = null;
    this.paused = false;
    this.stopped = false;
    this.queue = Promise.resolve();
  }

  async tabs() {
    if (this.groupId === null) {
      // Remembered by id, so a group the user happens to name "Roam" is never mistaken for this one.
      const { [this.groupKey]: saved } = await chrome.storage.session.get(this.groupKey);
      if (saved === undefined) return [];
      this.groupId = saved;
    }
    return chrome.tabs.query({ groupId: this.groupId }).catch(() => []);
  }

  /** Is this tab one of Roam's? Messages from any other tab are ignored. */
  async owns(tabId) {
    return (await this.tabs()).some((tab) => tab.id === tabId);
  }

  /** The tab being worked on: the Roam tab in front, or the last one used. */
  async current() {
    const tabs = await this.tabs();
    const tab = tabs.find(({ active }) => active) || tabs.find(({ id }) => id === this.tabId);
    if (!tab) throw new VoiceError("No Roam tab is open. Open a search first.");
    this.tabId = tab.id;
    return tab;
  }

  /** Checked before every look or touch, because pages move on by themselves. */
  check(tab) {
    if (this.stopped) throw new VoiceError("The user stopped you.");
    if (this.paused) throw new VoiceError(PAUSED);
    const address = tab.pendingUrl || tab.url;
    if (!siteOf(address, this.getSites())) throw new VoiceError("This tab has left the sites you may use, so you can’t see it. Go back, or open a new search.");
    if (isPrivatePage(address)) throw new VoiceError(PRIVATE);
  }

  async inPage(tabId, name, args) {
    this.check(await chrome.tabs.get(tabId));
    const target = { tabId };
    try {
      await chrome.scripting.executeScript({ target, files: ["page.js"] });
      const [{ result }] = await chrome.scripting.executeScript({ target, func: (...call) => globalThis.__roam(...call), args: [name, args || {}] });
      if (!result) throw new VoiceError("The page changed while you were using it. Read it again.");
      if (!result.ok) throw new VoiceError(result.error);
      return result.value;
    } catch (error) {
      if (error instanceof VoiceError) throw error;
      console.warn("Roam couldn’t use the page:", error?.message);
      throw new VoiceError("The page changed or wouldn’t load. Try reading it again.");
    }
  }

  async remember(tabId, text) {
    const url = (await chrome.tabs.get(tabId).catch(() => null))?.url;
    this.seen = [...this.seen, { tabId, text, url }].slice(-12);
  }

  /** The address of the latest page read that shows this price, or null. */
  pageWithPrice(price) {
    const wanted = String(Math.round(price));
    const reading = this.seen.findLast(({ text }) => [...text.matchAll(/\d[\d,]*/g)].some(([number]) => number.replace(/,/g, "") === wanted));
    return reading ? reading.url || "" : null;
  }

  /** What was really read in the tab in front, to check Gemini's notes against. */
  async evidence() {
    const tab = await this.current();
    this.check(tab);
    const text = this.seen.filter(({ tabId }) => tabId === tab.id).map((reading) => reading.text).join("\n");
    const numbers = new Set([...text.matchAll(/\d[\d,]*/g)].map(([number]) => number.replace(/,/g, "")));
    const site = siteOf(tab.url, this.getSites());
    return { site, url: tab.url, numbers, lowest: SITES[site].noSort ? lowestStay(text) : null };
  }

  async loaded(tabId) {
    const started = Date.now();
    await sleep(250);
    while (Date.now() - started < LOAD_MS) {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      if (!tab) throw new VoiceError("The user closed that tab.");
      if (tab.status === "complete") return;
      await sleep(200);
    }
  }

  /** Waits for the page, then reads it. Pages can jump once or twice on the way, so one retry. */
  async readAfter(tabId, { prices = false, ...options } = {}) {
    for (let attempt = 0; ; attempt++) {
      await this.loaded(tabId);
      try {
        await this.inPage(tabId, "settle", { most: prices ? 14000 : 4000, prices });
        await chrome.scripting.executeScript({ target: { tabId }, world: "MAIN", func: markPressable }).catch(() => {});
        const page = await this.inPage(tabId, "read", options);
        await this.remember(tabId, `${page.text}\n${page.cover || ""}`);
        return page;
      } catch (error) {
        if (attempt || this.stopped || this.paused || error.message === PRIVATE) throw error;
        await sleep(700);
      }
    }
  }

  async open(url) {
    const open = await this.tabs();
    if (open.length >= MAX_TABS) throw new VoiceError(`There are already ${MAX_TABS} Roam tabs. Ask the user which to close.`);
    const tab = await chrome.tabs.create({ url, active: true, windowId: this.windowId });
    if (open.length) {
      await chrome.tabs.group({ groupId: this.groupId, tabIds: tab.id });
    } else {
      this.groupId = await chrome.tabs.group({ tabIds: tab.id, createProperties: { windowId: this.windowId } });
      await chrome.storage.session.set({ [this.groupKey]: this.groupId });
      await chrome.tabGroups.update(this.groupId, { title: GROUP_TITLE, color: "purple" });
    }
    this.tabId = tab.id;
    return tab.id;
  }

  async describe() {
    const tabs = await this.tabs();
    return tabs.map((tab, index) => {
      const site = siteOf(tab.url, this.getSites());
      return { tab: index + 1, site: site ? SITES[site].name : "not a site you may use", title: site ? tab.title?.slice(0, 80) : undefined, in_front: tab.active || undefined };
    });
  }

  async pick(number) {
    const tab = (await this.tabs())[number - 1];
    if (!tab) throw new VoiceError("There’s no Roam tab with that number. Use web_tabs list.");
    return tab;
  }

  /** Runs one action. They go one at a time, even if Gemini asks for several at once. */
  run(name, args) {
    const turn = this.queue.then(() => this.act(name, parseBrowseCall(name, args)));
    this.queue = turn.catch(() => {});
    return turn.finally(() => this.onActivity(""));
  }

  async act(name, args) {
    if (this.stopped) throw new VoiceError("The user stopped you.");
    if (this.paused) throw new VoiceError(PAUSED);
    switch (name) {
      case "web_search": {
        const { name: site } = SITES[args.site];
        if (!this.getSites().includes(args.site)) throw new VoiceError(`The user has switched ${site} off in the panel.`);
        const { url, filled } = searchAddress(args);
        this.onActivity(`Opening ${site} ${args.kind}`);
        const page = await this.readAfter(await this.open(url), { prices: filled });
        return { page, ...(!filled && { note: `${site} has no search link for ${args.kind}, so this is its start page. Fill in the form.` }) };
      }
      case "web_read": {
        this.onActivity(args.find ? `Looking for “${args.find}”` : "Reading the page");
        return { page: await this.readAfter((await this.current()).id, args) };
      }
      case "web_click": {
        const tab = await this.current();
        this.onActivity("Pressing a button");
        const before = new Set((await chrome.tabs.query({ windowId: this.windowId })).map(({ id }) => id));
        const { pressed } = await this.inPage(tab.id, "click", args);
        await sleep(500);
        const next = await this.adopt(tab.id, before);
        return { pressed, ...(next !== tab.id && { note: "It opened in a new Roam tab." }), page: await this.readAfter(next) };
      }
      case "web_type": {
        const tab = await this.current();
        this.onActivity(`Typing “${args.text}”`);
        const typed = await this.inPage(tab.id, "type", args);
        await sleep(700);
        return { ...typed, page: await this.readAfter(tab.id) };
      }
      case "web_scroll":
        this.onActivity("Scrolling");
        return this.scroll((await this.current()).id, args);
      case "web_point":
        this.onActivity("Showing you");
        return this.inPage((await this.current()).id, "point", args);
      case "web_back": {
        const tab = await this.current();
        this.onActivity("Going back");
        await chrome.tabs.goBack(tab.id).catch(() => { throw new VoiceError("There’s nothing to go back to."); });
        return { page: await this.readAfter(tab.id) };
      }
      case "web_tabs": {
        if (args.action === "list") return { tabs: await this.describe() };
        if (args.tab === undefined) throw new VoiceError("Say which tab, using its number from web_tabs list.");
        const tab = await this.pick(args.tab);
        if (args.action === "close") {
          await chrome.tabs.remove(tab.id);
          return { closed: true, tabs: await this.describe() };
        }
        await chrome.tabs.update(tab.id, { active: true });
        this.tabId = tab.id;
        this.onActivity("Switching tabs");
        return { page: await this.readAfter(tab.id) };
      }
      default:
        this.onActivity(name === "search_save_result" ? "Saving to your trip" : "Updating the checklist");
        return this.runOther(name, args);
    }
  }

  async scroll(tabId, args) {
    const result = await this.inPage(tabId, "scroll", args);
    await this.remember(tabId, result.newly_shown);
    return result;
  }

  /** A press can open a new tab. It joins the group, so it's Roam's to use, if it's on an allowed site. */
  async adopt(openerId, before) {
    const opened = (await chrome.tabs.query({ windowId: this.windowId })).find((tab) => tab.openerTabId === openerId && !before.has(tab.id));
    if (!opened) return openerId;
    if (opened.groupId !== this.groupId) await chrome.tabs.group({ groupId: this.groupId, tabIds: opened.id });
    this.tabId = opened.id;
    await chrome.tabs.update(opened.id, { active: true });
    return opened.id;
  }
}
