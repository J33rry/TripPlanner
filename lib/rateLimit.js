import "server-only";
import { createHash } from "node:crypto";
import { Account, Client } from "node-appwrite";
import { APPWRITE } from "./appwrite";
import { clientAddress, createRateLimiter, memoryStore, redisStore, waitText } from "./rateLimiter";

// The counts (and Redis connection) are kept once per process, through dev hot
// reloads. The limits aren't: a limit added while the dev server runs has to work.
function stores() {
  if (!globalThis.__roamRateStores) {
    const url = process.env.REDIS_URL;
    if (!url && process.env.NODE_ENV === "production") {
      console.warn("Rate limits: REDIS_URL isn’t set, so each server process counts on its own.");
    }
    globalThis.__roamRateStores = { shared: url ? redisStore(url) : null, local: memoryStore() };
  }
  return globalThis.__roamRateStores;
}

let current = null;
const limiter = () => (current ??= createRateLimiter(stores()));

const tooMany = (message, retryAfter, extra) =>
  Response.json(
    { error: message, code: "rate_limit", retryable: false, ...extra },
    { status: 429, headers: { "Retry-After": String(retryAfter) } }
  );

/** Limits a route by address. Resolves to a 429 response, or null to carry on. */
export async function limitByAddress(request, name, { cost = 1, message = "That’s a lot of requests.", extra } = {}) {
  const { allowed, retryAfter } = await limiter()(name, `ip:${clientAddress(request.headers)}`, cost);
  return allowed ? null : tooMany(`${message} Please try again ${waitText(retryAfter)}.`, retryAfter, extra);
}

// Accounts already checked, by hash of their token, so Appwrite isn't asked on every request.
const VERIFIED_MS = 5 * 60 * 1000;
const MAX_VERIFIED = 1000;
const verified = new Map();

/** The signed-in account's ID, or null for a guest (or a token that doesn't check out). */
async function accountId(request) {
  const jwt = request.headers.get("authorization")?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1];
  if (!jwt || !APPWRITE.projectId) return null;
  const key = createHash("sha256").update(jwt).digest("base64url");
  const known = verified.get(key);
  if (known && known.until > Date.now()) return known.id;
  verified.delete(key);
  try {
    const account = await new Account(new Client().setEndpoint(APPWRITE.endpoint).setProject(APPWRITE.projectId).setJWT(jwt)).get();
    if (!account.emailVerification) return null;
    if (verified.size >= MAX_VERIFIED) verified.delete(verified.keys().next().value);
    verified.set(key, { id: account.$id, until: Date.now() + VERIFIED_MS });
    return account.$id;
  } catch {
    return null;
  }
}

const PLANNING = {
  generate: { network: "A lot of trips are being planned from your network.", user: "You’ve planned a lot of trips just now.", guest: "You’ve reached the limit for planning without an account." },
  chat: { network: "A lot of messages are being sent from your network.", user: "You’ve sent a lot of messages just now.", guest: "You’ve reached the limit for chatting without an account." },
};

/**
 * Limits what uses AI: `kind` is "generate" (a new trip) or "chat" (a message).
 * No account is needed: guests are counted by address, signed-in people by
 * account, with more room. Resolves to a 429 response or null.
 */
export async function limitPlanning(request, kind) {
  const say = PLANNING[kind];
  // First, so made-up tokens can't be used to flood Appwrite either.
  const blocked = await limitByAddress(request, `${kind}_address`, { message: say.network });
  if (blocked) return blocked;
  const id = await accountId(request);
  if (id) {
    const { allowed, retryAfter } = await limiter()(`${kind}_user`, `user:${id}`);
    return allowed ? null : tooMany(`${say.user} Please try again ${waitText(retryAfter)}.`, retryAfter);
  }
  const { allowed, retryAfter } = await limiter()(`${kind}_guest`, `ip:${clientAddress(request.headers)}`);
  return allowed ? null : tooMany(`${say.guest} Log in for more, or try again ${waitText(retryAfter)}.`, retryAfter);
}
