import { mulberry32 } from "@krikbuzz/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { lastSeq, storeBall } from "../../server/src/match/bowl.js";
import { finishRound, rebuildMatch, teamsForRound } from "../../server/src/match/rounds.js";
import { applyToMatch, newMatch, nextDelivery, overEndOf, type MatchState } from "../../server/src/match/simulator.js";
import { FALCONS, MARINERS } from "../../server/src/match/teams.js";
import { newFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

let db: TestDb;
beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
});
afterEach(async () => {
  await db.close();
});

/** Bowls and stores balls of round 1 until `stop` says so, as the live loop will. Returns the in-memory match. */
async function playAndStore(stop: (m: MatchState) => boolean, seed = 11): Promise<MatchState> {
  const rand = mulberry32(seed);
  const [first, second] = teamsForRound(1);
  let match = newMatch(first, second);
  let seq = await lastSeq(db.pool, "demo");
  while (!stop(match)) {
    const ball = nextDelivery(match, rand);
    match = applyToMatch(match, ball);
    await storeBall(db.pool, seq, { matchId: "demo", round: 1, ...ball, overEnd: overEndOf(match, ball.innings) });
    seq++;
  }
  return match;
}

describe("the demo match", () => {
  it("exists once the database is migrated, at round 1 with nothing bowled", async () => {
    const match = await db.pool.query("SELECT id, status, round, innings, over_no, last_seq FROM matches");
    expect(match.rows).toEqual([{ id: "demo", status: "live", round: 1, innings: 1, over_no: -1, last_seq: "0" }]);
    const rounds = await db.pool.query("SELECT round, ended_at FROM rounds WHERE match_id = 'demo'");
    expect(rounds.rows).toEqual([{ round: 1, ended_at: null }]);
  });

  it("alternates which side bats first", () => {
    expect(teamsForRound(1)).toEqual([MARINERS, FALCONS]);
    expect(teamsForRound(2)).toEqual([FALCONS, MARINERS]);
  });
});

describe("rebuilding after a restart", () => {
  it("gives back exactly the match in memory, part way through the first innings", async () => {
    const played = await playAndStore((m) => m.current.legalBalls >= 40);
    const rebuilt = await rebuildMatch(db.pool, "demo");
    expect(rebuilt.round).toBe(1);
    expect(rebuilt.match).toEqual(played);
    expect(rebuilt.lastSeq).toBe(await lastSeq(db.pool, "demo"));
  });

  it("gives back exactly the match in memory, part way through the chase", async () => {
    const played = await playAndStore((m) => m.innings === 2 && m.current.legalBalls >= 10);
    expect((await rebuildMatch(db.pool, "demo")).match).toEqual(played);
  });

  it("starts with a fresh match when nothing has been bowled", async () => {
    const rebuilt = await rebuildMatch(db.pool, "demo");
    expect(rebuilt.match).toEqual(newMatch(MARINERS, FALCONS));
    expect(rebuilt.lastSeq).toBe(0);
  });
});

describe("finishing a round", () => {
  it("records the result and scorecard, opens the next round and resets the position", async () => {
    const played = await playAndStore((m) => m.ended);
    await finishRound(db.pool, "demo", 1, played);

    const done = await db.pool.query<{ result: string; scorecard: unknown; ended: boolean }>(
      "SELECT result, scorecard, ended_at IS NOT NULL AS ended FROM rounds WHERE match_id = 'demo' AND round = 1",
    );
    expect(done.rows[0]?.ended).toBe(true);
    expect(done.rows[0]?.result).toMatch(/^(Mariners|Falcons) won by \d+ (run|wicket)s?$|^Match tied$/);
    expect(done.rows[0]?.scorecard).toMatchObject({ first: { runs: played.first?.runs }, second: { runs: played.current.runs } });

    const next = await db.pool.query("SELECT round, ended_at FROM rounds WHERE match_id = 'demo' AND round = 2");
    expect(next.rows).toEqual([{ round: 2, ended_at: null }]);
    const position = await db.pool.query("SELECT round, innings, over_no FROM matches WHERE id = 'demo'");
    expect(position.rows[0]).toEqual({ round: 2, innings: 1, over_no: -1 });

    const rebuilt = await rebuildMatch(db.pool, "demo");
    expect(rebuilt.round).toBe(2);
    expect(rebuilt.match).toEqual(newMatch(FALCONS, MARINERS));
  });

  it("voids a prediction of that round that was left open, and no other", async () => {
    const played = await playAndStore((m) => m.ended);
    const { id } = await newFan(db.pool, "asha");
    await db.pool.query(
      "INSERT INTO predictions (user_id, match_id, round, innings, over_no, bucket) VALUES ($1, 'demo', 1, 1, 0, '0-5'), ($1, 'demo', 2, 1, 0, '0-5')",
      [id],
    );
    await finishRound(db.pool, "demo", 1, played);
    const left = await db.pool.query("SELECT round, status FROM predictions ORDER BY round");
    expect(left.rows).toEqual([{ round: 1, status: "void" }, { round: 2, status: "open" }]);
  });

  it("is repaired on rebuild if the process stopped between the last ball and finishing the round", async () => {
    const played = await playAndStore((m) => m.ended);
    const rebuilt = await rebuildMatch(db.pool, "demo");
    expect(rebuilt.round).toBe(2);
    const done = await db.pool.query<{ result: string | null }>("SELECT result FROM rounds WHERE round = 1");
    expect(done.rows[0]?.result).not.toBeNull();
    expect(played.ended).toBe(true);
  });

  it("does nothing the second time, even once the next round is under way", async () => {
    const played = await playAndStore((m) => m.ended);
    await finishRound(db.pool, "demo", 1, played);

    // Round 2 starts: its first ball moves the match to over 0.
    const next = await rebuildMatch(db.pool, "demo");
    const ball = nextDelivery(next.match, mulberry32(1));
    await storeBall(db.pool, next.lastSeq, { matchId: "demo", round: 2, ...ball, overEnd: null });

    // A late repeat must not put the match back before over 0, which would reopen predictions.
    await finishRound(db.pool, "demo", 1, played);
    const position = await db.pool.query("SELECT round, innings, over_no FROM matches WHERE id = 'demo'");
    expect(position.rows[0]).toEqual({ round: 2, innings: 1, over_no: 0 });
    const rounds = await db.pool.query("SELECT round FROM rounds ORDER BY round");
    expect(rounds.rows).toEqual([{ round: 1 }, { round: 2 }]);
  });
});
