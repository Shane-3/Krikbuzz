import type { BallMessage, MatchEvent, SummaryMessage } from "@krikbuzz/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createWriter } from "../../server/src/ai/gemini.js";
import { createSummarizer, currentSummaries, type SummarizerOptions } from "../../server/src/ai/summary.js";
import { MIGRATIONS_DIR, migrate } from "../../server/src/db/migrate.js";
import { bowlNext } from "../../server/src/match/next-ball.js";
import { bowlBalls } from "./helpers/bowl-balls.js";
import { startFakeGemini, writing, type FakeGemini } from "./helpers/gemini.js";
import { createTestDb, type TestDb } from "./helpers/test-db.js";
import { waitFor } from "./helpers/wait.js";

let db: TestDb;
let gemini: FakeGemini;
let told: SummaryMessage[];
let errors: unknown[];

/** What the AI gets is a list of sentences with slots, so an honest one can answer with the same slots in other words. */
const sentences = (input: string) => (JSON.parse(input) as { sentence: string }[]).map(({ sentence }) => sentence);
const honest = writing((input) => sentences(input).map((line) => `What a day, ${line}`).join("\n"));

beforeEach(async () => {
  db = await createTestDb();
  await migrate(db.pool, MIGRATIONS_DIR);
  gemini = await startFakeGemini();
  gemini.reply = honest;
  told = [];
  errors = [];
});
afterEach(async () => {
  await gemini.close();
  await db.close();
});

function summarizer(options: Partial<SummarizerOptions> = {}) {
  return createSummarizer({
    pool: db.pool,
    write: createWriter({ apiKey: "test-key", baseUrl: gemini.url, timeoutMs: 300, maxTokens: 300 }),
    watched: () => Promise.resolve(true),
    dailyCap: 1_000,
    tell: (event: MatchEvent) => {
      if (event.type === "summary") told.push(event);
      return Promise.resolve();
    },
    onError: (error) => errors.push(error),
    ...options,
  });
}

/** One whole match, and the last ball of each innings. */
async function wholeMatch(): Promise<[BallMessage, BallMessage]> {
  const balls = await bowlBalls(db.pool, 260);
  const last = (innings: 1 | 2) => balls.filter((ball) => ball.round === 1 && ball.innings === innings).at(-1);
  const [first, second] = [last(1), last(2)];
  if (first === undefined || second === undefined || balls.at(-1)?.round !== 2) throw new Error("the match is not whole");
  return [first, second];
}
const numbersOf = ({ summary, highlights }: SummaryMessage) => [summary, ...highlights].map((text) => text.match(/\d+(\.\d+)?/g));

describe("the summary of an innings (G2)", () => {
  it("comes once an innings has ended, with exactly three highlights", async () => {
    const [first, second] = await wholeMatch();
    const { onInningsEnd } = summarizer({ write: null });
    await onInningsEnd(first);
    await onInningsEnd(second);
    expect(told).toMatchObject([
      { type: "summary", matchId: "demo", ballSeq: first.seq, round: 1, innings: 1, source: "template" },
      { type: "summary", matchId: "demo", ballSeq: second.seq, round: 1, innings: 2, source: "template" },
    ]);
    for (const { highlights } of told) expect(highlights).toHaveLength(3);
    const { rows } = await db.pool.query<{ result: string }>("SELECT result FROM rounds WHERE round = 1");
    expect(told[0]?.summary).toBe(`Mariners made ${String(first.score.runs)} for ${String(first.score.wickets)} in 20 overs. Falcons need ${String(first.score.runs + 1)} runs to win.`);
    expect(told[1]?.summary).toContain(rows[0]?.result);
    expect(told[0]).not.toHaveProperty("seq");
    expect(await currentSummaries(db.pool, "demo")).toEqual(told);
  });

  it("is worded by the AI, with the same figures as those of code", async () => {
    const [first] = await wholeMatch();
    await summarizer().onInningsEnd(first);
    await db.pool.query("DELETE FROM innings_summaries");
    await summarizer({ write: null }).onInningsEnd(first);
    const [worded, plain] = told;
    if (worded === undefined || plain === undefined) throw new Error("two summaries expected");
    expect([worded.source, plain.source]).toEqual(["live", "template"]);
    expect(worded.summary).toBe(plain.summary);
    for (const highlight of worded.highlights) expect(highlight).toMatch(/^What a day, /);
    expect(numbersOf(worded)).toEqual(numbersOf(plain));
    expect(gemini.calls).toHaveLength(1);
    expect(gemini.calls[0]?.body).toMatchObject({ model: "gemini-3.5-flash-lite", store: false });
  });

  it.each([
    ["one line is not true to its facts", writing((input) => sentences(input).map((line, i) => (i === 2 ? `${line} He has 100 wickets.` : line)).join("\n"))],
    ["there are four highlights", writing((input) => [...sentences(input).map((line) => `Well, ${line}`), "What a match."].join("\n"))],
    ["there are two highlights", writing((input) => sentences(input).slice(0, 2).map((line) => `What a day, ${line}`).join("\n"))],
    ["two lines have changed places", writing((input) => sentences(input).toReversed().join("\n"))],
    ["nothing was reworded, because an AI then worded nothing", writing((input) => sentences(input).join("\n"))],
    ["the text was cut short", writing("What a", "incomplete")],
    ["the text is empty", writing("")],
    ["it is an error", (_call, res) => res.writeHead(429).end("{}")],
    ["it never comes", () => undefined],
  ] satisfies [string, FakeGemini["reply"]][])("is the plain one of code if, in the answer of the AI, %s", async (_what, reply) => {
    gemini.reply = reply;
    const [first] = await wholeMatch();
    await summarizer().onInningsEnd(first);
    expect(gemini.calls).toHaveLength(1);
    expect(told).toMatchObject([{ source: "template", highlights: [expect.any(String), expect.any(String), expect.any(String)] }]);
    expect(told[0]?.summary).toMatch(/^Mariners made/);
  });

  it.each([
    ["nobody is watching", { watched: () => Promise.resolve(false) }],
    ["there is no key", { write: null }],
    ["the cap is 0", { dailyCap: 0 }],
  ] satisfies [string, Partial<SummarizerOptions>][])("does not cost a call when %s", async (_what, options) => {
    const [first] = await wholeMatch();
    await summarizer(options).onInningsEnd(first);
    expect(gemini.calls).toHaveLength(0);
    expect(told).toHaveLength(1);
  });

  it("has a daily cap of its own (M6.7)", async () => {
    const [first, second] = await wholeMatch();
    await summarizer({ dailyCap: 1 }).onInningsEnd(first);
    await summarizer({ dailyCap: 1 }).onInningsEnd(second);
    expect(told.map(({ source }) => source)).toEqual(["live", "template"]);
    expect((await db.pool.query("SELECT purpose, calls FROM ai_usage")).rows).toEqual([{ purpose: "summary", calls: 1 }]);
  });

  it("is never told twice, although two instances may try", async () => {
    const [first] = await wholeMatch();
    await Promise.all([summarizer().onInningsEnd(first), summarizer().onInningsEnd(first)]);
    expect(told).toHaveLength(1);
  });

  it("is made up for later, if the app stopped after the last ball, but never for an innings in play", async () => {
    const [first, second] = await wholeMatch();
    const { fillGaps } = summarizer();
    await fillGaps("demo");
    // The balls are only a moment old: another instance may be asking the AI now.
    expect(told).toEqual([]);
    await db.pool.query("UPDATE balls SET created_at = now() - interval '1 minute'");
    await fillGaps("demo");
    await fillGaps("demo");
    expect(told.map(({ ballSeq, source }) => ({ ballSeq, source }))).toEqual([first, second].map(({ seq }) => ({ ballSeq: seq, source: "template" })));
    expect(gemini.calls).toHaveLength(0);
  });

  it("is null for an unknown match", async () => {
    expect(await currentSummaries(db.pool, "nowhere")).toBeNull();
  });
});

describe("the end of an innings", () => {
  it("is reported once for each innings, with its last ball, after that ball is sent", async () => {
    const sent: BallMessage[] = [];
    const ends: { ball: BallMessage; sentBefore: number }[] = [];
    // Twenty wickets are a whole match, and the ball after them starts the next.
    for (let i = 0; i < 21; i++) {
      const options = { pool: db.pool, matchId: "demo", publish: (ball: BallMessage) => void sent.push(ball), onInningsEnd: (ball: BallMessage) => Promise.resolve(void ends.push({ ball, sentBefore: sent.length })), onError: (error: unknown) => errors.push(error) };
      await bowlNext(options, null, Math.random, i < 20 ? "wicket" : "1");
    }
    await waitFor("both ends", () => ends.length >= 2);
    expect(ends).toEqual([10, 20].map((n) => ({ ball: sent[n - 1], sentBefore: n })));
    expect(errors).toEqual([]);
  });
});
