import { VoiceError } from "../../lib/voice/schema.js";
import { KINDS } from "../../lib/browse/sites.js";
import { shareableAddress } from "../../lib/browse/handoff.js";
import { createJob, failSearch, guide, missingDetails, optionBy, recordOptions, searchesOf, siteName, toFind, updateJob } from "../../lib/browse/job.js";
import { saveToTrip } from "./roam.js";

/**
 * The search being worked on in this window, with its checklist. It's kept
 * after every step until Chrome closes, so closing the panel doesn't lose it.
 */
export class JobBook {
  /**
   * `getPage()` gives what Roam has really read in the tab in front: `{ site, url, numbers }`.
   * `fromTrip(said)` resolves to a search request filled in from the trip open in Roam.
   */
  constructor({ windowId, getSites, getPage, fromTrip, onChange }) {
    Object.assign(this, { key: `job-${windowId}`, getSites, getPage, fromTrip, onChange });
    this.job = null;
  }

  async load() {
    const { [this.key]: saved } = await chrome.storage.session.get(this.key);
    this.job = saved || null;
  }

  async keep(job) {
    this.job = job;
    if (job) await chrome.storage.session.set({ [this.key]: job });
    else await chrome.storage.session.remove(this.key);
    this.onChange();
  }

  /** A search handed over by the Roam site. */
  async accept({ tabId, at: _at, ...request }) {
    await this.keep({ ...createJob(request), tabId });
  }

  guide() {
    return guide(this.job, this.getSites());
  }

  /** What's left to search, if Gemini could be getting on with it: null when it's the user's turn. */
  unfinished() {
    if (!this.job || missingDetails(this.job).length || !searchesOf(this.job).some(({ status }) => status === "waiting")) return null;
    return this.guide().next;
  }

  /** The checklist needs the trip's details before a search opens, or it can't follow along. Said once per gap. */
  beforeSearch() {
    const gap = this.job && missingDetails(this.job).join();
    if (!gap || gap === this.gap) return;
    this.gap = gap;
    throw new VoiceError(`The checklist is still missing: ${gap}. Call search_plan with what the user told you, then do what it says next.`);
  }

  open() {
    if (!this.job) throw new VoiceError("There’s no checklist yet. Call search_plan first.");
    return this.job;
  }

  async run(name, args) {
    switch (name) {
      case "search_plan": {
        const kinds = args.kinds?.map((kind) => kind.toLowerCase());
        if (kinds?.some((kind) => !KINDS.includes(kind))) throw new VoiceError(`kinds can only be: ${KINDS.join(", ")}.`);
        for (const key of ["start", "end"]) {
          if (args[key] && !(/^\d{4}-\d{2}-\d{2}$/.test(args[key]) && args[key] >= new Date().toLocaleDateString("en-CA"))) throw new VoiceError(`${key} must be a date from today on, written YYYY-MM-DD.`);
        }
        let { job } = this;
        if (args.for_open_trip) {
          if (!kinds && !job) throw new VoiceError("Say what to search for in kinds.");
          const said = Object.fromEntries(["request", "from", "start", "end", "adults", "budget"].filter((key) => args[key] !== undefined).map((key) => [key, args[key]]));
          const { request } = await this.fromTrip({ ...said, kinds: kinds || job.kinds });
          // A different trip starts a new checklist; the same one carries on.
          if (job?.tripId !== request.tripId) job = createJob(request);
        }
        if (!job && !kinds) throw new VoiceError("Say what to search for in kinds.");
        await this.keep(job ? updateJob(job, { ...args, kinds }) : createJob({ ...args, id: crypto.randomUUID(), kinds }));
        return this.guide();
      }
      case "search_record": {
        const job = this.open();
        const page = await this.getPage();
        const unseen = args.options.filter(({ price }) => !page.numbers.has(String(Math.round(price))));
        if (unseen.length) throw new VoiceError(`These prices aren’t on the page you read in this tab: ${unseen.map(({ price }) => price).join(", ")}. Read it again and copy them exactly.`);
        // Said once: the user may have asked for something the lowest one doesn't have.
        if (page.lowest && page.lowest < Math.min(...args.options.map(({ price }) => price)) && this.questioned !== page.lowest) {
          this.questioned = page.lowest;
          throw new VoiceError(`The list also shows a stay for ₹${page.lowest}, which is lower. Include it, or send the same options again if it doesn't fit what the user asked for.`);
        }
        await this.keep(recordOptions(job, args, { site: page.site, url: shareableAddress(page.url), now: Date.now() }));
        return this.guide();
      }
      case "search_failed":
        await this.keep(failSearch(this.open(), args, this.getSites()));
        return this.guide();
      case "search_save_result":
        return this.save(args.option);
      default:
        throw new VoiceError(`There is no action called ${name}.`);
    }
  }

  async save(number) {
    const job = this.open();
    const option = optionBy(job, number);
    const trip = await saveToTrip(toFind(option, job), job);
    await this.keep({ ...this.job, saved: [...new Set([...this.job.saved, number])] });
    return { saved: option.title, found_on: siteName(option.site), trip, note: "Saved as found, not booked." };
  }

  /** Same search, from the first site again. */
  async restart() {
    await this.keep({ ...this.job, results: {}, options: [], saved: [] });
  }
}
