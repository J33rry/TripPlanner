// Photos and a few lines about a place, from Wikipedia and Wikimedia Commons.
// Names alone mislead (Wikipedia's "Fontainhas" is in Cape Verde, not Goa), so
// an article or photo only counts if it's from the place's own spot.
import { distanceKm } from "./geo.js";
import { plainName, samePlace } from "./mergePlaces.js";

const NAMED_KM = 30; // an article with the very same name: parks and beaches are big
export const MAX_PHOTOS = 4;

const pointOf = (page) => {
  const at = page?.coordinates?.[0] ?? page;
  return Number.isFinite(at?.lat) && Number.isFinite(at?.lon) ? { latitude: at.lat, longitude: at.lon } : null;
};

/** Whether the article found by the place's own name is about this place. */
export function isItsArticle(place, page) {
  const at = pointOf(page);
  return Boolean(at) && !page.missing && distanceKm(place, at) <= NAMED_KM;
}

/** The title of the article about this place among those marked nearby, or null. */
export const nearbyArticle = (place, pages) =>
  pages.find((page) => pointOf(page) && samePlace(place, { name: page.title.replace(/\s*\([^)]*\)$/, ""), ...pointOf(page) }, [place.dest]))?.title ?? null;

const GENERAL = new Set(["the", "and", "of", "goa", "fort", "beach", "temple", "museum", "church", "palace", "park", "garden", "view", "point", "city"]);

/** Photos taken there whose file names mention the place, so not every café next door. */
export function photosNamed(place, files) {
  const town = new Set(plainName(place.dest).split(" "));
  const words = plainName(place.name).split(" ").filter((word) => word.length > 3 && !GENERAL.has(word) && !town.has(word));
  if (!words.length) return [];
  return files
    .map(({ title }) => title)
    .filter((title) => /\.(jpe?g|png|webp)$/i.test(title))
    .filter((title) => {
      const name = plainName(title);
      return words.every((word) => name.includes(word)) && !/\b(map|plan|logo|sign|signboard|plaque|notice|ticket|menu)\b/.test(name);
    });
}

const ENTITIES = { "&amp;": "&", "&quot;": '"', "&#039;": "'", "&lt;": "<", "&gt;": ">", "&nbsp;": " " };
/** Commons writes credits as HTML; this is their text. It's only ever shown as text. */
const plain = (html, max) =>
  String(html ?? "").replace(/<[^>]*>/g, " ").replace(/&(amp|quot|#039|lt|gt|nbsp);/g, (entity) => ENTITIES[entity]).replace(/\s+/g, " ").trim().slice(0, max);

const wikimedia = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.endsWith(".wikimedia.org") ? url.href : null;
  } catch {
    return null;
  }
};

/** A Commons file as { src, page, by, license }, or null if it can't be shown with its credit. */
export function readPhoto(page) {
  const info = page?.imageinfo?.[0];
  const src = wikimedia(info?.thumburl);
  const link = wikimedia(info?.descriptionurl);
  const license = plain(info?.extmetadata?.LicenseShortName?.value, 40);
  if (!src || !link || !license) return null;
  return { src, page: link, by: plain(info.extmetadata.Artist?.value, 60), license };
}

/** The first sentence or two of an article. */
export function firstLines(extract, max = 200) {
  const text = String(extract ?? "").replace(/\s*\([^()]*\)/g, "").replace(/\s+([,.;])/g, "$1").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = cut.lastIndexOf(". ");
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}
