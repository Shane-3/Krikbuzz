import { mulberry32, randomInt, type BallMessage, type LeaderboardMessage } from "@krikbuzz/shared";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { readReplay, type ReadReplay } from "../../server/src/live/replay.js";
import { ballsSince } from "../../server/src/match/feed.js";
import { startLive } from "../../server/src/match/live.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { connectFan, type Fan } from "./helpers/fan.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

let db: TestDb;
const apps: TestApp[] = [];

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
});
afterEach(async () => {
  for (const app of apps.splice(0)) await app.close();
  await db.close();
});

async function start(read?: ReadReplay): Promise<TestApp> {
  const app = await startTestApp(db.pool, read === undefined ? {} : { read });
  apps.push(app);
  return app;
}

/** Stores the balls and then publishes them, as the live loop does. */
async function bowlLive(app: TestApp, count: number): Promise<BallMessage[]> {
  const balls = await bowlBalls(db.pool, count);
  for (const ball of balls) app.hub.publish(ball);
  return balls;
}

async function received(fan: Fan, count: number): Promise<BallMessage[]> {
  await waitFor(`${String(count)} balls`, () => fan.balls().length >= count);
  return fan.balls();
}

describe("joining the live match", () => {
  it("sends hello, every missed ball in order, then live balls", async () => {
    const app = await start();
    const missed = await bowlBalls(db.pool, 20);
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    expect(await received(fan, 20)).toEqual(missed);
    // `ballSeq`, because only ball messages may carry `seq`.
    expect(fan.messages[0]).toEqual({ type: "hello", matchId: "demo", ballSeq: 20 });

    const live = await bowlLive(app, 3);
    expect(await received(fan, 23)).toEqual([...missed, ...live]);
    expect(fan.messages).toHaveLength(24);
  });

  it("sends only the balls after since (M3.2)", async () => {
    const app = await start();
    const bowled = await bowlBalls(db.pool, 20);
    const fan = connectFan(app.url, "?matchId=demo&since=15");
    const live = await bowlLive(app, 2);
    expect(await received(fan, 7)).toEqual([...bowled.slice(15), ...live]);
  });

  it("loses and repeats nothing when balls are bowled before, during and after the replay is read (M3.2)", async () => {
    let bowlNow: () => Promise<unknown> = () => Promise.resolve();
    const app = await start(async (matchId, since) => {
      // Published before the read, so these are both in the queue and in the replay.
      await bowlNow();
      const replay = await readReplay(db.pool, matchId, since);
      // Published after the read, so these are only in the queue.
      await bowlNow();
      return replay;
    });
    await bowlBalls(db.pool, 5);
    bowlNow = () => bowlLive(app, 3);
    const fan = connectFan(app.url, "?matchId=demo&since=2");
    await received(fan, 9);
    await bowlLive(app, 2);
    await received(fan, 11);
    expect(fan.balls().map((b) => b.seq)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
  });

  it("starts a client again when its since is ahead of the match", async () => {
    const app = await start();
    const bowled = await bowlBalls(db.pool, 4);
    const fan = connectFan(app.url, "?matchId=demo&since=9000");
    await received(fan, 4);
    const live = await bowlLive(app, 1);
    expect(await received(fan, 5)).toEqual([...bowled, ...live]);
    expect(fan.messages.slice(0, 2)).toEqual([
      { type: "hello", matchId: "demo", ballSeq: 4 },
      { type: "reset", matchId: "demo" },
    ]);
  });
});

describe("messages that are not balls", () => {
  const board = (ballSeq: number, matchId = "demo"): LeaderboardMessage => ({ type: "leaderboard", matchId, ballSeq, leaderboard: [] });

  it("reach every fan of that match, and no one else", async () => {
    const app = await start();
    await bowlBalls(db.pool, 3);
    const fans = [connectFan(app.url, "?matchId=demo&since=3"), connectFan(app.url, "?matchId=demo&since=3")];
    await waitFor("both hellos", () => fans.every((fan) => fan.messages.length === 1));
    app.hub.tell(board(3, "another"));
    app.hub.tell(board(3));
    const live = await bowlLive(app, 1);
    for (const fan of fans) {
      await received(fan, 1);
      expect(fan.messages.slice(1)).toEqual([board(3), ...live]);
    }
  });

  it("wait their turn for a fan who is still joining, after hello and the missed balls", async () => {
    let tellNow: () => void = () => undefined;
    const app = await start((matchId, since) => {
      tellNow();
      return readReplay(db.pool, matchId, since);
    });
    const missed = await bowlBalls(db.pool, 3);
    tellNow = () => {
      app.hub.tell(board(3));
    };
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("all of it", () => fan.messages.length === 5);
    expect(fan.messages).toEqual([{ type: "hello", matchId: "demo", ballSeq: 3 }, ...missed, board(3)]);
  });
});

describe("200 random reconnects during a live match (M3.3)", { timeout: 40_000 }, () => {
  it("gives every client every ball once, in order", async () => {
    const app = await start();
    const errors: unknown[] = [];
    const live = startLive({
      pool: db.pool,
      newClient: () => new pg.Client({ connectionString: process.env.TEST_DATABASE_URL }),
      matchId: "demo",
      lockName: `simulator:${db.schema}`,
      tickMs: 5,
      electionMs: 20,
      publish: (ball) => {
        app.hub.publish(ball);
      },
      onError: (error) => errors.push(error),
    });

    const rand = mulberry32(2026);
    async function reconnectingFan(): Promise<BallMessage[]> {
      const seen: BallMessage[] = [];
      for (let i = 0; i < 10; i++) {
        const fan = connectFan(app.url, `?matchId=demo&since=${String(seen.at(-1)?.seq ?? 0)}`);
        await received(fan, randomInt(rand, 1, 12));
        await fan.close();
        seen.push(...fan.balls());
        await new Promise((resolve) => setTimeout(resolve, randomInt(rand, 0, 40)));
      }
      return seen;
    }
    const fans = await Promise.all(Array.from({ length: 20 }, reconnectingFan));
    await live.stop();

    const stored = (await ballsSince(db.pool, "demo", 0))?.balls ?? [];
    for (const seen of fans) expect(seen).toEqual(stored.slice(0, seen.length));
    expect(errors).toEqual([]);
  });
});

describe("connections that cannot be served", () => {
  it.each([
    ["an unknown match", "?matchId=nope&since=0", 4404],
    ["no match", "", 4404],
    ["a since that is not a number", "?matchId=demo&since=abc", 4400],
  ])("closes %s", async (_what, query, code) => {
    const fan = connectFan((await start()).url, query);
    await waitFor("the close", () => fan.closeCode() !== null);
    expect(fan.closeCode()).toBe(code);
    expect(fan.messages).toEqual([]);
  });

  it("closes with 1011 and logs when the replay cannot be read, so the client tries again", async () => {
    const app = await start(() => Promise.reject(new Error("the database is away")));
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("the close", () => fan.closeCode() !== null);
    expect(fan.closeCode()).toBe(1011);
    expect(app.lines.some((line) => line.includes("the database is away"))).toBe(true);
  });

  it("drops a client that sends a large message, and carries on for the others", async () => {
    const app = await start();
    const bad = connectFan(app.url, "?matchId=demo&since=0");
    const good = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("both hellos", () => bad.messages.length === 1 && good.messages.length === 1);
    bad.send("x".repeat(5_000));
    await waitFor("the close", () => bad.closeCode() !== null);
    expect(bad.closeCode()).toBe(1009);
    await bowlLive(app, 1);
    await received(good, 1);
  });

  it("tells clients it is going away on a graceful stop", async () => {
    const app = await start();
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("hello", () => fan.messages.length === 1);
    await app.close();
    apps.length = 0;
    await waitFor("the close", () => fan.closeCode() !== null);
    expect(fan.closeCode()).toBe(1001);
  });
});
