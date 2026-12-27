import type { CommentaryMessage, MatchEvent } from "@krikbuzz/shared";
import pg from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCommentator, type CommentatorOptions } from "../../server/src/ai/commentary.js";
import { createWriter } from "../../server/src/ai/gemini.js";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { startLive } from "../../server/src/match/live.js";
import { startTestApp } from "./helpers/app.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { connectFan } from "./helpers/fan.js";
import { newAdmin } from "./helpers/fans.js";
import { startFakeGemini, writing, type FakeGemini } from "./helpers/gemini.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

let db: TestDb;
let gemini: FakeGemini;
let told: CommentaryMessage[];
let errors: unknown[];

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  gemini = await startFakeGemini();
  gemini.reply = writing("What a moment.");
  told = [];
  errors = [];
});
afterEach(async () => {
  await gemini.close();
  await db.close();
});

function commentator(options: Partial<CommentatorOptions> = {}) {
  return createCommentator({
    pool: db.pool,
    write: createWriter({ apiKey: "test-key", baseUrl: gemini.url, timeoutMs: 300 }),
    watched: () => Promise.resolve(true),
    dailyCap: 1_000,
    tell: (event: MatchEvent) => {
      if (event.type === "commentary") told.push(event);
      return Promise.resolve();
    },
    onError: (error) => errors.push(error),
    ...options,
  });
}

const second = (dailyCap: number) => ({ write: createWriter({ apiKey: "test-key", model: "second-model", baseUrl: gemini.url, timeoutMs: 300 }), dailyCap });
const open = (dailyCap: number) => ({ write: createWriter({ apiKey: "test-key", model: "open-model", baseUrl: gemini.url, timeoutMs: 100 }), dailyCap });
const usage = async () => Object.fromEntries((await db.pool.query<{ purpose: string; calls: number }>("SELECT purpose, calls FROM ai_usage")).rows.map(({ purpose, calls }) => [purpose, calls]));
const stored = async () =>
  (await db.pool.query<{ seq: string; text: string; source: string }>("SELECT seq, text, source FROM commentary ORDER BY seq")).rows.map((row) => ({ ...row, seq: Number(row.seq) }));
/** With this seed the first ball is a wicket or a six, and so are 14 of the first 60. */
const EVENTFUL = 632;
const isKey = (ball: { wicket: unknown; runs: { bat: number } }) => ball.wicket !== null || ball.runs.bat === 6;

describe("one line for every ball (M6.1)", () => {
  it("is stored and then sent, with the seq of its ball", async () => {
    const { onBall } = commentator();
    const balls = await bowlBalls(db.pool, 30);
    for (const ball of balls) await onBall(ball);
    expect((await stored()).map(({ seq }) => seq)).toEqual(balls.map(({ seq }) => seq));
    expect(told.map(({ ballSeq, text, source }) => ({ seq: ballSeq, text, source }))).toEqual(await stored());
    expect(told[0]).toMatchObject({ type: "commentary", matchId: "demo" });
    expect(told[0]).not.toHaveProperty("seq");
  });

  it("is never two lines, although two instances may try", async () => {
    const [ball] = await bowlBalls(db.pool, 1);
    if (ball === undefined) throw new Error("no ball");
    await Promise.all([commentator().onBall(ball), commentator().onBall(ball)]);
    expect(told).toHaveLength(1);
    expect(await stored()).toHaveLength(1);
  });

  it("is made up for later, if the app stopped between a ball and its line", async () => {
    const { onBall, fillGaps } = commentator();
    const balls = await bowlBalls(db.pool, 20);
    for (const ball of balls.slice(0, 15)) await onBall(ball);
    await fillGaps("demo");
    // The last five are only a moment old: another instance may be writing them now.
    expect(await stored()).toHaveLength(15);
    await db.pool.query("UPDATE balls SET created_at = now() - interval '1 minute'");
    await fillGaps("demo");
    expect(await stored()).toHaveLength(20);
    // A page that is open has no line for them either.
    expect(told.slice(15).map(({ ballSeq, source }) => ({ ballSeq, source }))).toEqual(balls.slice(15).map(({ seq }) => ({ ballSeq: seq, source: "bank" })));
  });

  it("is looked for again and again, so a ball bowled just before a crash gets its line too", async () => {
    await bowlBalls(db.pool, 3);
    const keeper = commentator().keepFilling("demo", 20);
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(told).toEqual([]);
      await db.pool.query("UPDATE balls SET created_at = now() - interval '1 minute'");
      await waitFor("the three lines", () => told.length === 3);
      expect(errors).toEqual([]);
    } finally {
      await keeper.stop();
    }
  });
});

describe("what the AI writes", () => {
  it("is asked for every ball, and says so", async () => {
    const { onBall } = commentator();
    const balls = await bowlBalls(db.pool, 30, EVENTFUL);
    for (const ball of balls) await onBall(ball);
    expect(gemini.calls).toHaveLength(30);
    expect(await stored()).toEqual(balls.map(({ seq }) => ({ seq, text: "What a moment.", source: "live" })));
  });

  it("comes from two models in turn, and from the first for each wicket and six, because each model has a limit of its own", async () => {
    const { onBall } = commentator({ second: second(1_000) });
    const balls = await bowlBalls(db.pool, 30, EVENTFUL);
    for (const ball of balls) await onBall(ball);
    expect(gemini.calls.map(({ body }) => body.model)).toEqual(balls.map((ball) => (isKey(ball) || ball.seq % 2 === 1 ? "gemini-3.5-flash-lite" : "second-model")));
    expect((await usage()).commentary_second).toBe(gemini.calls.filter(({ body }) => body.model === "second-model").length);
  });

  it("keeps half of the day for wickets and sixes (M6.7)", async () => {
    const { onBall } = commentator({ dailyCap: 12, second: second(3) });
    const balls = await bowlBalls(db.pool, 60, EVENTFUL);
    const ordinary = balls.filter((ball) => !isKey(ball));
    const key = balls.filter(isKey);
    for (const ball of ordinary) await onBall(ball);
    expect(await usage()).toEqual({ commentary: 6, commentary_second: 3 });
    for (const ball of key) await onBall(ball);
    expect(await usage()).toEqual({ commentary: 12, commentary_second: 3 });
    expect(told.filter(({ source }) => source === "bank")).toHaveLength(balls.length - 15);
  });

  it("comes first from the open model for an ordinary ball, so the small limits of the others last longer (M6.7)", async () => {
    const { onBall } = commentator({ second: second(1_000), open: open(1_000) });
    const balls = await bowlBalls(db.pool, 30, EVENTFUL);
    for (const ball of balls) await onBall(ball);
    expect(gemini.calls.map(({ body }) => body.model)).toEqual(balls.map((ball) => (isKey(ball) ? "gemini-3.5-flash-lite" : "open-model")));
    expect(told.every(({ source }) => source === "live")).toBe(true);
  });

  it.each([
    ["is busy", (_call, res) => res.writeHead(503).end("{}")],
    ["never answers", () => undefined],
    ["writes something that is not in the ball", writing("Kohli would be proud of that.")],
  ] satisfies [string, FakeGemini["reply"]][])("comes from the next model if the first one %s", async (_what, broken) => {
    const balls = await bowlBalls(db.pool, 30, EVENTFUL);
    const { onBall } = commentator({ second: second(1_000), open: open(1_000) });
    const asked = async (model: string, ball: (typeof balls)[number] | undefined) => {
      if (ball === undefined) throw new Error("no such ball");
      gemini.calls.length = 0;
      gemini.reply = (call, res) => {
        (call.body.model === model ? broken : writing("What a moment."))(call, res);
      };
      await onBall(ball);
      expect(told.at(-1)).toMatchObject({ ballSeq: ball.seq, source: "live" });
      return gemini.calls.map(({ body }) => body.model);
    };
    const ordinary = balls.filter((ball) => !isKey(ball));
    expect(await asked("open-model", ordinary.find(({ seq }) => seq % 2 === 0))).toEqual(["open-model", "second-model"]);
    expect(await asked("open-model", ordinary.find(({ seq }) => seq % 2 === 1))).toEqual(["open-model", "gemini-3.5-flash-lite"]);
    expect(await asked("gemini-3.5-flash-lite", balls.find(isKey))).toEqual(["gemini-3.5-flash-lite", "open-model"]);
  });

  it("goes on from the open model when the others are used up, and each keeps its own cap", async () => {
    const { onBall } = commentator({ dailyCap: 2, second: second(0), open: open(20) });
    const balls = await bowlBalls(db.pool, 30, EVENTFUL);
    for (const ball of balls) await onBall(ball);
    expect(await usage()).toEqual({ commentary: 2, commentary_open: 20 });
    expect(told.filter(({ source }) => source === "live")).toHaveLength(22);
  });

  it("is sent the ball and no more, with the key in a header, and Google is told not to keep it", async () => {
    const ball = (await bowlBalls(db.pool, 1, EVENTFUL)).find(isKey);
    if (ball === undefined) throw new Error("no wicket or six");
    await commentator().onBall(ball);
    const [call] = gemini.calls;
    expect(call?.url).toBe("/v1beta/interactions");
    expect(call?.headers["x-goog-api-key"]).toBe("test-key");
    expect(call?.body).toMatchObject({ model: "gemini-3.5-flash-lite", store: false });
    expect(call?.body.input).toContain(ball.bowler.replace(/^.* /, ""));
    expect(call?.body.input).not.toContain(ball.nonStriker.replace(/^.* /, ""));
  });

  it.each([
    ["has a name that is not in the ball", writing("Kohli would be proud of that.")],
    ["has a number that is not in the ball", writing("That takes the score to 187.")],
    ["is too long for its row", writing("What a moment, ".repeat(10))],
    ["was cut short", writing("What a", "incomplete")],
    ["is empty", writing("")],
    ["is an error", (_call, res) => res.writeHead(429).end("{}")],
    ["is not JSON", (_call, res) => res.end("<html>")],
    ["never comes", () => undefined],
  ] satisfies [string, FakeGemini["reply"]][])("is replaced by a line of the bank if it %s", async (_what, reply) => {
    gemini.reply = reply;
    const ball = (await bowlBalls(db.pool, 1, EVENTFUL)).find(isKey);
    if (ball === undefined) throw new Error("no wicket or six");
    await commentator().onBall(ball);
    expect(gemini.calls).toHaveLength(1);
    expect(told).toMatchObject([{ ballSeq: ball.seq, source: "bank" }]);
  });

  it.each([
    ["nobody is watching", { watched: () => Promise.resolve(false) }],
    ["nobody knows if anyone is watching", { watched: () => Promise.reject(new Error("redis is down")) }],
    ["there is no key", { write: null }],
    ["the cap is 0", { dailyCap: 0 }],
  ] satisfies [string, Partial<CommentatorOptions>][])("is not asked for when %s", async (_what, options) => {
    const { onBall } = commentator(options);
    for (const ball of await bowlBalls(db.pool, 5, EVENTFUL)) await onBall(ball);
    expect(gemini.calls).toHaveLength(0);
    expect(told).toHaveLength(5);
    expect((await db.pool.query("SELECT 1 FROM ai_usage")).rowCount).toBe(0);
  });

  it("stops at the daily cap, which a restart does not reset (M6.7)", async () => {
    const balls = (await bowlBalls(db.pool, 60, EVENTFUL)).filter(isKey);
    expect(balls.length).toBeGreaterThan(8);
    for (const ball of balls.slice(0, 4)) await commentator({ dailyCap: 5 }).onBall(ball);
    for (const ball of balls.slice(4)) await commentator({ dailyCap: 5 }).onBall(ball);
    expect(gemini.calls).toHaveLength(5);
    expect(told).toHaveLength(balls.length);
  });
});

describe("beside the live match", () => {
  it("the feed keeps its speed when the AI never answers (M6.2)", { timeout: 20_000 }, async () => {
    gemini.reply = () => undefined;
    const { onBall } = commentator({ write: createWriter({ apiKey: "test-key", baseUrl: gemini.url, timeoutMs: 1_000 }) });
    const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${db.schema}` });
    const at: number[] = [];
    const live = startLive({
      pool,
      newClient: () => new pg.Client({ connectionString: process.env.TEST_DATABASE_URL }),
      matchId: "demo",
      lockName: `simulator:${db.schema}`,
      tickMs: 40,
      electionMs: 20,
      publish: () => void at.push(performance.now()),
      onBall,
      onError: (error) => errors.push(error),
    });
    try {
      await waitFor("80 balls and three asks", () => at.length >= 80 && gemini.calls.length >= 3);
      await live.stop();
      // Not the average: the leader makes up for a stop, so that hides one. Giving up on an answer takes 1 s.
      expect(Math.max(...at.slice(1).map((time, i) => time - (at[i] ?? 0)))).toBeLessThan(500);
      await waitFor("every line", () => told.length === at.length);
      expect(told.every(({ source }) => source === "bank")).toBe(true);
    } finally {
      await live.stop();
      await pool.end();
    }
  });

  it("an admin's ball gets its line too, and a page can read the lines of the match in play", async () => {
    const app = await startTestApp(db.pool, { commentary: true });
    try {
      const admin = await newAdmin(db.pool, "Admin");
      const fan = connectFan(app.url, "?matchId=demo&since=0");
      await waitFor("hello", () => fan.messages.length > 0);
      await fetch(`${app.url}/api/matches/demo/simulate`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${admin.token}` },
        body: JSON.stringify({ count: 6 }),
      });
      const lines = () => fan.messages.filter((message) => message.type === "commentary");
      await waitFor("the lines", () => lines().length === 6);
      const answer = (await (await fetch(`${app.url}/api/matches/demo/commentary`)).json()) as unknown;
      expect(answer).toEqual({ commentary: lines().toSorted((a, b) => a.ballSeq - b.ballSeq) });
      expect((await fetch(`${app.url}/api/matches/nowhere/commentary`)).status).toBe(404);
      await fan.close();
    } finally {
      await app.close();
    }
  });

  it("only the match in play is read, not the ones before it", async () => {
    const { onBall } = commentator({ write: null });
    const balls = await bowlBalls(db.pool, 300);
    for (const ball of balls) await onBall(ball);
    const app = await startTestApp(db.pool);
    try {
      const { commentary } = (await (await fetch(`${app.url}/api/matches/demo/commentary`)).json()) as { commentary: CommentaryMessage[] };
      expect(commentary.map(({ ballSeq }) => ballSeq)).toEqual(balls.filter(({ round }) => round === balls.at(-1)?.round).map(({ seq }) => seq));
    } finally {
      await app.close();
    }
  });
});
