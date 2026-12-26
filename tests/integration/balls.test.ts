import type { BallMessage, MatchSnapshot } from "@krikbuzz/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

// Every test here only reads, so the balls are bowled once for the file.
let db: TestDb;
let api: TestApp;
let bowled: BallMessage[];

beforeAll(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  // 300 balls is more than one match, so round 2 has started.
  bowled = await bowlBalls(db.pool, 300);
  api = await startTestApp(db.pool);
}, 60_000);
afterAll(async () => {
  await api.close();
  await db.close();
});

async function balls(query: string, matchId = "demo"): Promise<{ status: number; body: { balls?: BallMessage[]; error?: { code: string } } }> {
  const response = await fetch(`${api.url}/api/matches/${matchId}/balls${query}`);
  return { status: response.status, body: (await response.json()) as { balls?: BallMessage[]; error?: { code: string } } };
}

/** The seq of the first ball of round 2. */
function firstOfRound2(): number {
  const first = bowled.find((b) => b.round === 2);
  if (first === undefined) throw new Error("the test needs balls in round 2");
  return first.seq;
}

describe("GET /api/matches/:id/balls", () => {
  it("returns every ball after since=0, in seq order, exactly as it was when bowled", async () => {
    const { status, body } = await balls("?since=0");
    expect(status).toBe(200);
    expect(body.balls).toEqual(bowled);
  });

  it("treats a missing since as 0", async () => {
    expect((await balls("")).body.balls).toEqual(bowled);
  });

  it("returns only the balls after since", async () => {
    const { body } = await balls("?since=100");
    expect(body.balls).toEqual(bowled.filter((b) => b.seq > 100));
    expect(body.balls?.[0]?.seq).toBe(101);
  });

  it("scores balls in a later round from the start of that round", async () => {
    const start = firstOfRound2();
    expect((await balls(`?since=${String(start + 10)}`)).body.balls).toEqual(bowled.filter((b) => b.seq > start + 10));
    // Starting in round 1 and running into round 2: each round is scored on its own.
    expect((await balls(`?since=${String(start - 2)}`)).body.balls).toEqual(bowled.filter((b) => b.seq > start - 2));
  });

  it("shows the first innings total on its last ball, and the target from the next ball", async () => {
    const all = (await balls("?since=0")).body.balls ?? [];
    const i = all.findIndex((b, k) => b.innings === 1 && all[k + 1]?.innings === 2);
    const last = all[i];
    const next = all[i + 1];
    if (last === undefined || next === undefined) throw new Error("the test needs a completed first innings");

    expect(last.score.target).toBeNull();
    expect(last.score.wickets === 10 || last.score.overs === "20.0").toBe(true);
    expect(next.score.target).toBe(last.score.runs + 1);
    expect(next.score.runs).toBe(next.runs.total);
  });

  it("returns an empty list when no ball is newer than since", async () => {
    const latest = bowled.at(-1)?.seq ?? 0;
    expect(await balls(`?since=${String(latest)}`)).toEqual({ status: 200, body: { balls: [] } });
  });

  it.each(["-1", "abc", "1.5", "", "1e3", "99999999999999999999"])("refuses since=%s with 400", async (since) => {
    const { status, body } = await balls(`?since=${since}`);
    expect(status).toBe(400);
    expect(body.error?.code).toBe("invalid");
  });

  it("answers 404 for a match that does not exist", async () => {
    const { status, body } = await balls("?since=0", "no-such-match");
    expect(status).toBe(404);
    expect(body.error?.code).toBe("not_found");
  });
});

describe("GET /api/matches/:id", () => {
  async function snapshot(id = "demo"): Promise<{ status: number; body: MatchSnapshot }> {
    const response = await fetch(`${api.url}/api/matches/${id}`);
    return { status: response.status, body: (await response.json()) as MatchSnapshot };
  }

  it("gives the match, how the last round ended, and every ball of the round in play", async () => {
    const { status, body } = await snapshot();
    expect(status).toBe(200);
    expect(body.match).toEqual({ id: "demo", home: "Mariners", away: "Falcons", status: "live", round: 2, lastSeq: 300 });
    expect(body.lastResult).toMatch(/^((Mariners|Falcons) won by \d+ (run|wicket)s?|Match tied)$/);
    expect(body.balls).toEqual(bowled.filter((ball) => ball.round === 2));
  });

  it("gives no balls and no last result before the first ball", async () => {
    const empty = await createTestDb();
    await migrate(empty.pool, MIGRATIONS_DIR);
    const app = await startTestApp(empty.pool);
    try {
      const body = (await (await fetch(`${app.url}/api/matches/demo`)).json()) as MatchSnapshot;
      expect(body).toMatchObject({ match: { round: 1, lastSeq: 0 }, lastResult: null, balls: [] });
    } finally {
      await app.close();
      await empty.close();
    }
  });

  it("answers 404 for a match that does not exist", async () => {
    expect((await snapshot("no-such-match")).status).toBe(404);
  });
});
