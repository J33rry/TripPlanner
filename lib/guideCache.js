import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "redis";
import { count } from "./metrics";

// Keeps what travel guides say about a town for a week, in Redis (REDIS_URL)
// when there is one, so the same search isn't paid for again. Best effort:
// without Redis each server process remembers for itself.
const WEEK_S = 7 * 24 * 60 * 60;
const MAX_LOCAL = 200;
const WAIT_MS = 1000;
const local = new Map();

const soon = (promise) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error("Redis timed out")), WAIT_MS).unref())]);

function redis() {
  if (!process.env.REDIS_URL) return null;
  if (!globalThis.__roamGuideCache) {
    const client = createClient({ url: process.env.REDIS_URL, disableOfflineQueue: true, socket: { connectTimeout: WAIT_MS } });
    client.on("error", () => {}); // it reconnects by itself; until then the local copy is used
    globalThis.__roamGuideCache = { client, ready: client.connect().catch(() => {}) };
  }
  return globalThis.__roamGuideCache;
}

async function shared(ask) {
  const cache = redis();
  if (!cache) return null;
  try {
    await soon(cache.ready);
    return await soon(ask(cache.client));
  } catch {
    return null;
  }
}

/** The remembered value for `key`, else what `find()` returns. An empty list or a failure isn't kept, so it's tried again. */
export async function remembered(key, find) {
  const id = `roam:guide:${createHash("sha256").update(key).digest("base64url")}`;
  const held = local.get(id);
  if (held && held.until > Date.now()) {
    count("cache.guides.hit");
    return held.value;
  }
  const stored = await shared((client) => client.get(id));
  let value;
  try {
    value = stored ? JSON.parse(stored) : null;
  } catch {
    value = null;
  }
  count(value ? "cache.guides.hit" : "cache.guides.miss");
  if (!value) {
    value = await find();
    if (!value?.length) return value;
    await shared((client) => client.set(id, JSON.stringify(value), { EX: WEEK_S }));
  }
  if (local.size >= MAX_LOCAL) local.delete(local.keys().next().value);
  local.set(id, { value, until: Date.now() + WEEK_S * 1000 });
  return value;
}
