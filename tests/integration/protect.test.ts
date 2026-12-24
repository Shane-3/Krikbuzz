import type { BallMessage } from "@krikbuzz/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { MISSED_PONGS, PING_MS, type SocketLimits } from "../../server/src/live/sockets.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { connectFan } from "./helpers/fan.js";
import { connectRaw } from "./helpers/raw-fan.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

let db: TestDb;
let app: TestApp | undefined;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  await db.close();
});

async function start(sockets: SocketLimits = {}): Promise<TestApp> {
  app = await startTestApp(db.pool, { sockets });
  return app;
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("a fan who stops reading (M3.4)", () => {
  it("is dropped, and the others get every ball without delay", { timeout: 30_000 }, async () => {
    const { url, hub } = await start();
    const [ball] = await bowlBalls(db.pool, 1);
    if (ball === undefined) throw new Error("the test needs a ball");
    const good = connectFan(url, "?matchId=demo&since=0");
    const slow = await connectRaw(url);
    await waitFor("the good fan", () => good.balls().length === 1);
    await waitFor("the slow fan", () => slow.received() > 0);
    slow.pause();

    // Far more than the 1 MB limit and the buffers of the operating system together.
    const total = 24_000;
    let bytes = 0;
    for (let seq = 2; seq <= total; seq++) {
      const next: BallMessage = { ...ball, seq, ts: new Date().toISOString() };
      bytes += JSON.stringify(next).length;
      hub.publish(next);
      // A pause every so often, or nothing could leave for anyone.
      if (seq % 200 === 0) await sleep(2);
    }
    await waitFor("the good fan to have all", () => good.balls().length === total);
    expect(good.balls().every((b, i) => b.seq === i + 1)).toBe(true);
    expect(Math.max(...good.arrivals().slice(1).map((a) => a.delayMs))).toBeLessThan(1_000);

    slow.resume();
    await waitFor("the slow fan to be cut off", () => slow.closed());
    expect(slow.received()).toBeLessThan(bytes);
  });

  it("is kept if it is only a little behind", async () => {
    const { url, hub } = await start();
    const [ball] = await bowlBalls(db.pool, 1);
    if (ball === undefined) throw new Error("the test needs a ball");
    const fan = await connectRaw(url);
    await waitFor("the fan to be live", () => fan.received() > 0);
    fan.pause();
    // Together under 1 MB, and sent at once, so much of it has to wait.
    const total = 1_500;
    let bytes = 0;
    for (let seq = 2; seq <= total; seq++) {
      const next: BallMessage = { ...ball, seq };
      bytes += JSON.stringify(next).length;
      hub.publish(next);
    }
    expect(bytes).toBeLessThan(1024 * 1024);
    fan.resume();
    await waitFor("every ball", () => fan.received() > bytes);
    expect(fan.closed()).toBe(false);
  });
});

describe("a connection that has died (M3.5)", () => {
  it("is closed after missed pongs, while a fan who answers stays", async () => {
    const { url } = await start({ pingMs: 60 });
    const dead = await connectRaw(url);
    const alive = connectFan(url, "?matchId=demo&since=0");
    const started = performance.now();
    await waitFor("the dead one to be closed", () => dead.closed());
    expect(performance.now() - started).toBeGreaterThan(60);
    await sleep(400);
    expect(alive.closeCode()).toBeNull();
    expect(alive.messages).toHaveLength(1);
  });

  it("is found within 60 seconds with the live setting", () => {
    // At worst it dies just after answering: one ping to notice each miss, and one more to act.
    expect(PING_MS * (MISSED_PONGS + 1)).toBeLessThanOrEqual(60_000);
  });
});

describe("connections from one address", () => {
  it("are limited, with room again after one leaves, and other addresses are not affected", async () => {
    const { url } = await start({ maxPerAddress: 3 });
    // Caddy adds the real address last. What a client puts before it must not count.
    const from = (address: string, i = 0) => connectRaw(url, { "X-Forwarded-For": `198.51.100.${String(i)}, ${address}` });
    const three = [await from("203.0.113.5", 1), await from("203.0.113.5", 2), await from("203.0.113.5", 3)];
    expect(three.map((fan) => fan.status)).toEqual([101, 101, 101]);
    expect((await from("203.0.113.5", 4)).status).toBe(429);
    expect((await from("203.0.113.6")).status).toBe(101);

    three[0]?.close();
    let status = 429;
    await waitFor("room for one more", async () => {
      status = (await from("203.0.113.5")).status;
      return status === 101;
    });
    expect((await from("203.0.113.5")).status).toBe(429);
  });
});
