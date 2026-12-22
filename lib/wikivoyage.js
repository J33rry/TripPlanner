// Reads the "See" and "Do" lists out of a Wikivoyage page. Editors write each
// place as a template, {{see | name=… | lat=… | long=… | content=…}}, so no AI
// is needed. Text is CC BY-SA: only names and positions are used, with credit.

const LISTS = { see: "sightseeing", do: "activity" };

/** The {{…}} templates in some wikitext, outermost only, without their braces. */
function templates(text) {
  const found = [];
  for (let start = text.indexOf("{{"); start !== -1; ) {
    let depth = 0;
    let end = start;
    for (; end < text.length; end++) {
      if (text.startsWith("{{", end)) { depth += 1; end += 1; }
      else if (text.startsWith("}}", end)) { depth -= 1; end += 1; if (!depth) break; }
    }
    if (depth) { // never closed: carry on after it
      start = text.indexOf("{{", start + 2);
      continue;
    }
    found.push(text.slice(start + 2, end - 1));
    start = text.indexOf("{{", end + 1);
  }
  return found;
}

/** Splits on "|", but not on the ones inside a link or another template. */
function fields(template) {
  const parts = [""];
  let depth = 0;
  for (let i = 0; i < template.length; i++) {
    const pair = template.slice(i, i + 2);
    if (pair === "{{" || pair === "[[") depth += 1;
    else if (pair === "}}" || pair === "]]") depth -= 1;
    else {
      if (template[i] === "|" && depth <= 0) parts.push("");
      else parts[parts.length - 1] += template[i];
      continue;
    }
    parts[parts.length - 1] += pair;
    i += 1;
  }
  return parts;
}

const plain = (value) =>
  value
    .replace(/<!--.*?-->/gs, "")
    .replace(/<ref.*?(<\/ref>|\/>)/gs, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\{\{.*?\}\}/gs, " ")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/\[\S+ ([^\]]*)\]/g, "$1")
    .replace(/'{2,}/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .replace(/^[\s,;:]+|[\s,;:]+$/g, "");

const coordinate = (value) => (/^-?\d+(\.\d+)?$/.test((value || "").trim()) ? Number(value) : null);

/** [{ name, type, latitude, longitude, notable }] in the page's order. */
export function readListings(wikitext) {
  const places = [];
  for (const template of templates(wikitext || "")) {
    const [title, ...rest] = fields(template);
    const values = {};
    for (const part of rest) {
      const at = part.indexOf("=");
      if (at > 0) values[part.slice(0, at).trim().toLowerCase()] = part.slice(at + 1).trim();
    }
    const word = title.trim().toLowerCase();
    const type = LISTS[word === "listing" ? values.type?.toLowerCase() : word];
    const name = plain(values.name || "");
    if (!type || name.length < 3 || name.length > 80) continue;
    const [latitude, longitude] = [coordinate(values.lat), coordinate(values.long)];
    const placed = latitude != null && longitude != null;
    places.push({ name, type, latitude: placed ? latitude : null, longitude: placed ? longitude : null, notable: Boolean(values.wikidata || values.wikipedia || values.image) });
  }
  return places;
}

/** The part of a page someone going there would read first: well-known places, then the rest. */
export const bestFirst = (listings) => [...listings.filter((place) => place.notable), ...listings.filter((place) => !place.notable)];
