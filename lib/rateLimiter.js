// Fixed-window counters, kept in Redis (REDIS_URL) so every server process
// shares them. Without Redis, or while it can't be reached, each process counts
// in its own memory instead: weaker, but requests are never let through uncounted
// and an outage never takes trip planning down.
import { isIP } from "node:net";
import { createClient } from "redis";

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;

// Each limit is a list of [requests, seconds]: a short window for bursts and a
// daily one for slow, steady abuse. Counted per `id`: an account or an address.
export const LIMITS = {
  // Everyone behind one address, so extra accounts don't add up to extra trips.
  generate_address: [[40, 10 * MINUTE], [200, DAY]],
  generate_guest: [[6, 10 * MINUTE], [20, DAY]],
  generate_user: [[20, 10 * MINUTE], [80, DAY]],
  // Chat messages: some only need an answer, others look places up like a new trip does.
  chat_address: [[80, 10 * MINUTE], [400, DAY]],
  chat_guest: [[15, 10 * MINUTE], [40, DAY]],
  chat_user: [[40, 10 * MINUTE], [160, DAY]],
  // Counted in Google calls. A month of one address at its daily limit stays
  // inside the free allowance everyone shares (lib/googleQuota.js).
  directions: [[120, 10 * MINUTE], [250, DAY]],
  nearby: [[20, 10 * MINUTE], [40, DAY]], // two Google calls each, three for a hotel
  maps_load: [[40, 10 * MINUTE], [120, DAY]],
  voice_token: [[10, 10 * MINUTE], [40, DAY]],
};

const CONNECT_MS = 2000;
const COMMAND_MS = 1000;
const RETRY_AFTER_FAILURE_MS = 10_000;
const MAX_MEMORY_KEYS = 10_000;

function within(promise, ms, what) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${what} timed out`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Counts in Redis: `bump([{ key, n, ttl }])` resolves to the new totals; `bump.close()` hangs up. */
export function redisStore(url) {
  let client = null;
  let connecting = null;
  let skipUntil = 0;

  async function bump(entries) {
    if (!client?.isReady && Date.now() < skipUntil) throw new Error("Redis is unavailable");
    if (!client) {
      // Commands fail at once while disconnected rather than queueing up behind a request.
      client = createClient({ url, disableOfflineQueue: true, socket: { connectTimeout: CONNECT_MS } });
      client.on("error", () => {}); // reported by the limiter; the client reconnects by itself
      connecting = client.connect();
      // Socket errors are retried by the client; anything else (a wrong password) closes it, so start over.
      const current = client;
      connecting.catch(() => { if (!current.isOpen && client === current) client = null; });
    }
    try {
      if (!client.isReady) await within(connecting, CONNECT_MS, "Connecting to Redis");
      const batch = client.multi();
      for (const { key, n, ttl } of entries) batch.incrBy(key, n).expire(key, ttl);
      const replies = await within(batch.exec(), COMMAND_MS, "Redis");
      return entries.map((_, i) => Number(replies[i * 2]));
    } catch (err) {
      skipUntil = Date.now() + RETRY_AFTER_FAILURE_MS;
      throw err;
    }
  }
  bump.close = () => {
    if (client?.isOpen) client.destroy();
    client = null;
  };
  return bump;
}

/** The same, in this process's memory. */
export function memoryStore({ now = Date.now, maxKeys = MAX_MEMORY_KEYS } = {}) {
  const counts = new Map();
  return async function bump(entries) {
    return entries.map(({ key, n, ttl }) => {
      const entry = counts.get(key) || { total: 0 };
      entry.total += n;
      entry.expires = now() + ttl * 1000;
      if (!counts.has(key) && counts.size >= maxKeys) {
        for (const [old, { expires }] of counts) if (expires <= now()) counts.delete(old);
        if (counts.size >= maxKeys) counts.delete(counts.keys().next().value);
      }
      counts.set(key, entry);
      return entry.total;
    });
  };
}

export function createRateLimiter({ shared = null, local = memoryStore(), now = Date.now, limits = LIMITS } = {}) {
  let lastWarning = -Infinity;

  /**
   * Counts `cost` against a limit. Resolves to { allowed, retryAfter }, with
   * `retryAfter` in seconds (0 when allowed).
   */
  return async function rateLimit(name, id, cost = 1) {
    const time = now() / 1000;
    const windows = limits[name].map(([max, seconds]) => {
      const index = Math.floor(time / seconds);
      return { max, seconds, resetsIn: Math.max(1, Math.ceil((index + 1) * seconds - time)), key: `roam:rl:${name}:${id}:${seconds}:${index}` };
    });
    const entries = windows.map(({ key, seconds }) => ({ key, n: cost, ttl: seconds }));

    let totals;
    try {
      totals = await (shared || local)(entries);
    } catch (err) {
      if (now() - lastWarning > 60_000) {
        lastWarning = now();
        console.warn("Rate limits: Redis failed, counting in memory —", String(err?.message ?? err).slice(0, 200));
      }
      totals = await local(entries);
    }
    const over = windows.filter(({ max }, i) => totals[i] > max);
    return { allowed: !over.length, retryAfter: Math.max(0, ...over.map(({ resetsIn }) => resetsIn)) };
  };
}

/** An IPv6 visitor usually holds a whole /64, so its addresses count as one. */
function addressKey(ip) {
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1];
  if (isIP(ip) !== 6) return ip;
  const [head, tail] = ip.toLowerCase().split("%")[0].split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":")}::/64`;
}

/**
 * The address a request came from. Each proxy appends the address it saw to
 * X-Forwarded-For, so only the entries our own proxies added, on the right, can be
 * trusted: anything before them is whatever the visitor typed.
 */
export function clientAddress(headers, proxies = Number(process.env.TRUSTED_PROXIES) || 1) {
  const hops = (headers.get("x-forwarded-for") || "").split(",").map((hop) => hop.trim()).filter(Boolean);
  const ip = hops[Math.max(0, hops.length - proxies)] || "";
  return isIP(ip) ? addressKey(ip) : "unknown";
}

export function waitText(seconds) {
  const minutes = Math.ceil(seconds / 60);
  if (minutes <= 1) return "in a minute";
  if (minutes < 60) return `in ${minutes} minutes`;
  const hours = Math.ceil(minutes / 60);
  return hours === 1 ? "in an hour" : `in ${hours} hours`;
}
