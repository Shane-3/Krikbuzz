import type { BallMessage } from "@krikbuzz/shared";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { startLive } from "../../server/src/match/live.js";
import { rebuildMatch } from "../../server/src/match/rounds.js";
import { placePrediction } from "../../server/src/play/predictions.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { connectFan } from "./helpers/fan.js";
import { newAdmin, newFan, type TestFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

interface Answer {
  status: number;
  retryAfter: string | null;
  body: { balls?: BallMessage[]; error?: { code: string; message: string } };
}

let db: TestDb;
let app: TestApp;
let admin: TestFan;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  app = await startTestApp(db.pool);
  admin = await newAdmin(db.pool, "Admin");
});
afterEach(async () => {
  await app.close();
  await db.close();
});

async function simulate(who: TestFan | null, body?: unknown, matchId = "demo"): Promise<Answer> {
  const response = await fetch(`${app.url}/api/matches/${matchId}/simulate`, {
    method: "POST",
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...(who === null ? {} : { authorization: `Bearer ${who.token}` }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: response.status, retryAfter: response.headers.get("retry-after"), body: (await response.json()) as Answer["body"] };
}
const bowled = async (body?: unknown) => (await simulate(admin, body)).body.balls ?? [];

async function stored(): Promise<BallMessage[]> {
  return ((await (await fetch(`${app.url}/api/matches/demo/balls`)).json()) as { balls: BallMessage[] }).balls;
}

describe("who can bowl (M1.3)", () => {
  it("only an admin: 401 without a token, 403 for a fan, whatever else is wrong", async () => {
    const asha = await newFan(db.pool, "Asha");
    expect(await simulate(null, { count: 99 })).toMatchObject({ status: 401, body: { error: { code: "unauthorized" } } });
    expect(await simulate(asha, { count: 99 })).toMatchObject({ status: 403, body: { error: { code: "forbidden", message: "Only an admin can bowl." } } });
    expect(await stored()).toEqual([]);
  });

  it("not an admin who has been made a fan, although the token is the same", async () => {
    expect((await simulate(admin)).status).toBe(200);
    await db.pool.query("UPDATE users SET role = 'fan' WHERE id = $1", [admin.id]);
    expect((await simulate(admin)).status).toBe(403);
    expect(await stored()).toHaveLength(1);
  });
});

describe("what an admin bowls", () => {
  it("is one ball by default, the same in the answer, on REST and for the fans", async () => {
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("hello", () => fan.messages.length > 0);
    const balls = await bowled();
    expect(balls).toHaveLength(1);
    expect(await stored()).toEqual(balls);
    await waitFor("the ball", () => fan.balls().length === 1);
    expect(fan.balls()).toEqual(balls);
    await fan.close();
  });

  it("is up to 6 balls, in order", async () => {
    const balls = await bowled({ count: 6 });
    expect(balls.map((b) => b.seq)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(await stored()).toEqual(balls);
  });

  it.each([
    ["0", { runs: { bat: 0, extras: 0, total: 0 }, extraType: null, wicket: null }],
    ["3", { runs: { bat: 3, extras: 0, total: 3 }, extraType: null, wicket: null }],
    [4, { runs: { bat: 4, extras: 0, total: 4 }, extraType: null, wicket: null }],
    ["6", { runs: { bat: 6, extras: 0, total: 6 }, extraType: null, wicket: null }],
    ["wide", { runs: { bat: 0, extras: 1, total: 1 }, extraType: "wide", legal: false, wicket: null }],
    ["no_ball", { runs: { bat: 0, extras: 1, total: 1 }, extraType: "no_ball", legal: false, wicket: null }],
    ["wicket", { runs: { bat: 0, extras: 0, total: 0 }, extraType: null, wicket: { playerOut: expect.any(String) as string } }],
  ])("is what was asked for: %s", async (outcome, ball) => {
    const balls = await bowled({ count: 6, outcome });
    expect(balls).toHaveLength(6);
    for (const each of balls) expect(each).toMatchObject(ball);
  });

  it("can only be a run out when a wicket is asked for on a free hit", async () => {
    await bowled({ outcome: "no_ball" });
    expect((await bowled({ outcome: "wicket" }))[0]?.wicket?.kind).toBe("run_out");
  });

  it("goes on through the innings break and into the next match", async () => {
    for (let i = 0; i < 4; i++) await bowled({ count: 6, outcome: "wicket" });
    const balls = await stored();
    expect(balls.map((b) => b.seq)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(balls.map(({ round, innings }) => `${String(round)}.${String(innings)}`)).toEqual([
      ...Array.from({ length: 10 }, () => "1.1"),
      ...Array.from({ length: 10 }, () => "1.2"),
      ...Array.from({ length: 4 }, () => "2.1"),
    ]);
    expect((await db.pool.query("SELECT result FROM rounds WHERE round = 1 AND ended_at IS NOT NULL")).rowCount).toBe(1);
  });

  it("scores the predictions when it ends an over, and tells the fans", async () => {
    const asha = await newFan(db.pool, "Asha");
    await placePrediction(db.pool, asha.id, "demo", { innings: 1, over: 0, bucket: "11+" });
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("hello", () => fan.messages.length > 0);
    await bowled({ count: 6, outcome: "2" });
    await waitFor("the table", () => fan.messages.some((m) => m.type === "leaderboard"));
    expect(fan.messages.find((m) => m.type === "prediction_result")).toMatchObject({ ballSeq: 6, over: 0, runs: 12, bucket: "11+" });
    expect(fan.messages.find((m) => m.type === "leaderboard")).toMatchObject({ leaderboard: [{ name: "Asha", points: 10 }] });
    await fan.close();
  });
});

describe("when an admin bowls the last ball of a match", () => {
  it("the fans are told who won, once", async () => {
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("hello", () => fan.messages.length > 0);
    for (let i = 0; i < 4; i++) await bowled({ count: 6, outcome: "wicket" });
    await waitFor("the ball after the match", () => fan.balls().length === 24 && fan.messages.some((m) => m.type === "round_end"));
    expect(fan.messages.filter((m) => m.type === "round_end")).toEqual([{ type: "round_end", matchId: "demo", ballSeq: 20, round: 1, result: "Match tied" }]);
    await fan.close();
  });
});

describe("what is refused", () => {
  it.each([{ count: 0 }, { count: 7 }, { count: 1.5 }, { count: "6" }, { count: null }, { outcome: "5" }, { outcome: "out" }, { outcome: "" }])("%j: 400, and nothing is bowled", async (body) => {
    expect(await simulate(admin, body)).toMatchObject({ status: 400, body: { error: { code: "invalid" } } });
    expect(await stored()).toEqual([]);
  });

  it("an unknown match: 404", async () => {
    expect(await simulate(admin, {}, "nowhere")).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
  });

  it("more than 30 balls in a minute: 429 with the time to wait", async () => {
    for (let i = 0; i < 4; i++) expect((await simulate(admin, { count: 6 })).status).toBe(200);
    await bowled({ count: 5 });
    const refused = await simulate(admin, { count: 2 });
    expect(refused).toMatchObject({ status: 429, body: { error: { code: "rate_limited" } } });
    expect(Number(refused.retryAfter)).toBeGreaterThan(50);
    expect(await stored()).toHaveLength(29);
    expect((await simulate(admin)).status).toBe(200);
  });
});

describe("beside the live match", () => {
  it("shares it with the leader: no ball is lost, repeated or out of the rules", { timeout: 30_000 }, async () => {
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${db.schema}` });
    const errors: unknown[] = [];
    const byLeader: number[] = [];
    const live = startLive({
      pool,
      newClient: () => new pg.Client({ connectionString: process.env.TEST_DATABASE_URL }),
      matchId: "demo",
      lockName: `simulator:${db.schema}`,
      // 25 times as fast as the real match. Much faster, on a busy machine, and an admin's ball loses all of its 31 tries.
      tickMs: 100,
      electionMs: 20,
      publish: (ball) => void byLeader.push(ball.seq),
      onError: (error) => errors.push(error),
    });
    try {
      await waitFor("the leader", () => byLeader.length > 2);
      const others = await Promise.all(["Bala", "Chitra", "Dev"].map((name) => newAdmin(db.pool, name)));
      const answers: Answer[] = [];
      for (let batch = 0; batch < 5; batch++) {
        // The leader bowls before every batch, so after each one it goes on from a match that others have moved. However fast the machine, they meet.
        const seen = byLeader.length;
        await waitFor("a ball of the leader", () => byLeader.length > seen);
        answers.push(...(await Promise.all([admin, ...others].map((who) => simulate(who, { count: 6 })))));
      }
      expect(answers.map(({ status }) => status)).toEqual(answers.map(() => 200));
      const before = byLeader.length;
      await waitFor("the leader to go on", () => byLeader.length > before + 5);
      await live.stop();

      const byAdmins = answers.flatMap(({ body }) => body.balls ?? []).map((b) => b.seq);
      expect(byAdmins).toHaveLength(120);
      const seqs = [...byAdmins, ...byLeader].sort((a, b) => a - b);
      expect(seqs).toEqual(seqs.map((_, i) => i + 1));
      // The engine takes every stored ball again, in order, and would refuse one that breaks a rule.
      expect((await rebuildMatch(db.pool, "demo")).lastSeq).toBe(seqs.length);
      expect(errors).toEqual([]);
    } finally {
      await live.stop();
      await pool.end();
    }
  });
});
