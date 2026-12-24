import type { BallMessage } from "@krikbuzz/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { MAX_WAITING_BYTES } from "../../server/src/live/hub.js";
import { lastSeq } from "../../server/src/match/bowl.js";
import { dropOldRounds, KEPT_ROUNDS } from "../../server/src/match/retention.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { connectFan } from "./helpers/fan.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

// The balls are bowled once: three whole rounds and the start of a fourth. Then only rounds 3 and 4 are kept.
let db: TestDb;
let app: TestApp;
let bowled: BallMessage[];
let kept: BallMessage[];
/** The oldest ball still stored. */
let oldest: number;

beforeAll(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  bowled = await bowlBalls(db.pool, 800);
  expect(bowled.at(-1)?.round).toBe(4);
  kept = bowled.filter((ball) => ball.round >= 3);
  oldest = kept[0]?.seq ?? 0;
  await dropOldRounds(db.pool, "demo", 4, 2);
  app = await startTestApp(db.pool);
}, 60_000);
afterAll(async () => {
  await app.close();
  await db.close();
});

async function storedSeqs(): Promise<number[]> {
  const result = await db.pool.query<{ seq: string }>("SELECT seq FROM balls ORDER BY seq");
  return result.rows.map((row) => Number(row.seq));
}

describe("dropping old rounds", () => {
  it("removes whole rounds and leaves seq where it was", async () => {
    expect(await storedSeqs()).toEqual(kept.map((ball) => ball.seq));
    expect(await lastSeq(db.pool, "demo")).toBe(800);
  });

  it("keeps the result and scorecard of every round", async () => {
    const rounds = await db.pool.query<{ round: number; complete: boolean }>(
      "SELECT round, result IS NOT NULL AND scorecard IS NOT NULL AS complete FROM rounds ORDER BY round",
    );
    expect(rounds.rows).toEqual([1, 2, 3, 4].map((round) => ({ round, complete: round < 4 })));
  });

  it("removes nothing more if asked again, or by an old leader that is a round behind", async () => {
    await dropOldRounds(db.pool, "demo", 4, 2);
    await dropOldRounds(db.pool, "demo", 3, 2);
    await dropOldRounds(db.pool, "demo", 4, KEPT_ROUNDS);
    expect(await storedSeqs()).toEqual(kept.map((ball) => ball.seq));
  });
});

describe("a fan who was away for longer than the balls are kept", () => {
  const balls = async (since: number): Promise<unknown> =>
    (await fetch(`${app.url}/api/matches/demo/balls?since=${String(since)}`)).json();

  it.each([
    ["a new fan", () => 0],
    ["a fan missing only one deleted ball", () => oldest - 2],
  ])("gets every kept ball and truncated from REST: %s", async (_who, since) => {
    expect(await balls(since())).toEqual({ balls: kept, truncated: true });
  });

  it("is not told truncated if nothing they missed is gone", async () => {
    expect(await balls(oldest - 1)).toEqual({ balls: kept });
    expect(await balls(799)).toEqual({ balls: kept.slice(-1) });
    expect(await balls(800)).toEqual({ balls: [] });
  });

  it("gets reset and then every kept ball on the WebSocket", async () => {
    const fan = connectFan(app.url, `?matchId=demo&since=${String(oldest - 2)}`);
    await waitFor("every kept ball", () => fan.balls().length === kept.length);
    expect(fan.messages).toEqual([{ type: "hello", matchId: "demo", ballSeq: 800 }, { type: "reset", matchId: "demo" }, ...kept]);
    await fan.close();
  });

  it("gets no reset if nothing they missed is gone", async () => {
    const fan = connectFan(app.url, `?matchId=demo&since=${String(oldest - 1)}`);
    await waitFor("every kept ball", () => fan.balls().length === kept.length);
    expect(fan.messages).toEqual([{ type: "hello", matchId: "demo", ballSeq: 800 }, ...kept]);
    await fan.close();
  });
});

it("a full replay stays under the size at which a fan is cut off (M3.4)", () => {
  const perBall = bowled.reduce((sum, ball) => sum + JSON.stringify(ball).length, 0) / bowled.length;
  // 240 legal balls and 30 wides and no-balls is a long match.
  expect(perBall * 270 * KEPT_ROUNDS).toBeLessThan(MAX_WAITING_BYTES);
});
