import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { delivery } from "../../shared/src/engine/test-fixtures.js";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { bowl, lastSeq, StaleLeaderError, storeBall, type BallToStore } from "../../server/src/match/bowl.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

let db: TestDb;
beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  await db.pool.query("INSERT INTO matches (id, home, away, status) VALUES ('demo', 'Mariners', 'Falcons', 'live')");
});
afterEach(async () => {
  await db.close();
});

/** The n-th delivery of the first over, round 1, unless told otherwise. */
function ballAt(n: number, overrides: Partial<BallToStore> = {}): BallToStore {
  return { matchId: "demo", round: 1, innings: 1, over: 0, delivery: n, d: delivery({}), shot: null, zone: null, ...overrides };
}

async function storedSeqs(): Promise<number[]> {
  const result = await db.pool.query<{ seq: string }>("SELECT seq FROM balls ORDER BY seq");
  return result.rows.map((row) => Number(row.seq));
}

describe("storing a ball", () => {
  it("writes the ball with the next seq and moves the match on", async () => {
    const wide = delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" });
    const stored = await storeBall(db.pool, 0, ballAt(1, { over: 3, d: wide, shot: "leave", zone: "off" }));

    expect(stored.seq).toBe(1);
    expect(typeof stored.ts).toBe("string");
    const ball = await db.pool.query("SELECT legal, runs_extra, extra_type, shot, over_no FROM balls WHERE seq = 1");
    expect(ball.rows[0]).toEqual({ legal: false, runs_extra: 1, extra_type: "wide", shot: "leave", over_no: 3 });
    const match = await db.pool.query("SELECT last_seq, round, innings, over_no FROM matches WHERE id = 'demo'");
    expect(match.rows[0]).toEqual({ last_seq: "1", round: 1, innings: 1, over_no: 3 });
  });

  it("seq rises by exactly 1, and does not reset in a new round (M2.2)", async () => {
    await storeBall(db.pool, 0, ballAt(1));
    await storeBall(db.pool, 1, ballAt(2));
    await storeBall(db.pool, 2, ballAt(3));
    await storeBall(db.pool, 3, ballAt(1, { round: 2 }));
    expect(await storedSeqs()).toEqual([1, 2, 3, 4]);
  });

  it("carries on from the stored seq after a restart (M2.2)", async () => {
    await storeBall(db.pool, 0, ballAt(1));
    await storeBall(db.pool, 1, ballAt(2));

    // A restarted process has nothing in memory: it reads last_seq from the database.
    const restarted = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${db.schema}` });
    try {
      const seq = await lastSeq(restarted, "demo");
      expect(seq).toBe(2);
      await storeBall(restarted, seq, ballAt(3));
    } finally {
      await restarted.end();
    }
    expect(await storedSeqs()).toEqual([1, 2, 3]);
  });
});

describe("only the current leader can write", () => {
  it("a stale leader, with an old seq, writes nothing", async () => {
    await storeBall(db.pool, 0, ballAt(1));
    await expect(storeBall(db.pool, 0, ballAt(2))).rejects.toBeInstanceOf(StaleLeaderError);
    expect(await storedSeqs()).toEqual([1]);
  });

  it("two leaders racing for the same seq: exactly one wins", async () => {
    const results = await Promise.allSettled([storeBall(db.pool, 0, ballAt(1)), storeBall(db.pool, 0, ballAt(2))]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected");
    expect(rejected?.reason).toBeInstanceOf(StaleLeaderError);
    expect(await storedSeqs()).toEqual([1]);
  });
});

describe("a ball that fails to store", () => {
  it("leaves the match exactly as it was", async () => {
    // over_no 25 breaks a CHECK on balls, after the match row was already updated in the transaction.
    await expect(storeBall(db.pool, 0, ballAt(1, { over: 25 }))).rejects.toThrow();
    expect(await lastSeq(db.pool, "demo")).toBe(0);
    expect(await storedSeqs()).toEqual([]);
  });
});

describe("bowl: commit first, publish second (M2.1)", () => {
  it("publishes once, and only when the ball can be read from another connection", async () => {
    // For each publish call: how many rows another connection could see for that ball.
    const visibleAtPublish: number[] = [];
    const stored = await bowl(db.pool, 0, ballAt(1), async (ball) => {
      // A separate connection sees only committed data, so this proves the commit came first.
      const other = await db.pool.query("SELECT 1 FROM balls WHERE seq = $1", [ball.seq]);
      visibleAtPublish.push(other.rowCount ?? 0);
    });
    expect(stored.seq).toBe(1);
    expect(visibleAtPublish).toEqual([1]);
  });

  it("does not publish a ball that was not stored", async () => {
    const published: number[] = [];
    await expect(
      bowl(db.pool, 5, ballAt(1), (ball) => {
        published.push(ball.seq);
      }),
    ).rejects.toBeInstanceOf(StaleLeaderError);
    expect(published).toEqual([]);
  });
});
