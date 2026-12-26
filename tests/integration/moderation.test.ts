import type { ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createGemini } from "../../server/src/ai/gemini.js";
import { createModerator } from "../../server/src/chat/moderation.js";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { newFan, type TestFan } from "./helpers/fans.js";
import { scoring, startFakeGemini, type FakeGemini } from "./helpers/gemini.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";

const KEY = "test-only-key";

let db: TestDb;
let gemini: FakeGemini;
let app: TestApp;
let asha: TestFan;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  gemini = await startFakeGemini();
  app = await startTestApp(db.pool, { decide: createGemini({ apiKey: KEY, baseUrl: gemini.url }) });
  asha = await newFan(db.pool, "Asha");
});
afterEach(async () => {
  await app.close();
  await gemini.close();
  await db.close();
});

async function say(text: string): Promise<{ status: number; code: string | undefined; ms: number }> {
  const started = performance.now();
  const response = await fetch(`${app.url}/api/matches/demo/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${asha.token}` },
    body: JSON.stringify({ text }),
  });
  const body = (await response.json()) as { error?: { code: string } };
  return { status: response.status, code: body.error?.code, ms: performance.now() - started };
}

async function stored(): Promise<number> {
  return (await db.pool.query("SELECT 1 FROM chat_messages")).rowCount ?? 0;
}

const flagged = () => app.lines.filter((line) => line.includes("local filter only"));

describe("the AI check of a chat message", () => {
  it("sends the text and nothing about the fan, with the key in a header", async () => {
    expect((await say("great zebra shot")).status).toBe(201);
    const [call] = gemini.calls;
    expect(call?.url).toBe("/v1beta/decisions");
    expect(call?.headers["x-goog-api-key"]).toBe(KEY);
    expect(JSON.parse(call?.body.input ?? "")).toEqual({ message: "great zebra shot" });
    const sent = JSON.stringify([call?.body, call?.headers]);
    for (const personal of [asha.id, asha.token, "Asha", "example.com"]) expect(sent).not.toContain(personal);
    expect(flagged()).toEqual([]);
  });

  it.each(["abuse", "hate", "threat", "sexual"])("blocks a message with a high score for %s", async (kind) => {
    gemini.reply = scoring({ [kind]: 0.97 });
    expect(await say("nobody would miss you")).toMatchObject({ status: 422, code: "blocked" });
    expect(await stored()).toBe(0);
  });

  it("does not ask about a message that the local filter blocks", async () => {
    expect((await say("you bitch")).status).toBe(422);
    expect(gemini.calls).toEqual([]);
  });

  it.each([
    ["as its reference page says", 200, { answers: {}, prompt_feedback: { block_reason: "prohibited_content" } }],
    ["as it really does", 400, { error: { message: "Input blocked", code: "prohibited_content" } }],
  ])("blocks a message that Google refuses to read because of its content, %s", async (_how, status, body) => {
    gemini.reply = (_call, res) => res.writeHead(status).end(JSON.stringify(body));
    expect((await say("something terrible")).status).toBe(422);
  });
});

describe("when the AI fails (M5.5)", () => {
  const failures: [string, (res: ServerResponse) => void][] = [
    ["answers 500", (res) => res.writeHead(500).end("zebra")],
    ["is over its limit", (res) => res.writeHead(429).end(JSON.stringify({ error: { message: "zebra", code: "too_many_requests" } }))],
    ["does not know the key", (res) => res.writeHead(400).end(JSON.stringify({ error: { message: "zebra", code: 400 } }))],
    ["sends something that is not JSON", (res) => res.end("<html>zebra")],
    ["leaves out an answer", (res) => res.end(JSON.stringify({ answers: { abuse: { noul: 0.01 } } }))],
    ["refuses for a reason it does not give", (res) => res.end(JSON.stringify({ answers: {}, prompt_feedback: { block_reason: "other" } }))],
    ["drops the connection", (res) => res.destroy()],
  ];
  it.each(failures)("still takes clean messages and blocks abuse when it %s", async (_how, fail) => {
    gemini.reply = (_call, res) => {
      fail(res);
    };
    expect((await say("great zebra shot")).status).toBe(201);
    expect((await say("you bitch")).status).toBe(422);
    expect(await stored()).toBe(1);
    expect(flagged()).toHaveLength(1);
    expect(app.lines.join("")).not.toMatch(/zebra|test-only-key/);
  });

  it.each([
    ["never answers", () => undefined],
    ["starts an answer and stops", (res: ServerResponse) => res.write('{"answers":')],
  ])("gives up after 1.5 s when it %s", async (_how, stall) => {
    gemini.reply = (_call, res) => {
      stall(res);
    };
    const { status, ms } = await say("great shot");
    expect(status).toBe(201);
    expect(ms).toBeGreaterThan(1400);
    expect(ms).toBeLessThan(2500);
    expect(flagged()).toHaveLength(1);
  });

  it("works with no key at all, and says so in the log", async () => {
    await app.close();
    app = await startTestApp(db.pool);
    expect((await say("great shot")).status).toBe(201);
    expect((await say("you bitch")).status).toBe(422);
    expect(flagged()).toHaveLength(1);
  });
});

describe("the daily cap (M6.7)", () => {
  const moderator = (dailyCap: number) =>
    createModerator({ pool: db.pool, decide: createGemini({ apiKey: KEY, baseUrl: gemini.url }), dailyCap, onError: () => undefined });

  it("holds over two instances and a restart", async () => {
    const [one, two] = [moderator(5), moderator(5)];
    const verdicts = await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? one : two)("great shot")));
    expect(verdicts.filter((verdict) => verdict === "clean")).toHaveLength(5);
    expect(verdicts.filter((verdict) => verdict === "unchecked")).toHaveLength(15);
    expect(await moderator(5)("great shot")).toBe("unchecked");
    expect(gemini.calls).toHaveLength(5);
  });

  it("starts again the next day, at midnight in California as Google's own limit does", async () => {
    const check = moderator(1);
    expect(await check("great shot")).toBe("clean");
    const { rows } = await db.pool.query("SELECT calls, day = (now() AT TIME ZONE 'America/Los_Angeles')::date AS today FROM ai_usage");
    expect(rows).toEqual([{ calls: 1, today: true }]);
    expect(await check("great shot")).toBe("unchecked");
    await db.pool.query("UPDATE ai_usage SET day = day - 1");
    expect(await check("great shot")).toBe("clean");
  });
});
