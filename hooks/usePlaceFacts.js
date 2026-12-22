"use client";

import { useEffect, useState } from "react";
import { firstLines, isItsArticle, MAX_PHOTOS, nearbyArticle, photosNamed, readPhoto } from "@/lib/placeFacts";

const WIKIPEDIA = "https://en.wikipedia.org/w/api.php";
const COMMONS = "https://commons.wikimedia.org/w/api.php";
const PHOTO_RADIUS_M = "600";
const ARTICLE = { prop: "coordinates|extracts|pageimages|info", inprop: "url", exintro: "1", explaintext: "1", exsentences: "3", piprop: "name", redirects: "1" };
const NOTHING = { photos: [], text: "", article: null };
const cache = new Map();

async function ask(api, params) {
  const response = await fetch(`${api}?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", origin: "*", ...params })}`, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`Wikimedia responded ${response.status}`);
  const answer = await response.json();
  if (answer.error) throw new Error(answer.error.code);
  return answer.query || {};
}

const around = ({ latitude, longitude }, radius, extra) => ({ list: "geosearch", gscoord: `${latitude}|${longitude}`, gsradius: radius, gslimit: "100", ...extra });

async function findArticle(place) {
  const [byName, near] = await Promise.all([
    ask(WIKIPEDIA, { ...ARTICLE, titles: place.name.replaceAll("|", " ") }),
    ask(WIKIPEDIA, around(place, "3000")),
  ]);
  const own = byName.pages?.find((page) => isItsArticle(place, page));
  if (own) return own;
  const title = nearbyArticle(place, near.geosearch || []);
  return title ? (await ask(WIKIPEDIA, { ...ARTICLE, titles: title })).pages?.[0] : null;
}

async function findFacts(place) {
  // Each is worth showing without the other.
  const [article, near] = await Promise.all([
    findArticle(place).catch(() => null),
    ask(COMMONS, around(place, PHOTO_RADIUS_M, { gsnamespace: "6", gsprimary: "all" })).catch(() => ({})),
  ]);
  const titles = [...new Set([...(article?.pageimage ? [`File:${article.pageimage.replaceAll("_", " ")}`] : []), ...photosNamed(place, near.geosearch || [])])].slice(0, MAX_PHOTOS + 2);
  const files = titles.length
    ? await ask(COMMONS, { titles: titles.join("|"), prop: "imageinfo", iiprop: "url|extmetadata", iiurlwidth: "500", iiextmetadatafilter: "Artist|LicenseShortName" }).catch(() => ({}))
    : {};
  const byTitle = new Map((files.pages || []).map((page) => [page.title, readPhoto(page)]));
  return {
    photos: titles.map((title) => byTitle.get(title)).filter(Boolean).slice(0, MAX_PHOTOS),
    text: firstLines(article?.extract),
    article: article?.fullurl?.startsWith("https://en.wikipedia.org/") ? article.fullurl : null,
  };
}

const keyOf = (place) => `${place.name}|${place.latitude.toFixed(3)}|${place.longitude.toFixed(3)}`;

/** { photos, text, article } for a place with a position, or null while they're on their way. */
export function usePlaceFacts(place) {
  const [, setVersion] = useState(0);
  const key = keyOf(place);
  useEffect(() => {
    let gone = false;
    if (!cache.has(key)) cache.set(key, { facts: null, asked: findFacts(place).catch(() => NOTHING).then((facts) => cache.set(key, { facts })) });
    const { facts, asked } = cache.get(key);
    if (!facts) asked.then(() => { if (!gone) setVersion((n) => n + 1); });
    return () => { gone = true; };
    // The key says which place it is; the object itself is new on every edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return cache.get(key)?.facts ?? null;
}
