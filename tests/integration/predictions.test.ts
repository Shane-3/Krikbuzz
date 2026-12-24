import { randomInt } from "node:crypto";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { lastSeq, storeBall } from "../../server/src/match/bowl.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { newFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

interface Answer {
  status: number;
  body: { prediction?: unknown; error?: { code: string; message: string } };
}

let db: TestDb;
let app: TestApp;
let asha: string;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  app = await startTestApp(db.pool);
  asha = await tokenFor("asha");
});
afterEach(async () => {
  await app.close();
  await db.close();
});

const tokenFor = async (name: string) => (await newFan(db.pool, name)).token;

async function predict(token: string | null, body: unknown, matchId = "demo"): Promise<Answer> {
  const response = await fetch(`${app.url}/api/matches/${matchId}/predictions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token === null ? {} : { authorization: `Bearer ${token}` }) },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Answer["body"] };
}

/** Stores the first ball of an over in the real ball transaction. */
async function startOver(innings: 1 | 2, over: number): Promise<void> {
  const d = { batter: "A", nonStriker: "B", bowler: "C", runs: { bat: 1, extras: 0 }, extraType: null, byeType: null, wicket: null };
  const seq = await lastSeq(db.pool, "demo");
  await storeBall(db.pool, seq, { matchId: "demo", round: 1, innings, over, delivery: 1, d, shot: null, zone: null, overEnd: null });
}

async function stored(): Promise<number> {
  return (await db.pool.query("SELECT 1 FROM predictions")).rowCount ?? 0;
}

describe("POST /api/matches/:id/predictions", () => {
  it("stores a prediction for an over that has not started", async () => {
    await startOver(1, 4);
    const { status, body } = await predict(asha, { innings: 1, over: 5, bucket: "6-10" });
    expect(status).toBe(201);
    expect(body).toEqual({
      prediction: { id: expect.any(Number) as number, matchId: "demo", round: 1, innings: 1, over: 5, bucket: "6-10", status: "open", points: 0 },
    });
    const rows = await db.pool.query("SELECT p.round, p.innings, p.over_no, p.bucket, u.name FROM predictions p JOIN users u ON u.id = p.user_id");
    expect(rows.rows).toEqual([{ round: 1, innings: 1, over_no: 5, bucket: "6-10", name: "asha" }]);
  });

  it("accepts the first over before a ball is bowled, and any later over of the match", async () => {
    expect((await predict(asha, { innings: 1, over: 0, bucket: "0-5" })).status).toBe(201);
    expect((await predict(asha, { innings: 1, over: 19, bucket: "11+" })).status).toBe(201);
    expect((await predict(asha, { innings: 2, over: 0, bucket: "0-5" })).status).toBe(201);
  });

  it("needs a login", async () => {
    const { status, body } = await predict(null, { innings: 1, over: 5, bucket: "6-10" });
    expect([status, body.error?.code]).toEqual([401, "unauthorized"]);
    expect(await stored()).toBe(0);
  });

  it.each([
    ["no body fields", {}],
    ["innings 3", { innings: 3, over: 5, bucket: "6-10" }],
    ["over 20", { innings: 1, over: 20, bucket: "6-10" }],
    ["over -1", { innings: 1, over: -1, bucket: "6-10" }],
    ["half an over", { innings: 1, over: 5.5, bucket: "6-10" }],
    ["an over in text", { innings: 1, over: "5", bucket: "6-10" }],
    ["an unknown bucket", { innings: 1, over: 5, bucket: "7-9" }],
  ])("refuses %s with 400", async (_what, body) => {
    const answer = await predict(asha, body);
    expect([answer.status, answer.body.error?.code]).toEqual([400, "invalid"]);
    expect(await stored()).toBe(0);
  });

  it("answers 404 for a match that does not exist", async () => {
    const { status, body } = await predict(asha, { innings: 1, over: 5, bucket: "6-10" }, "no-such-match");
    expect([status, body.error?.code]).toEqual([404, "not_found"]);
  });
});

describe("GET /api/matches/:id/predictions/me", () => {
  async function mine(token: string | null, matchId = "demo"): Promise<{ status: number; body: { predictions?: unknown[]; error?: { code: string } } }> {
    const headers = token === null ? {} : { authorization: `Bearer ${token}` };
    const response = await fetch(`${app.url}/api/matches/${matchId}/predictions/me`, { headers });
    return { status: response.status, body: (await response.json()) as { predictions?: unknown[] } };
  }

  it("returns the fan's own picks in this round, in the order of play, just as they were answered", async () => {
    expect(await mine(asha)).toEqual({ status: 200, body: { predictions: [] } });
    const chase = await predict(asha, { innings: 2, over: 0, bucket: "11+" });
    const first = await predict(asha, { innings: 1, over: 7, bucket: "0-5" });
    await predict(await tokenFor("ravi"), { innings: 1, over: 7, bucket: "6-10" });
    expect((await mine(asha)).body.predictions).toEqual([first.body.prediction, chase.body.prediction]);

    await db.pool.query("INSERT INTO rounds (match_id, round) VALUES ('demo', 2)");
    await db.pool.query("UPDATE matches SET round = 2, innings = 1, over_no = -1");
    expect((await mine(asha)).body.predictions).toEqual([]);
  });

  it("needs a login, and a match that exists", async () => {
    expect((await mine(null)).status).toBe(401);
    expect((await mine(asha, "no-such-match")).status).toBe(404);
  });
});

describe("the lock (M4.1)", () => {
  it.each([
    ["the over in play", [1, 12], { innings: 1, over: 12 }, "Over 13 has started. Predict over 14."],
    ["an earlier over", [1, 12], { innings: 1, over: 3 }, "Over 4 has started. Predict over 14."],
    ["the first innings during the chase", [2, 0], { innings: 1, over: 19 }, "The first innings has ended. Predict over 2."],
    ["the last over of the first innings", [1, 19], { innings: 1, over: 19 }, "Over 20 has started. Predict over 1 of the second innings."],
    ["the last over of the chase", [2, 19], { innings: 2, over: 19 }, "Over 20 has started. Predict again when the next match begins."],
  ] as const)("refuses %s and says what to do", async (_what, [innings, over], pick, message) => {
    await startOver(innings, over);
    const { status, body } = await predict(asha, { ...pick, bucket: "0-5" });
    expect([status, body]).toEqual([409, { error: { code: "locked", message } }]);
    expect(await stored()).toBe(0);
  });

  it("makes a prediction wait for a ball that is being stored, and then refuses it", async () => {
    // The trigger stops the ball transaction after it has taken the row lock, until the test lets it go.
    const key = randomInt(1_000_000_000);
    await db.pool.query(`
      CREATE FUNCTION hold() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN PERFORM pg_advisory_xact_lock(${String(key)}); RETURN NEW; END $$;
      CREATE TRIGGER hold BEFORE INSERT ON balls FOR EACH ROW EXECUTE FUNCTION hold()`);
    const gate = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL });
    await gate.connect();
    try {
      await gate.query("SELECT pg_advisory_lock($1)", [key]);
      const ball = startOver(1, 5);
      await waitFor("the ball to be half stored", async () => {
        const held = await gate.query("SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND objid = $1 AND NOT granted", [key]);
        return held.rowCount === 1;
      });

      let answered = false;
      const late = predict(asha, { innings: 1, over: 5, bucket: "0-5" }).finally(() => (answered = true));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(answered).toBe(false);

      await gate.query("SELECT pg_advisory_unlock($1)", [key]);
      await ball;
      const { status, body } = await late;
      expect([status, body.error?.code]).toEqual([409, "locked"]);
      expect(await stored()).toBe(0);
    } finally {
      await gate.end();
    }
  });

  it("accepts nothing for an over once its first ball is stored, over 40 races", async () => {
    // As each over starts, the ball's own transaction notes how many predictions it has. That must be all of them.
    await db.pool.query(`
      CREATE TABLE at_start (innings int, over_no int, count int);
      CREATE FUNCTION note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        INSERT INTO at_start SELECT NEW.innings, NEW.over_no, count(*) FROM predictions
          WHERE innings = NEW.innings AND over_no = NEW.over_no;
        RETURN NEW; END $$;
      CREATE TRIGGER note BEFORE INSERT ON balls FOR EACH ROW EXECUTE FUNCTION note()`);
    const fans = await Promise.all(["b", "c", "d", "e", "f", "g"].map(tokenFor));
    const statuses: number[] = [];
    for (const innings of [1, 2] as const) {
      for (let over = 0; over < 20; over++) {
        const picks = fans.map(async (fan, i) => {
          await new Promise((resolve) => setTimeout(resolve, i));
          return predict(fan, { innings, over, bucket: "6-10" });
        });
        const ball = new Promise((resolve) => setTimeout(resolve, 4)).then(() => startOver(innings, over));
        statuses.push(...(await Promise.all(picks)).map((answer) => answer.status));
        await ball;
      }
    }

    const late = await db.pool.query(
      `SELECT s.innings, s.over_no, s.count AS at_start, count(p.id)::int AS now FROM at_start s
       LEFT JOIN predictions p ON p.innings = s.innings AND p.over_no = s.over_no
       GROUP BY 1, 2, 3 HAVING count(p.id) <> s.count`,
    );
    expect(late.rows).toEqual([]);
    expect(await stored()).toBe(statuses.filter((status) => status === 201).length);
    // Both must have happened, or nothing was really racing.
    expect(new Set(statuses)).toEqual(new Set([201, 409]));
  });
});

describe("one prediction for each over (M4.2)", () => {
  it("lets one of 20 identical requests through", async () => {
    const answers = await Promise.all(Array.from({ length: 20 }, () => predict(asha, { innings: 1, over: 5, bucket: "6-10" })));
    expect(answers.filter((a) => a.status === 201)).toHaveLength(1);
    expect(answers.filter((a) => a.status === 409 && a.body.error?.code === "already_predicted")).toHaveLength(19);
    expect(await stored()).toBe(1);
  });

  it("does not let a fan change a pick, and does not stop another fan", async () => {
    await predict(asha, { innings: 1, over: 5, bucket: "6-10" });
    const { status, body } = await predict(asha, { innings: 1, over: 5, bucket: "11+" });
    expect([status, body.error?.code]).toEqual([409, "already_predicted"]);
    expect((await predict(await tokenFor("ravi"), { innings: 1, over: 5, bucket: "11+" })).status).toBe(201);
    const picks = await db.pool.query<{ bucket: string }>("SELECT bucket FROM predictions ORDER BY id");
    expect(picks.rows.map((row) => row.bucket)).toEqual(["6-10", "11+"]);
  });

  it("allows the same over again in the next round", async () => {
    await predict(asha, { innings: 1, over: 5, bucket: "6-10" });
    await db.pool.query("INSERT INTO rounds (match_id, round) VALUES ('demo', 2)");
    await db.pool.query("UPDATE matches SET round = 2, innings = 1, over_no = -1");
    const { status, body } = await predict(asha, { innings: 1, over: 5, bucket: "6-10" });
    expect(status).toBe(201);
    expect(body.prediction).toMatchObject({ round: 2 });
  });
});
