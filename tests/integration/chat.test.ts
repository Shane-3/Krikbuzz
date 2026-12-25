import type { ChatMessage } from "@krikbuzz/shared";
import type { Redis } from "ioredis";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { createSender } from "../../server/src/live/bus.js";
import { startTestApp, type TestApp } from "./helpers/app.js";
import { connectFan } from "./helpers/fan.js";
import { newFan, type TestFan } from "./helpers/fans.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

interface Answer {
  status: number;
  retryAfter: string | null;
  body: { message?: ChatMessage; error?: { code: string; message: string } };
}

let db: TestDb;
let app: TestApp;
let asha: TestFan;

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  app = await startTestApp(db.pool);
  asha = await newFan(db.pool, "Asha");
});
afterEach(async () => {
  await app.close();
  await db.close();
});

async function say(fan: TestFan | null, body: unknown, matchId = "demo", url = app.url): Promise<Answer> {
  const response = await fetch(`${url}/api/matches/${matchId}/chat`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(fan === null ? {} : { authorization: `Bearer ${fan.token}` }) },
    body: JSON.stringify(body),
  });
  return { status: response.status, retryAfter: response.headers.get("retry-after"), body: (await response.json()) as Answer["body"] };
}

async function recent(matchId = "demo"): Promise<{ status: number; body: { messages?: ChatMessage[] } }> {
  const response = await fetch(`${app.url}/api/matches/${matchId}/chat`);
  return { status: response.status, body: (await response.json()) as { messages?: ChatMessage[] } };
}

async function storedTexts(): Promise<string[]> {
  return (await db.pool.query<{ text: string }>("SELECT text FROM chat_messages ORDER BY id")).rows.map((row) => row.text);
}

describe("POST /api/matches/:id/chat", () => {
  it("answers with the message, sends it to every fan of the match, and keeps it (M5.1)", async () => {
    const fans = [connectFan(app.url, "?matchId=demo&since=0"), connectFan(app.url, "?matchId=demo&since=0")];
    await waitFor("both hellos", () => fans.every((fan) => fan.messages.length === 1));

    const { status, body } = await say(asha, { text: "What a catch!" });
    expect(status).toBe(201);
    const message = body.message;
    expect(message).toEqual({
      type: "chat",
      id: expect.any(Number) as number,
      matchId: "demo",
      userId: asha.id,
      name: "Asha",
      text: "What a catch!",
      ts: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/) as string,
    });
    await waitFor("both fans to have it", () => fans.every((fan) => fan.messages.length === 2));
    for (const fan of fans) expect(fan.messages[1]).toEqual(message);
    expect(await recent()).toEqual({ status: 200, body: { messages: [message] } });
  });

  it("needs a login", async () => {
    const { status, body } = await say(null, { text: "hello" });
    expect([status, body.error?.code]).toEqual([401, "unauthorized"]);
    expect(await storedTexts()).toEqual([]);
  });

  it.each([
    ["no text", {}],
    ["a number", { text: 5 }],
    ["an empty text", { text: "" }],
    ["only spaces and lines", { text: " \n\t " }],
    ["only invisible characters", { text: "\u200b\u200d\u2060" }],
    ["281 characters", { text: "a".repeat(281) }],
    ["a character that cannot be stored", { text: "a\u0000b" }],
  ])("refuses %s with 400", async (_what, body) => {
    const answer = await say(asha, body);
    expect([answer.status, answer.body.error?.code]).toEqual([400, "invalid"]);
    expect(await storedTexts()).toEqual([]);
  });

  it("counts an emoji as one character, and puts the text on one line", async () => {
    expect((await say(asha, { text: "🏏".repeat(280) })).status).toBe(201);
    expect((await say(asha, { text: "  six\n\n\tmore  " })).body.message?.text).toBe("six more");
    // These joiners change the letters around them, so they are not spaces to clean away.
    expect((await say(asha, { text: "क्‍ष நன்றி 👨‍👩‍👧" })).body.message?.text).toBe("क्‍ष நன்றி 👨‍👩‍👧");
  });

  it("answers 404 for a match that does not exist", async () => {
    expect((await say(asha, { text: "hello" }, "no-such-match")).status).toBe(404);
    expect((await recent("no-such-match")).status).toBe(404);
  });

  it("never writes the text to the log", async () => {
    await say(asha, { text: "zebra crossing" });
    await say(asha, { text: `zebra ${"a".repeat(300)}` });
    expect(app.lines.length).toBeGreaterThan(0);
    expect(app.lines.join("")).not.toContain("zebra");
  });
});

describe("the limit of 5 messages in 10 s (M5.2)", () => {
  it("refuses the sixth with 429 and Retry-After, and does not limit another fan", async () => {
    for (let i = 1; i <= 5; i++) expect((await say(asha, { text: `message ${String(i)}` })).status).toBe(201);
    const { status, retryAfter, body } = await say(asha, { text: "message 6" });
    expect([status, body.error?.code]).toEqual([429, "rate_limited"]);
    expect(Number(retryAfter)).toBeGreaterThanOrEqual(1);
    expect(Number(retryAfter)).toBeLessThanOrEqual(10);
    expect((await say(await newFan(db.pool, "Ravi"), { text: "hello" })).status).toBe(201);
    expect(await storedTexts()).toEqual([1, 2, 3, 4, 5].map((i) => `message ${String(i)}`).concat("hello"));
  });

  it("lets exactly 5 of 20 sent at once through", async () => {
    const answers = await Promise.all(Array.from({ length: 20 }, () => say(asha, { text: "again" })));
    expect(answers.filter((a) => a.status === 201)).toHaveLength(5);
    expect(answers.filter((a) => a.status === 429)).toHaveLength(15);
    expect(await storedTexts()).toHaveLength(5);
  });

  it("does not count a message that is not valid", async () => {
    for (let i = 0; i < 6; i++) await say(asha, { text: "" });
    expect((await say(asha, { text: "now a real one" })).status).toBe(201);
  });
});

describe("abuse (M5.3)", () => {
  it("is refused with 422, and is neither stored, sent nor logged", async () => {
    const fan = connectFan(app.url, "?matchId=demo&since=0");
    await waitFor("the hello", () => fan.messages.length === 1);

    const { status, body } = await say(asha, { text: "you b1tch" });
    expect([status, body.error?.code]).toEqual([422, "blocked"]);
    expect(body.error?.message).toBe("This was not sent because it reads as abuse. Edit it and try again.");
    // A clean one after it, so that the abuse would have arrived first if it had been sent.
    await say(asha, { text: "sorry, great shot" });
    await waitFor("the clean message", () => fan.messages.length === 2);
    expect(fan.messages[1]).toMatchObject({ text: "sorry, great shot" });
    expect(await storedTexts()).toEqual(["sorry, great shot"]);
    expect(app.lines.join("")).not.toContain("b1tch");
  });

  it("counts towards the limit (M5.2)", async () => {
    for (let i = 0; i < 5; i++) expect((await say(asha, { text: "you b1tch" })).status).toBe(422);
    expect((await say(asha, { text: "a clean one" })).status).toBe(429);
  });
});

describe("GET /api/matches/:id/chat", () => {
  it("gives the last 50 messages of the match, oldest first, without a login", async () => {
    await db.pool.query("INSERT INTO matches (id, home, away, status) VALUES ('other', 'A', 'B', 'live')");
    await db.pool.query(
      `INSERT INTO chat_messages (match_id, user_id, text)
       SELECT CASE WHEN n <= 60 THEN 'demo' ELSE 'other' END, $1, 'message ' || n FROM generate_series(1, 65) n ORDER BY n`,
      [asha.id],
    );
    const { status, body } = await recent();
    expect(status).toBe(200);
    expect(body.messages?.map((m) => m.text)).toEqual(Array.from({ length: 50 }, (_, i) => `message ${String(i + 11)}`));
  });
});

describe("when Redis fails", () => {
  it("still stores the message and answers 201, and the error in the log does not hold the text", async () => {
    // An error from ioredis carries the command it failed on, and so the text.
    const command = { name: "publish", args: ["events:demo", "zebra crossing"] };
    const redis = { publish: () => Promise.reject(Object.assign(new Error("OOM command not allowed"), { command })) } as unknown as Redis;
    const faulty = await startTestApp(db.pool, { tell: createSender(redis, "demo").tell });
    try {
      expect((await say(asha, { text: "zebra crossing" }, "demo", faulty.url)).status).toBe(201);
      expect(await storedTexts()).toEqual(["zebra crossing"]);
      await waitFor("the error to be logged", () => faulty.lines.some((line) => line.includes("OOM command not allowed")));
      expect(faulty.lines.join("")).not.toContain("zebra");
    } finally {
      await faulty.close();
    }
  });
});
