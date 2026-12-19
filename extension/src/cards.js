import { optionParts } from "../../lib/browse/screen.js";
import { rupees } from "../../lib/browse/job.js";
import { SITES, siteOf } from "../../lib/browse/sites.js";

// Results as things to look at: flights, trains and buses as tickets, places to
// stay as hotel cards, and comparisons as tables. Page text only ever goes in as
// text, never as markup.

const HEADINGS = { flights: "Flights", trains: "Trains", buses: "Buses", hotels: "Places to stay" };
const BASIS = { total: "in total", per_person: "per person", per_night: "per night" };

export const make = (tag, text = "", className = "") => Object.assign(document.createElement(tag), { textContent: text, className });
const box = (tag, className, ...children) => {
  const element = make(tag, "", className);
  element.append(...children.filter(Boolean));
  return element;
};
const chips = (words) => words.length > 0 && box("p", "chips", ...words.map((word) => make("span", word)));

function link(url) {
  const site = url && siteOf(url);
  return site && Object.assign(make("a", `Open on ${SITES[site].name}`), { href: url, target: "_blank", rel: "noopener noreferrer" });
}

const price = (option) => box("div", "price", make("strong", rupees(option.price)), make("small", BASIS[option.basis] || ""));

function ticket(option, action) {
  const { depart, arrive, duration, notes } = optionParts(option);
  const times = (depart || arrive) && box("div", "times",
    make("strong", depart || "—"),
    box("span", "leg", make("small", duration || "")),
    make("strong", arrive || "—"));
  return box("li", "ticket",
    box("div", "top", make("strong", option.title, "name"), price(option)),
    times,
    chips([...(!times && duration ? [duration] : []), ...notes]),
    box("div", "bottom", link(option.url), action));
}

function hotel(option, action) {
  const { notes, duration } = optionParts(option);
  return box("li", "hotel",
    box("div", "top",
      box("div", "who", make("strong", option.title, "name"), option.area && make("small", option.area)),
      option.rating && make("span", `★ ${option.rating}`, "rating")),
    chips([...(duration ? [duration] : []), ...notes]),
    box("div", "bottom", price(option), box("div", "actions", link(option.url), action)));
}

/** One headed list of options of one kind. `action(option)` can add a button to each. */
export function optionList(kind, options, { heading, action } = {}) {
  return box("section", "results",
    make("h3", heading || HEADINGS[kind]),
    box("ul", "", ...options.map((option) => (kind === "hotels" ? hotel : ticket)(option, action?.(option)))));
}

export function table({ heading, columns, rows }) {
  const head = box("tr", "", ...columns.map((column) => Object.assign(make("th", column), { scope: "col" })));
  const body = rows.map(({ cells }) => box("tr", "", ...cells.map((cell, index) => {
    const element = make(index ? "td" : "th", cell);
    if (!index) element.scope = "row";
    return element;
  })));
  const scroller = box("div", "scroller", box("table", "", box("thead", "", head), box("tbody", "", ...body)));
  scroller.tabIndex = 0; // wide tables scroll sideways from the keyboard too
  return box("section", "results", make("h3", heading), scroller);
}

export const result = (item) => (item.type === "table" ? table(item) : optionList(item.kind, item.options, item));
