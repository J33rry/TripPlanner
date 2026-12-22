import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:net";
import { clientAddress, createRateLimiter, LIMITS, memoryStore, redisStore, waitText } from "./rateLimiter.js";

const limits = { trips: [[2, 600], [3, 86400]] };

test("requests are refused past the limit, and allowed again in the next window", async () => {
  let time = 0;
  const now = () => time;
  const limit = createRateLimiter({ local: memoryStore({ now }), now, limits });
  assert.deepEqual(await limit("trips", "a"), { allowed: true, retryAfter: 0 });
  assert.equal((await limit("trips", "a")).allowed, true);
  assert.deepEqual(await limit("trips", "a"), { allowed: false, retryAfter: 600 });
  assert.equal((await limit("trips", "b")).allowed, true, "others aren't affected");
  time = 600_000;
  assert.deepEqual(await limit("trips", "a"), { allowed: false, retryAfter: 85800 }, "the daily limit still holds");
  time = 86_400_000;
  assert.equal((await limit("trips", "a")).allowed, true);
});

test("a request can cost more than one", async () => {
  const limit = createRateLimiter({ limits });
  assert.equal((await limit("trips", "a", 3)).allowed, false);
});

test("memory stays bounded", async () => {
  const bump = memoryStore({ maxKeys: 2 });
  for (const key of ["a", "b", "c"]) await bump([{ key, n: 1, ttl: 60 }]);
  assert.deepEqual(await bump([{ key: "c", n: 1, ttl: 60 }]), [2]);
  assert.deepEqual(await bump([{ key: "a", n: 1, ttl: 60 }]), [1]);
});

test("signed-in people get more room than guests, within the address limit", () => {
  LIMITS.generate_user.forEach(([max], i) => {
    assert.ok(max > LIMITS.generate_guest[i][0]);
    assert.ok(max <= LIMITS.generate_address[i][0]);
  });
});

const from = (value) => new Headers(value ? { "x-forwarded-for": value } : {});

test("a made-up X-Forwarded-For doesn't change the address", () => {
  assert.equal(clientAddress(from("203.0.113.7"), 1), "203.0.113.7");
  assert.equal(clientAddress(from("1.2.3.4, 203.0.113.7"), 1), "203.0.113.7");
  assert.equal(clientAddress(from("1.2.3.4, 203.0.113.7, 10.0.0.1"), 2), "203.0.113.7");
  assert.equal(clientAddress(from("not an address"), 1), "unknown");
  assert.equal(clientAddress(from(), 1), "unknown");
});

test("IPv6 addresses count per /64", () => {
  assert.equal(clientAddress(from("2001:db8:1:2:aaaa::1"), 1), "2001:db8:1:2::/64");
  assert.equal(clientAddress(from("2001:0db8:1:2:bbbb:1:2:3"), 1), "2001:db8:1:2::/64");
  assert.equal(clientAddress(from("::1"), 1), "0:0:0:0::/64");
  assert.equal(clientAddress(from("::ffff:203.0.113.7"), 1), "203.0.113.7");
});

test("waits read naturally", () => {
  assert.equal(waitText(20), "in a minute");
  assert.equal(waitText(540), "in 9 minutes");
  assert.equal(waitText(3600), "in an hour");
  assert.equal(waitText(80_000), "in 23 hours");
});

/** Just enough of the Redis protocol for the limiter's transaction. */
async function fakeRedis() {
  const counts = new Map();
  const ttls = new Map();
  const sockets = new Set();
  const run = ([name, key, value]) => {
    if (name === "INCRBY") return counts.set(key, (counts.get(key) || 0) + Number(value)).get(key);
    if (name === "EXPIRE") return ttls.set(key, Number(value)) && 1;
    throw new Error(name);
  };
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let queue = null;
    socket.on("data", (data) => {
      // Commands are arrays of length-prefixed strings; none here contain newlines.
      const parts = data.toString().split("\r\n");
      for (let i = 0; i < parts.length - 1; ) {
        const size = Number(parts[i].slice(1));
        const command = Array.from({ length: size }, (_, n) => parts[i + 2 + n * 2]);
        i += 1 + size * 2;
        const name = command[0].toUpperCase();
        if (name === "MULTI") { queue = []; socket.write("+OK\r\n"); }
        else if (name === "EXEC") {
          socket.write(`*${queue.length}\r\n${queue.map((item) => `:${run(item)}\r\n`).join("")}`);
          queue = null;
        } else if (queue) { queue.push([name, ...command.slice(1)]); socket.write("+QUEUED\r\n"); }
        else if (name === "HELLO") socket.write("%1\r\n$5\r\nproto\r\n:3\r\n");
        else socket.write("+OK\r\n");
      }
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  server.unref();
  return {
    url: `redis://127.0.0.1:${server.address().port}`,
    ttls,
    stop() {
      server.close();
      sockets.forEach((socket) => socket.destroy());
    },
  };
}

test("processes share their counts through Redis, and keep counting when it goes away", async (t) => {
  t.mock.method(console, "warn", () => {});
  const redis = await fakeRedis();
  const process = () => {
    const shared = redisStore(redis.url);
    t.after(() => shared.close());
    return createRateLimiter({ shared, limits, now: () => 0 });
  };
  const [one, two] = [process(), process()];
  assert.equal((await one("trips", "a")).allowed, true);
  assert.equal((await two("trips", "a")).allowed, true);
  assert.equal((await one("trips", "a")).allowed, false, "the third request overall");
  assert.deepEqual([...redis.ttls.values()], [600, 86400], "every counter expires");

  redis.stop();
  const answers = [];
  for (let i = 0; i < 3; i++) answers.push((await two("trips", "b")).allowed);
  assert.deepEqual(answers, [true, true, false]);
  assert.equal(console.warn.mock.callCount(), 1);
});
