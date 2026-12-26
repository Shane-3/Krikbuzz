import type { Redis } from "ioredis";
import { once } from "node:events";
import net from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createLimiter, type Limit } from "../../server/src/redis/rateLimit.js";
import { REDIS_DOWN, startTestApp, testRedis, testRedisUrl, type TestApp } from "./helpers/app.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

async function redisFor(url?: string): Promise<Redis> {
  const redis = await testRedis(url);
  cleanups.push(() => {
    redis.disconnect();
  });
  return redis;
}

const THREE_A_MINUTE: Limit = { name: "test", max: 3, windowMs: 60_000 };

describe("the limiter", () => {
  it("allows the limit, then refuses and says how long to wait", async () => {
    const limiter = createLimiter(await redisFor(), () => undefined);
    for (let i = 0; i < 3; i++) expect((await limiter.take(THREE_A_MINUTE, "a")).allowed).toBe(true);
    const refused = await limiter.take(THREE_A_MINUTE, "a");
    expect(refused).toEqual({ allowed: false, retryAfterS: expect.any(Number) as number });
    expect(refused.allowed ? 0 : refused.retryAfterS).toBeGreaterThan(55);
    expect(refused.allowed ? 0 : refused.retryAfterS).toBeLessThanOrEqual(60);
    // Another person, and another limit for the same person, are counted apart.
    expect((await limiter.take(THREE_A_MINUTE, "b")).allowed).toBe(true);
    expect((await limiter.take({ ...THREE_A_MINUTE, name: "other" }, "a")).allowed).toBe(true);
  });

  it("allows exactly the limit when many arrive at once on two instances", async () => {
    const redis = await redisFor();
    const second = redis.duplicate();
    cleanups.push(() => {
      second.disconnect();
    });
    await once(second, "ready");
    const instances = [redis, second].map((connection) => createLimiter(connection, () => undefined));
    const answers = await Promise.all(instances.flatMap((limiter) => Array.from({ length: 20 }, () => limiter.take(THREE_A_MINUTE, "a"))));
    expect(answers.filter((a) => a.allowed)).toHaveLength(3);
  });

  it("counts several at once, all or none, and says when there is room for that many", async () => {
    const limiter = createLimiter(await redisFor(), () => undefined);
    const short: Limit = { name: "several", max: 3, windowMs: 2_000 };
    expect((await limiter.take(short, "a", 1)).allowed).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 1_100));
    expect((await limiter.take(short, "a", 2)).allowed).toBe(true);
    // Room for one comes when the first is old, in 1 s. Room for two needs the second as well, in 2 s.
    expect(await limiter.take(short, "a", 1)).toEqual({ allowed: false, retryAfterS: 1 });
    expect(await limiter.take(short, "a", 2)).toEqual({ allowed: false, retryAfterS: 2 });
    const all = await limiter.take(short, "b", 3);
    expect(all.allowed).toBe(true);
    if (all.allowed) await all.giveBack();
    expect((await limiter.take(short, "b", 3)).allowed).toBe(true);
  });

  it("forgets each try when it is a window old, and refused tries do not extend the wait", async () => {
    const limiter = createLimiter(await redisFor(), () => undefined);
    const short: Limit = { name: "short", max: 1, windowMs: 400 };
    expect((await limiter.take(short, "a")).allowed).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect((await limiter.take(short, "a")).allowed).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect((await limiter.take(short, "a")).allowed).toBe(true);
  });

  it("does not count a try that is given back", async () => {
    const limiter = createLimiter(await redisFor(), () => undefined);
    for (let i = 0; i < 5; i++) {
      const taken = await limiter.take(THREE_A_MINUTE, "a");
      expect(taken.allowed).toBe(true);
      if (taken.allowed) await taken.giveBack();
    }
  });

  it("allows and reports an error when Redis stops answering, without a long wait", async () => {
    // A proxy in front of Redis that goes silent: the connection stays open and nothing comes back.
    const target = new URL(testRedisUrl());
    let silent = false;
    const sockets: net.Socket[] = [];
    const proxy = net.createServer((client) => {
      const upstream = net.connect(Number(target.port), target.hostname);
      sockets.push(client, upstream);
      for (const socket of [client, upstream]) socket.on("error", () => undefined);
      client.on("data", (data) => !silent && upstream.write(data));
      upstream.on("data", (data) => !silent && client.write(data));
    });
    await new Promise<void>((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    cleanups.push(() => {
      for (const socket of sockets) socket.destroy();
      proxy.close();
    });

    const errors: unknown[] = [];
    const redis = await redisFor(`redis://127.0.0.1:${String((proxy.address() as net.AddressInfo).port)}/1`);
    const limiter = createLimiter(redis, (error) => errors.push(error));
    expect((await limiter.take(THREE_A_MINUTE, "a")).allowed).toBe(true);
    expect(errors).toEqual([]);

    silent = true;
    const started = performance.now();
    expect((await limiter.take(THREE_A_MINUTE, "a")).allowed).toBe(true);
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(errors).toHaveLength(1);
  });
});

describe("login and signup limits (M1.6)", () => {
  const ASHA = { email: "asha@example.com", password: "correct horse", name: "Asha" };
  const WRONG = { email: ASHA.email, password: "not the password" };

  async function start(redisUrl?: string): Promise<TestApp> {
    const db: TestDb = await createTestDb();
    cleanups.push(() => db.close());
    await migrate(db.pool, MIGRATIONS_DIR);
    const app = await startTestApp(db.pool, redisUrl === undefined ? {} : { redisUrl });
    cleanups.push(() => app.close());
    return app;
  }

  /** Posts as Caddy would pass it on, with the address of the fan in X-Forwarded-For. */
  async function post(app: TestApp, path: string, body: unknown, forwardedFor = "203.0.113.5") {
    const response = await fetch(`${app.url}/api/auth/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": forwardedFor },
      body: JSON.stringify(body),
    });
    const { error } = (await response.json()) as { error?: { code: string; message: string } };
    return { status: response.status, code: error?.code, message: error?.message, retryAfter: Number(response.headers.get("retry-after")) };
  }

  it("refuses an email and address for 15 minutes after 10 failed logins, right password or not", async () => {
    const app = await start();
    await post(app, "signup", ASHA);
    for (let i = 0; i < 10; i++) expect((await post(app, "login", WRONG)).status).toBe(401);

    const refused = await post(app, "login", ASHA);
    expect(refused).toMatchObject({ status: 429, code: "rate_limited", message: "Too many failed logins. Try again in 15 minutes." });
    expect(refused.retryAfter).toBeGreaterThan(14 * 60);
    expect(refused.retryAfter).toBeLessThanOrEqual(15 * 60);

    // Another case of the same email is the same account.
    expect((await post(app, "login", { ...WRONG, email: "ASHA@example.com" })).status).toBe(429);
    // The same person elsewhere, and another person here, are not affected.
    expect((await post(app, "login", ASHA, "203.0.113.6")).status).toBe(200);
    expect((await post(app, "login", { ...WRONG, email: "ravi@example.com" })).status).toBe(401);
  });

  it("cannot be avoided by guessing in parallel or by adding a false address", async () => {
    const app = await start();
    await post(app, "signup", ASHA);
    // Caddy adds the real address last. Whatever a client puts before it must be ignored.
    const guesses = Array.from({ length: 30 }, (_, i) => post(app, "login", WRONG, `198.51.100.${String(i)}, 203.0.113.5`));
    const statuses = (await Promise.all(guesses)).map((g) => g.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(10);
    expect(statuses.filter((s) => s === 429)).toHaveLength(20);
  });

  it("limits an unknown email in the same way, so the limit does not reveal who has an account (M1.5)", async () => {
    const app = await start();
    for (let i = 0; i < 10; i++) expect((await post(app, "login", WRONG)).status).toBe(401);
    expect((await post(app, "login", WRONG)).status).toBe(429);
  });

  it("does not count successful logins", async () => {
    const app = await start();
    await post(app, "signup", ASHA);
    for (let i = 0; i < 12; i++) expect((await post(app, "login", ASHA)).status).toBe(200);
  });

  it("allows 200 signups an hour from one address", async () => {
    const app = await start();
    const answers = await Promise.all(Array.from({ length: 201 }, (_, i) => post(app, "signup", { ...ASHA, email: `fan${String(i)}@example.com` })));
    expect(answers.filter((a) => a.status === 201)).toHaveLength(200);
    const refused = answers.find((a) => a.status !== 201);
    expect(refused).toMatchObject({ status: 429, code: "rate_limited" });
    expect(refused?.retryAfter).toBeGreaterThan(59 * 60);
    expect((await post(app, "signup", ASHA, "203.0.113.6")).status).toBe(201);
  }, 30_000);

  it("still lets fans in when Redis is down, and logs it without the email", async () => {
    const app = await start(REDIS_DOWN);
    expect((await post(app, "signup", ASHA)).status).toBe(201);
    expect((await post(app, "login", ASHA)).status).toBe(200);
    const errors = app.lines.filter((line) => line.includes('"level":50'));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.join("\n")).not.toContain(ASHA.email);
  });
});
