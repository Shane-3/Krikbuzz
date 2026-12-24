import { BUCKETS, bucketOf, pointsFor, type BallMessage } from "@krikbuzz/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { delivery } from "../../shared/src/engine/test-fixtures.js";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { lastSeq, storeBall, type OverEnd } from "../../server/src/match/bowl.js";
import { placePrediction, type Pick } from "../../server/src/play/predictions.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { newFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

let db: TestDb;
let asha: string;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  asha = (await newFan(db.pool, "asha")).id;
});
afterEach(async () => {
  await db.close();
});

/** Stores one ball in the real ball transaction, as the given delivery of its over. */
async function ball(innings: 1 | 2, over: number, n: number, overEnd: OverEnd | null): Promise<void> {
  const seq = await lastSeq(db.pool, "demo");
  await storeBall(db.pool, seq, { matchId: "demo", round: 1, innings, over, delivery: n, d: delivery({}), shot: null, zone: null, overEnd });
}

const pick = (userId: string, innings: 1 | 2, over: number, bucket: Pick["bucket"]) =>
  placePrediction(db.pool, userId, "demo", { innings, over, bucket });

async function picks(): Promise<string[]> {
  const rows = await db.pool.query<{ line: string }>(
    `SELECT p.innings || '.' || p.over_no || ' ' || u.name || ' ' || p.status || ' ' || p.points AS line
     FROM predictions p JOIN users u ON u.id = p.user_id ORDER BY p.innings, p.over_no, u.name`,
  );
  return rows.rows.map((row) => row.line);
}

describe("scoring an over (M4.4)", () => {
  it("writes the points when the over ends, and not before", async () => {
    const ravi = (await newFan(db.pool, "ravi")).id;
    const zoya = (await newFan(db.pool, "zoya")).id;
    await pick(asha, 1, 3, "6-10");
    await pick(ravi, 1, 3, "11+");
    await pick(zoya, 1, 3, "0-5");
    await pick(asha, 1, 4, "6-10");
    await ball(1, 3, 1, null);
    expect(await picks()).toEqual(["1.3 asha open 0", "1.3 ravi open 0", "1.3 zoya open 0", "1.4 asha open 0"]);

    await ball(1, 3, 2, { runs: 12, inningsEnded: false });
    expect(await picks()).toEqual(["1.3 asha scored 3", "1.3 ravi scored 10", "1.3 zoya scored 0", "1.4 asha open 0"]);
  });

  it("stores neither the ball nor any points if scoring fails", async () => {
    await pick(asha, 1, 3, "6-10");
    await db.pool.query(`
      CREATE FUNCTION fail() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'no scoring today'; END $$;
      CREATE TRIGGER fail BEFORE UPDATE ON predictions FOR EACH ROW EXECUTE FUNCTION fail()`);
    await expect(ball(1, 3, 1, { runs: 8, inningsEnded: false })).rejects.toThrow("no scoring today");
    expect(await lastSeq(db.pool, "demo")).toBe(0);
    expect(await picks()).toEqual(["1.3 asha open 0"]);
  });
});

describe("an innings that ends early", () => {
  it("scores the over it ends in, voids the overs never bowled, and leaves the chase open", async () => {
    await pick(asha, 1, 15, "0-5");
    await pick(asha, 1, 16, "0-5");
    await pick(asha, 1, 19, "0-5");
    await pick(asha, 2, 0, "0-5");
    await ball(1, 15, 1, { runs: 4, inningsEnded: true });
    expect(await picks()).toEqual(["1.15 asha scored 10", "1.16 asha void 0", "1.19 asha void 0", "2.0 asha open 0"]);
  });

  it("takes no more picks for that innings, even before the next one starts", async () => {
    await ball(1, 15, 1, { runs: 4, inningsEnded: true });
    expect(await pick(asha, 1, 16, "0-5")).toEqual({ kind: "locked", position: { innings: 2, over: -1 } });
    expect((await pick(asha, 2, 0, "0-5")).kind).toBe("stored");
  });

  it("takes no more picks at all once the match has ended", async () => {
    await ball(2, 12, 1, { runs: 4, inningsEnded: true });
    expect((await pick(asha, 2, 13, "0-5")).kind).toBe("locked");
    expect((await pick(asha, 2, 19, "0-5")).kind).toBe("locked");
  });
});

it("scores every over of a whole match, and voids the rest", { timeout: 30_000 }, async () => {
  for (const [i, innings] of ([1, 2] as const).entries()) {
    for (let over = 0; over < 20; over++) await pick(asha, innings, over, BUCKETS[(over + i) % 3] ?? "0-5");
  }
  // With this seed the first innings ends in its 17th over and the chase in its 15th.
  const balls = await bowlBalls(db.pool, 215, 55);
  expect(balls.at(-1)?.round).toBe(2);

  // Worked out here from the published balls alone, so a wrong over total in the server cannot agree with itself.
  const inOver = (innings: number, over: number) => balls.filter((b: BallMessage) => b.round === 1 && b.innings === innings && b.over === over);
  const rows = await db.pool.query<{ innings: 1 | 2; over_no: number; bucket: Pick["bucket"]; status: string; points: number }>(
    "SELECT innings, over_no, bucket, status, points FROM predictions ORDER BY innings, over_no",
  );
  expect(rows.rows).toHaveLength(40);
  for (const row of rows.rows) {
    const bowled = inOver(row.innings, row.over_no);
    const runs = bowled.reduce((sum, b) => sum + b.runs.total, 0);
    const expected = bowled.length === 0 ? { status: "void", points: 0 } : { status: "scored", points: pointsFor(row.bucket, bucketOf(runs)) };
    expect({ status: row.status, points: row.points }, `innings ${String(row.innings)} over ${String(row.over_no)}`).toEqual(expected);
  }
  expect(new Set(rows.rows.map((row) => row.points))).toEqual(new Set([0, 3, 10]));
  expect(rows.rows.some((row) => row.status === "void")).toBe(true);
});
