import { type BallMessage, type RoundEndMessage, type Scorecard } from "@krikbuzz/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { bowlNext } from "../../server/src/match/next-ball.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

let db: TestDb;
let app: TestApp;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  app = await startTestApp(db.pool);
});
afterEach(async () => {
  await app.close();
  await db.close();
});

interface Cards {
  scorecard: Scorecard;
  last: Scorecard | null;
}

async function cards(): Promise<Cards> {
  const response = await fetch(`${app.url}/api/matches/demo/scorecard`);
  expect(response.status).toBe(200);
  return (await response.json()) as Cards;
}

/** Adds up a round from its published balls with nothing from the engine, as a scorer with a pencil would. */
function recount(balls: readonly BallMessage[], round: number) {
  return ([1, 2] as const)
    .map((innings) => balls.filter((ball) => ball.round === round && ball.innings === innings))
    .filter((played) => played.length > 0)
    .map((played) => {
      const names = [...new Set(played.flatMap(({ batter, nonStriker }) => [batter, nonStriker]))];
      const sum = (some: readonly BallMessage[], value: (ball: BallMessage) => number) => some.reduce((total, ball) => total + value(ball), 0);
      return {
        runs: sum(played, ({ runs }) => runs.total),
        wickets: played.filter(({ wicket }) => wicket !== null).length,
        overs: played.at(-1)?.score.overs,
        extras: sum(played, ({ runs }) => runs.extras),
        batters: names.map((name) => {
          const faced = played.filter(({ batter }) => batter === name);
          return [name, sum(faced, ({ runs }) => runs.bat), faced.filter(({ extraType }) => extraType !== "wide").length, played.find(({ wicket }) => wicket?.playerOut === name)?.wicket?.kind ?? null];
        }),
        bowlers: [...new Set(played.map(({ bowler }) => bowler))].map((name) => {
          const bowled = played.filter(({ bowler }) => bowler === name);
          const charged = sum(bowled, ({ runs, extraType }) => (extraType === "bye" || extraType === "leg_bye" ? 0 : extraType === "no_ball" ? runs.bat + 1 : runs.total));
          return [name, bowled.filter(({ legal }) => legal).length, charged, bowled.filter(({ wicket }) => wicket !== null && wicket.kind !== "run_out").length];
        }),
        falls: played.filter(({ wicket }) => wicket !== null).map(({ wicket, score }) => [wicket?.playerOut, score.runs, score.wickets, score.overs]),
      };
    });
}

const legalBalls = (overs: string) => Number(overs.split(".")[0]) * 6 + Number(overs.split(".")[1]);
const flat = ({ innings }: Scorecard) =>
  innings.map((card) => ({
    runs: card.runs,
    wickets: card.wickets,
    overs: card.overs,
    extras: card.extras.total,
    batters: card.batters.map(({ name, runs, balls, out }) => [name, runs, balls, out?.kind ?? null]),
    bowlers: card.bowlers.map(({ name, overs, runs, wickets }) => [name, legalBalls(overs), runs, wickets]),
    falls: card.fallOfWickets.map(({ batter, runs, wickets, overs }) => [batter, runs, wickets, overs]),
  }));

describe("GET /api/matches/:id/scorecard", () => {
  it("gives the match in play and the last one, the same as a count by hand of the balls", async () => {
    const balls = await bowlBalls(db.pool, 420);
    const round = balls.at(-1)?.round ?? 0;
    expect(round).toBe(2);
    const { scorecard, last } = await cards();
    expect([scorecard.round, last?.round]).toEqual([2, 1]);
    expect(flat(scorecard)).toEqual(recount(balls, 2));
    expect(last && flat(last)).toEqual(recount(balls, 1));
    expect(scorecard.result).toBeNull();
    const stored = await db.pool.query<{ result: string }>("SELECT result FROM rounds WHERE round = 1");
    expect(last?.result).toBe(stored.rows[0]?.result);
  });

  it("has no last match in the first one, and an empty card before the first ball", async () => {
    expect(await cards()).toMatchObject({ scorecard: { round: 1, innings: [{ team: "Mariners", runs: 0 }], result: null }, last: null });
  });

  it("has no last match either if its balls are gone, and not a card with no runs", async () => {
    await bowlBalls(db.pool, 260);
    await db.pool.query("DELETE FROM balls WHERE round = 1");
    expect((await cards()).last).toBeNull();
  });

  it("answers 404 for an unknown match", async () => {
    expect((await fetch(`${app.url}/api/matches/no-such-match/scorecard`)).status).toBe(404);
  });
});

describe("the end of a match", () => {
  it("is told once, after its last ball, with the result, and the scorecard is then that of the last match", async () => {
    const told: { message: RoundEndMessage; after: Cards }[] = [];
    const seen: BallMessage[] = [];
    let match = null;
    while (told.length === 0) {
      const { ball, after } = await bowlNext(
        {
          pool: db.pool,
          matchId: "demo",
          publish: (sent) => void seen.push(sent),
          onRoundEnd: async (message) => {
            told.push({ message, after: await cards() });
          },
          onError: (error) => {
            throw error;
          },
        },
        match,
        Math.random,
        "6",
      );
      match = after;
      if (after.round !== ball.round) await waitFor("the end to be told", () => told.length > 0);
    }
    const [end] = told;
    const lastBall = seen.at(-1);
    expect(end?.message).toEqual({ type: "round_end", matchId: "demo", ballSeq: lastBall?.seq, round: 1, result: expect.stringMatching(/ won by |tied/) as string });
    expect(end?.after.last).toMatchObject({ round: 1, result: end?.message.result });
    expect(end?.after.scorecard).toMatchObject({ round: 2, innings: [{ runs: 0 }] });
  });
});
