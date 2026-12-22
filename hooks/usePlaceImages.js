"use client";

import { useEffect, useMemo, useState } from "react";
import { distanceKm } from "@/lib/geo";

const API = "https://en.wikipedia.org/w/api.php";
const BATCH_SIZE = 50;
const MAX_APART_KM = 60; // parks and lakes are big, and pins on them vary
const imageCache = new Map();

async function fetchBatch(titles, signal) {
  const params = new URLSearchParams({
    action: "query",
    prop: "pageimages|coordinates",
    colimit: "max",
    pilimit: "max",
    piprop: "thumbnail",
    pithumbsize: "320",
    redirects: "1",
    format: "json",
    formatversion: "2",
    origin: "*",
    titles: titles.join("|"),
  });
  const response = await fetch(`${API}?${params}`, { signal });
  if (!response.ok) throw new Error("Wikipedia request failed");
  const { query = {} } = await response.json();

  const resolve = new Map(titles.map((title) => [title, title]));
  for (const step of [...(query.normalized || []), ...(query.redirects || [])]) {
    for (const [original, current] of resolve) {
      if (current === step.from) resolve.set(original, step.to);
    }
  }
  const found = new Map((query.pages || []).map((page) => [page.title, page.thumbnail ? { src: page.thumbnail.source, at: page.coordinates?.[0] } : null]));
  for (const [original, finalTitle] of resolve) {
    imageCache.set(original, found.get(finalTitle) ?? null);
  }
}

/**
 * Photos by Wikipedia title. An entry can be { title, latitude, longitude }:
 * then an article about somewhere else of the same name doesn't count.
 */
export function usePlaceImages(entries) {
  const [, setVersion] = useState(0);
  const titles = entries.map((entry) => (typeof entry === "string" ? entry : entry?.title));
  const key = [...new Set(titles.map((title) => title?.trim()).filter(Boolean))].join("|");
  const wanted = useMemo(() => (key ? key.split("|") : []), [key]);

  useEffect(() => {
    const missing = wanted.filter((title) => !imageCache.has(title));
    if (!missing.length) return;
    const controller = new AbortController();
    const batches = [];
    for (let i = 0; i < missing.length; i += BATCH_SIZE) {
      batches.push(fetchBatch(missing.slice(i, i + BATCH_SIZE), controller.signal).catch(() => {}));
    }
    Promise.all(batches).then(() => {
      if (!controller.signal.aborted) setVersion((v) => v + 1);
    });
    return () => controller.abort();
  }, [wanted]);

  const spots = new Map(entries.filter((entry) => entry?.latitude != null).map((entry) => [entry.title.trim(), entry]));
  return Object.fromEntries(wanted.map((title) => {
    const image = imageCache.get(title);
    const spot = spots.get(title);
    const elsewhere = image?.at && spot && distanceKm(spot, { latitude: image.at.lat, longitude: image.at.lon }) > MAX_APART_KM;
    return [title, image && !elsewhere ? image.src : null];
  }));
}
