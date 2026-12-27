import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { bucketOf, mulberry32, pointsFor, type BallMessage } from "@krikbuzz/shared";
import { storeBall } from "../../server/src/match/bowl.js";
import { rebuildMatch } from "../../server/src/match/rounds.js";
import { applyToMatch, nextDelivery, overEndOf } from "../../server/src/match/simulator.js";
import { startLive, type Live, type LiveOptions } from "../../server/src/match/live.js";
import { placePrediction } from "../../server/src/play/predictions.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { newFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

let db: TestDb;
const running: Live[] = [];

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
});
afterEach(async () => {
  await Promise.all(running.splice(0).map((live) => live.stop()));
  await db.close();
});

/** One app instance: its own pool and lock connection, like a second container. */
function instance(tickMs = 20, keptRounds = 6, onOverEnd?: LiveOptions["onOverEnd"]) {
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${db.schema}` });
  const published: BallMessage[] = [];
  const errors: unknown[] = [];
  let reachable = true;
  const live = startLive({
    pool,
    newClient: () => {
      if (!reachable) throw new Error("this instance has crashed");
      return new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    },
    matchId: "demo",
    // Advisory locks are per database, not per schema, so each test locks its own name.
    lockName: `simulator:${db.schema}`,
    tickMs,
    electionMs: 20,
    keptRounds,
    ...(onOverEnd && { onOverEnd }),
    publish: (ball) => {
      published.push(ball);
    },
    onError: (error) => errors.push(error),
  });
  // A test may stop an instance itself; the cleanup after it stops every instance again.
  let stopping: Promise<void> | null = null;
  const wrapped: Live = {
    ...live,
    stop() {
      stopping ??= live.stop().then(() => pool.end());
      return stopping;
    },
  };
  running.push(wrapped);
  /** A crashed instance cannot connect again, so it cannot win the lock back. */
  const crash = () => {
    reachable = false;
  };
  return { live: wrapped, published, errors, crash };
}

async function storedSeqs(): Promise<number[]> {
  const result = await db.pool.query<{ seq: string }>("SELECT seq FROM balls ORDER BY seq");
  return result.rows.map((row) => Number(row.seq));
}

function consecutive(seqs: number[]): boolean {
  return seqs.every((seq, i) => seq === i + 1);
}

describe("the live match", { timeout: 40_000 }, () => {
  it("bowls a ball every tick, stored then published, seq rising by exactly 1", async () => {
    const a = instance();
    await waitFor("10 balls", () => a.published.length >= 10);
    await a.live.stop();

    const seqs = await storedSeqs();
    expect(consecutive(seqs)).toBe(true);
    expect(a.published.map((b) => b.seq)).toEqual(seqs);
    expect(a.errors).toEqual([]);
  });

  it("scores the predictions for an over as it ends (M4.4)", async () => {
    const { id } = await newFan(db.pool, "asha");
    await placePrediction(db.pool, id, "demo", { innings: 1, over: 0, bucket: "6-10" });
    const a = instance(5);
    await waitFor("over 1 to start", () => a.published.some((b) => b.over === 1));
    const runs = a.published.filter((b) => b.over === 0).reduce((sum, b) => sum + b.runs.total, 0);
    const row = await db.pool.query("SELECT status, points FROM predictions");
    expect(row.rows).toEqual([{ status: "scored", points: pointsFor("6-10", bucketOf(runs)) }]);
  });

  it("bowls on while an over is being announced, even if that is slow and then fails", async () => {
    const ended: number[] = [];
    const a = instance(5, 6, async (ball) => {
      ended.push(ball.seq);
      await new Promise((resolve) => setTimeout(resolve, 600));
      throw new Error("nobody is listening");
    });
    await waitFor("the failure to be reported", () => a.errors.length > 0);
    // On a fast machine the second innings has begun by now, and it has an over 0 too.
    const first = a.published.filter((b) => b.round === 1 && b.innings === 1 && b.over === 0);
    expect(ended[0]).toBe(first.at(-1)?.seq);
    expect(a.published.length).toBeGreaterThan(first.length + 5);
    expect(a.errors.map(String)).toContain("Error: nobody is listening");
  });

  it("reloads from the database and carries on when another writer stores a ball in between", async () => {
    const a = instance();
    await waitFor("5 balls", () => a.published.length >= 5);

    // Another writer (the admin simulate endpoint will be one) stores a ball. Retry until it wins a gap.
    await waitFor("the other writer's ball", async () => {
      const current = await rebuildMatch(db.pool, "demo");
      const ball = nextDelivery(current.match, mulberry32(99));
      try {
        await storeBall(db.pool, current.lastSeq, {
          matchId: "demo",
          round: current.round,
          ...ball,
          overEnd: overEndOf(applyToMatch(current.match, ball), ball.innings),
        });
        return true;
      } catch {
        return false;
      }
    });

    const before = a.published.length;
    await waitFor("5 more balls from the leader", () => a.published.length >= before + 5);
    expect(consecutive(await storedSeqs())).toBe(true);
  });

  it("loses no tick when someone else bowls between two of them (M2.7)", async () => {
    const tickMs = 600;
    const a = instance(tickMs);
    await waitFor("3 balls", () => a.published.length >= 3);
    await new Promise((resolve) => setTimeout(resolve, tickMs / 2));
    const [other] = await bowlBalls(db.pool, 1);
    await waitFor("3 more balls", () => a.published.length >= 6);

    const rows = await db.pool.query<{ seq: string; created_at: Date }>("SELECT seq, created_at FROM balls ORDER BY seq");
    const times = rows.rows.map((row) => row.created_at.getTime());
    // Giving up the tick would leave a gap of one and a half: in the live match 3.75 s, over the limit of 3 s.
    expect(Math.max(...times.slice(1).map((time, i) => time - (times[i] ?? time)))).toBeLessThan(tickMs * 1.3);
    expect(a.published.map((b) => b.seq)).not.toContain(other?.seq);
    expect(consecutive(rows.rows.map((row) => Number(row.seq)))).toBe(true);
    expect(a.errors).toEqual([]);
  });

  it("rolls straight into the next round when a match ends, and drops the rounds it does not keep (M2.7)", async () => {
    const a = instance(1, 1);
    await waitFor("round 2 to start", () => a.published.some((b) => b.round === 2), 30_000);
    await a.live.stop();

    const done = await db.pool.query("SELECT result FROM rounds WHERE round = 1 AND ended_at IS NOT NULL");
    expect(done.rowCount).toBe(1);
    const lastOfRound1 = a.published.filter((b) => b.round === 1).at(-1);
    const firstOfRound2 = a.published.find((b) => b.round === 2);
    expect(firstOfRound2?.seq).toBe((lastOfRound1?.seq ?? 0) + 1);
    // No pause at the break: the gap is a tick plus database time, far below the 2.5 s of a live tick.
    const gap = Date.parse(firstOfRound2?.ts ?? "") - Date.parse(lastOfRound1?.ts ?? "");
    expect(gap).toBeLessThan(500);
    expect(await storedSeqs()).toEqual(a.published.filter((b) => b.round === 2).map((b) => b.seq));
    expect(a.errors).toEqual([]);
  });

  it("bowls on without a pause while old balls are removed, even if that is slow and then fails", async () => {
    await db.pool.query(`
      CREATE FUNCTION fail_slowly() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN PERFORM pg_sleep(1.5); RAISE EXCEPTION 'the disk is full'; END $$;
      CREATE TRIGGER fail_slowly BEFORE DELETE ON balls EXECUTE FUNCTION fail_slowly()`);
    const a = instance(1, 1);
    await waitFor("the failure to be reported", () => a.errors.length > 0, 30_000);
    const times = a.published.map((b) => Date.parse(b.ts));
    await a.live.stop();

    expect(a.published.filter((b) => b.round === 2).length).toBeGreaterThan(10);
    expect(Math.max(...times.slice(1).map((time, i) => time - (times[i] ?? time)))).toBeLessThan(500);
    // On a fast machine another match may have ended by now, and its removal fails too.
    expect(new Set(a.errors.map(String))).toEqual(new Set(["error: the disk is full"]));
    expect(consecutive(await storedSeqs())).toBe(true);
  });
});

describe("leader election", { timeout: 20_000 }, () => {
  it("lets only one of two instances bowl", async () => {
    const a = instance();
    const b = instance();
    // Sampled on every poll: the fenced write would hide a second leader in the stored balls.
    let mostLeaders = 0;
    await waitFor("15 balls", async () => {
      mostLeaders = Math.max(mostLeaders, [a, b].filter((x) => x.live.isLeader()).length);
      return (await storedSeqs()).length >= 15;
    });

    expect(mostLeaders).toBe(1);
    expect([a, b].filter((x) => x.published.length > 0)).toHaveLength(1);
    expect(consecutive(await storedSeqs())).toBe(true);
    expect([a.errors, b.errors]).toEqual([[], []]);
  });

  it("hands over on a graceful stop, and the new leader carries on from the stored seq", async () => {
    const a = instance();
    await waitFor("a to bowl 5 balls", () => a.published.length >= 5);
    const b = instance();
    await a.live.stop();
    const lastByA = a.published.at(-1)?.seq ?? 0;

    await waitFor("b to bowl 5 balls", () => b.published.length >= 5, undefined, () => ({ a: a.errors, b: b.errors }));
    expect(b.published[0]?.seq).toBe(lastByA + 1);
    expect(consecutive(await storedSeqs())).toBe(true);
  });

  it("takes over when the leader's database session dies, without a gap or a repeat", async () => {
    const a = instance();
    await waitFor("a to lead", () => a.live.isLeader() && a.published.length >= 5);
    const b = instance();

    // A crash: the instance cannot reconnect, and PostgreSQL ends the session holding the lock.
    a.crash();
    await db.pool.query("SELECT pg_terminate_backend($1)", [a.live.leaderPid()]);
    await waitFor("b to bowl 5 balls", () => b.published.length >= 5, undefined, () => ({ a: a.errors, b: b.errors }));
    expect(a.live.isLeader()).toBe(false);

    const aCount = a.published.length;
    await waitFor("b to bowl 5 more", () => b.published.length >= 10, undefined, () => ({ a: a.errors, b: b.errors }));
    expect(a.published.length).toBe(aCount);
    expect(consecutive(await storedSeqs())).toBe(true);
  });
});
