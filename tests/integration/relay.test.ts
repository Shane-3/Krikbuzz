import { bucketOf, pointsFor, type BallMessage } from "@krikbuzz/shared";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createSender } from "../../server/src/live/bus.js";
import { startRealtime } from "../../server/src/live/realtime.js";
import { startRelay, type Relay } from "../../server/src/live/relay.js";
import { lastSeq } from "../../server/src/match/bowl.js";
import { ballsSince } from "../../server/src/match/feed.js";
import { startLive } from "../../server/src/match/live.js";
import { createRedis } from "../../server/src/redis/client.js";
import { REDIS_DOWN, startTestApp, testRedisUrl } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { connectFan, type Fan } from "./helpers/fan.js";
import { announceOver } from "../../server/src/play/announce.js";
import { placePrediction } from "../../server/src/play/predictions.js";
import { newFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

let db: TestDb;
const cleanups: (() => Promise<void> | void)[] = [];

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  await db.close();
});

const NEVER_MS = 3_600_000;

describe("the relay", () => {
  type Read = (since: number) => Promise<BallMessage[]>;
  const fromDatabase: Read = async (since) => (await ballsSince(db.pool, "demo", since))?.balls ?? [];

  async function start(pollMs: number, read: Read = fromDatabase) {
    const delivered: BallMessage[] = [];
    const errors: unknown[] = [];
    const relay: Relay = await startRelay({
      latest: () => lastSeq(db.pool, "demo"),
      read,
      deliver: (ball) => delivered.push(ball),
      pollMs,
      onError: (error) => errors.push(error),
    });
    cleanups.push(() => {
      relay.stop();
    });
    return { relay, delivered, errors };
  }
  function at(balls: BallMessage[], i: number): BallMessage {
    const ball = balls[i];
    if (ball === undefined) throw new Error(`no ball ${String(i)}`);
    return ball;
  }

  it("passes balls on in order, without reading the database", async () => {
    const { relay, delivered } = await start(NEVER_MS, () => Promise.reject(new Error("must not read")));
    const balls = await bowlBalls(db.pool, 5);
    for (const ball of balls) relay.receive(ball);
    expect(delivered).toEqual(balls);
  });

  it("reads a lost ball from the database before passing on anything newer (M3.6)", async () => {
    const { relay, delivered, errors } = await start(NEVER_MS);
    const balls = await bowlBalls(db.pool, 5);
    relay.receive(at(balls, 0));
    relay.receive(at(balls, 1));
    // Ball 3 never arrives, 4 shows the gap, and 5 arrives while the gap is being read.
    relay.receive(at(balls, 3));
    relay.receive(at(balls, 4));
    await waitFor("all five", () => delivered.length >= 5);
    expect(delivered).toEqual(balls);
    expect(errors).toEqual([]);
  });

  it("does not lose a ball that arrives after the gap was read and before it was passed on", async () => {
    let afterRead: () => Promise<void> = () => Promise.resolve();
    const { relay, delivered } = await start(NEVER_MS, async (since) => {
      const found = await fromDatabase(since);
      await afterRead();
      return found;
    });
    const early = await bowlBalls(db.pool, 2);
    let late: BallMessage[] = [];
    afterRead = async () => {
      afterRead = () => Promise.resolve();
      late = await bowlBalls(db.pool, 1);
      relay.receive(at(late, 0));
    };
    relay.receive(at(early, 1));
    await waitFor("three balls", () => delivered.length >= 3);
    expect(delivered).toEqual([...early, ...late]);
  });

  it("finds a lost latest ball by itself, and ignores one that arrives twice", async () => {
    const { relay, delivered } = await start(30);
    const balls = await bowlBalls(db.pool, 3);
    await waitFor("three balls", () => delivered.length >= 3);
    relay.receive(at(balls, 2));
    expect(delivered).toEqual(balls);
  });

  it("starts from the latest ball, because each fan's replay covers the ones before", async () => {
    await bowlBalls(db.pool, 4);
    const { relay, delivered } = await start(NEVER_MS);
    const [next] = await bowlBalls(db.pool, 1);
    if (next !== undefined) relay.receive(next);
    expect(delivered.map((b) => b.seq)).toEqual([5]);
  });

  it("reports a failed read and repairs the gap on the next check", async () => {
    let failures = 2;
    const { relay, delivered, errors } = await start(30, (since) => {
      if (failures > 0) {
        failures -= 1;
        return Promise.reject(new Error("the database is away"));
      }
      return fromDatabase(since);
    });
    const balls = await bowlBalls(db.pool, 2);
    relay.receive(at(balls, 1));
    await waitFor("both balls", () => delivered.length >= 2);
    expect(delivered).toEqual(balls);
    expect(errors).toHaveLength(2);
  });
});

describe("two instances", { timeout: 30_000 }, () => {
  /** One container: its own pool, Redis connections, hub and bowler, wired by the code main.ts uses. */
  async function instance(redisUrl = testRedisUrl(), drop: (ball: BallMessage) => boolean = () => false) {
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${db.schema}` });
    const errors: unknown[] = [];
    const onError = (error: unknown) => errors.push(error);
    const publisher = createRedis(redisUrl, onError);
    // Channels are shared by all of Redis, so each test uses its own.
    const sender = createSender(publisher, db.schema);
    const app = await startTestApp(pool, { redisUrl, sockets: false, tell: sender.tell });
    const realtime = await startRealtime({ server: app.server, pool, redisUrl, matchId: "demo", name: db.schema, onError });
    if (redisUrl !== REDIS_DOWN) await waitFor("redis", () => publisher.status === "ready");
    const live = startLive({
      pool,
      newClient: () => new pg.Client({ connectionString: process.env.TEST_DATABASE_URL }),
      matchId: "demo",
      lockName: `simulator:${db.schema}`,
      tickMs: 60,
      electionMs: 20,
      publish: async (ball) => {
        if (!drop(ball)) await sender.publish(ball);
      },
      onOverEnd: (ball) => announceOver(pool, ball, sender.tell),
      onError,
    });
    let stopping: Promise<void> | null = null;
    const stop = () =>
      (stopping ??= (async () => {
        await live.stop();
        realtime.close();
        publisher.disconnect();
        await app.close();
        await pool.end();
      })());
    cleanups.push(stop);
    return { url: app.url, live, errors, stop };
  }

  const watch = (url: string) => connectFan(url, "?matchId=demo&since=0");

  /** The fan has every ball from 1, once each, just as the database would replay them. */
  async function expectComplete(fan: Fan): Promise<void> {
    const balls = fan.balls();
    expect(balls).toEqual(((await ballsSince(db.pool, "demo", 0))?.balls ?? []).slice(0, balls.length));
  }
  function slowestMs(fan: Fan, after: number): number {
    return Math.max(...fan.arrivals().filter((a) => a.seq > after).map((a) => a.delayMs));
  }

  it("shows the same balls to fans on both, whichever one is bowling (G1)", async () => {
    const a = await instance();
    const b = await instance();
    const fans = [watch(a.url), watch(b.url)];
    await waitFor("20 balls each", () => fans.every((fan) => fan.balls().length >= 20));
    for (const fan of fans) await expectComplete(fan);
    expect([a.live, b.live].filter((live) => live.isLeader())).toHaveLength(1);
    expect([a.errors, b.errors]).toEqual([[], []]);
  });

  it("tells fans on both what each over gave, and then the leaderboard (M4.5)", async () => {
    const { id } = await newFan(db.pool, "Asha");
    await placePrediction(db.pool, id, "demo", { innings: 1, over: 0, bucket: "6-10" });
    const a = await instance();
    const b = await instance();
    const fans = [watch(a.url), watch(b.url)];
    await waitFor("two leaderboards each", () => fans.every((fan) => fan.messages.filter((m) => m.type === "leaderboard").length >= 2));

    for (const fan of fans) {
      const over = fan.balls().filter((ball) => ball.round === 1 && ball.innings === 1 && ball.over === 0);
      const runs = over.reduce((sum, ball) => sum + ball.runs.total, 0);
      const about = { matchId: "demo", ballSeq: over.at(-1)?.seq };
      const result = { type: "prediction_result", ...about, round: 1, innings: 1, over: 0, runs, bucket: bucketOf(runs) };
      const asha = { rank: 1, userId: id, name: "Asha", points: pointsFor("6-10", bucketOf(runs)), predictions: 1 };
      const at = fan.messages.findIndex((m) => m.type === "prediction_result");
      expect(fan.messages[at]).toEqual(result);
      const boardAt = fan.messages.findIndex((m) => m.type === "leaderboard");
      expect(boardAt).toBeGreaterThan(at);
      expect(fan.messages[boardAt]).toEqual({ type: "leaderboard", ...about, leaderboard: [asha] });
      // The ball that ended the over comes first, so no result is a surprise.
      expect(fan.messages.slice(0, at)).toContainEqual(over.at(-1));
    }
    expect([a.errors, b.errors]).toEqual([[], []]);
  });

  it("shows a chat message sent on either to fans on both, once (M5.1)", async () => {
    const asha = await newFan(db.pool, "Asha");
    const a = await instance();
    const b = await instance();
    const fans = [watch(a.url), watch(b.url)];
    await waitFor("both to be live", () => fans.every((fan) => fan.balls().length >= 1));
    const chat = (fan: Fan) => fan.messages.filter((m) => m.type === "chat").map((m) => m.text);
    for (const [i, { url }] of [a, b].entries()) {
      const response = await fetch(`${url}/api/matches/demo/chat`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${asha.token}` },
        body: JSON.stringify({ text: `from ${String(i)}` }),
      });
      expect(response.status).toBe(201);
      await waitFor("both fans to have it", () => fans.every((fan) => chat(fan).length > i));
    }
    const balls = fans.map((fan) => fan.balls().length);
    await waitFor("a few more balls", () => fans.every((fan, i) => fan.balls().length > (balls[i] ?? 0) + 3));
    for (const fan of fans) expect(chat(fan)).toEqual(["from 0", "from 1"]);
  });

  it("repairs a dropped message on both without the fans noticing (M3.6)", async () => {
    const drop = (ball: BallMessage) => ball.seq % 5 === 0;
    const a = await instance(testRedisUrl(), drop);
    const b = await instance(testRedisUrl(), drop);
    const fans = [watch(a.url), watch(b.url)];
    await waitFor("20 balls each", () => fans.every((fan) => fan.balls().length >= 20));
    for (const fan of fans) {
      await expectComplete(fan);
      expect(slowestMs(fan, 2)).toBeLessThan(1_000);
    }
  });

  it("carries on for a fan on the other instance when the leader stops (G1)", async () => {
    const a = await instance();
    await waitFor("a to lead", () => a.live.isLeader());
    const b = await instance();
    const fan = watch(b.url);
    await waitFor("5 balls", () => fan.balls().length >= 5);
    await a.stop();
    const before = fan.balls().length;
    await waitFor("10 more balls", () => fan.balls().length >= before + 10);
    await expectComplete(fan);
  });

  it("keeps both live within a second when Redis is down", async () => {
    const a = await instance(REDIS_DOWN);
    const b = await instance(REDIS_DOWN);
    const fans = [watch(a.url), watch(b.url)];
    await waitFor("30 balls each", () => fans.every((fan) => fan.balls().length >= 30));
    for (const fan of fans) {
      await expectComplete(fan);
      expect(slowestMs(fan, 2)).toBeLessThan(1_000);
    }
    expect(a.errors.length + b.errors.length).toBeGreaterThan(0);
  });
});
