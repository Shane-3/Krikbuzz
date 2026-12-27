/**
 * The API contract (docs/REQUIREMENTS.md section 1), seen from outside: every path, field name and status code.
 *
 *   npm run test:contract                        starts the app itself
 *   BASE_URL=https://... npm run test:contract   against a running one
 *
 * Against a running one it leaves an account "Contract test" with one prediction and one chat message,
 * and bowls one ball with the public admin login.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";
import { connectFan, type Fan } from "../integration/helpers/fan.js";
import { waitFor } from "../integration/helpers/wait.js";
import * as shapes from "./shapes.js";
import { call, openTarget, type Reply, type Target } from "./target.js";

const DEMO = "/api/matches/demo";
const NOWHERE = "/api/matches/no-such-match";
const newAccount = { email: `contract-${randomUUID()}@example.com`, password: "only-for-this-test", name: "Contract test" };

let target: Target;
let fan: string;
let admin: string;

const get = (path: string, token?: string) => call(target.url, path, { token });
const post = (path: string, body: unknown, token?: string) => call(target.url, path, { token, body });

/** The body, if the status and every field are as the contract says. */
function good<T>(reply: Reply, status: number, shape: z.ZodType<T>): T {
  expect({ status: reply.status, body: reply.status === status ? "" : reply.body }).toEqual({ status, body: "" });
  return shape.parse(reply.body);
}

/** Every failure has the same shape, and a code that a client can act on. */
function fails(reply: Reply, status: number, code: string): void {
  const { error } = good(reply, status, shapes.Failure);
  expect(error.code).toBe(code);
}

async function lastSeq(): Promise<number> {
  const { matches } = good(await get("/api/matches"), 200, shapes.Matches);
  return matches.find(({ id }) => id === "demo")?.lastSeq ?? -1;
}

beforeAll(async () => {
  target = await openTarget();
  fan = good(await post("/api/auth/signup", newAccount), 201, shapes.SignedIn).token;
  admin = good(await post("/api/auth/login", target.admin), 200, shapes.SignedIn).token;
  // Something to look at: a whole over and more, and six wickets, so that the innings can end below. An admin can bowl 30 balls a minute, and the tests need 17.
  if (!target.live) for (const outcome of ["wicket", "1"]) good(await post(`${DEMO}/simulate`, { count: 6, outcome }, admin), 200, shapes.BowledBalls);
}, 60_000);
afterAll(async () => {
  await target.close();
});

describe("accounts", () => {
  it("GET /api/health", async () => {
    const reply = await get("/api/health");
    expect([reply.status, reply.body]).toEqual([200, { status: "ok" }]);
  });

  it("POST /api/auth/signup: 201 is tested by every run; 400 and 409", async () => {
    fails(await post("/api/auth/signup", { ...newAccount, email: "not an email" }), 400, "invalid");
    fails(await post("/api/auth/signup", { ...newAccount, email: `x${newAccount.email}`, role: "admin" }), 400, "invalid");
    fails(await post("/api/auth/signup", newAccount), 409, "email_taken");
  });

  it("POST /api/auth/login: 200 and 401", async () => {
    const { user } = good(await post("/api/auth/login", { email: newAccount.email, password: newAccount.password }), 200, shapes.SignedIn);
    expect(user).toMatchObject({ email: newAccount.email, name: newAccount.name, role: "fan" });
    fails(await post("/api/auth/login", { email: newAccount.email, password: "a wrong password" }), 401, "invalid_credentials");
  });

  it("GET /api/me: 200 and 401", async () => {
    expect(good(await get("/api/me", fan), 200, shapes.Me).user.email).toBe(newAccount.email);
    fails(await get("/api/me", "not.a.token"), 401, "unauthorized");
  });
});

describe("the match", () => {
  it("GET /api/matches always includes demo", async () => {
    expect(good(await get("/api/matches"), 200, shapes.Matches).matches.map(({ id }) => id)).toContain("demo");
  });

  it("GET /api/matches/:id gives the balls of the round in play", async () => {
    const { match, balls } = good(await get(DEMO), 200, shapes.Snapshot);
    for (const ball of balls) expect(ball.round).toBe(match.round);
    fails(await get(NOWHERE), 404, "not_found");
  });

  it("GET /api/matches/:id/balls?since= gives every ball after it, seq rising by exactly 1", async () => {
    const since = (await lastSeq()) - 12;
    const { balls, truncated } = good(await get(`${DEMO}/balls?since=${String(since)}`), 200, shapes.Balls);
    expect(balls.length).toBeGreaterThanOrEqual(12);
    expect(balls.map(({ seq }) => seq)).toEqual(balls.map((_, i) => since + 1 + i));
    expect(truncated).toBeUndefined();
    expect(good(await get(`${DEMO}/balls?since=${String(since + 1_000_000)}`), 200, shapes.Balls).balls).toEqual([]);
    for (const wrong of ["abc", "-1", "1.5"]) fails(await get(`${DEMO}/balls?since=${wrong}`), 400, "invalid");
    fails(await get(`${NOWHERE}/balls`), 404, "not_found");
  });

  it("GET /api/matches/:id/leaderboard, for all rounds and for this one", async () => {
    for (const query of ["", "?round=current"]) {
      const { leaderboard } = good(await get(`${DEMO}/leaderboard${query}`), 200, shapes.Leaderboard);
      expect(leaderboard.map(({ points }) => points)).toEqual(leaderboard.map(({ points }) => points).sort((a, b) => b - a));
    }
    fails(await get(`${NOWHERE}/leaderboard`), 404, "not_found");
  });

  it("GET /api/matches/:id/commentary", async () => {
    good(await get(`${DEMO}/commentary`), 200, shapes.CommentaryList);
    fails(await get(`${NOWHERE}/commentary`), 404, "not_found");
  });

  it("POST /api/matches/:id/push turns notifications on and off, for the address of a push service only", async () => {
    good(await get("/api/push/key"), 200, shapes.PushKey);
    good(await get(`${DEMO}/wicket`), 200, shapes.Wicket);
    fails(await get(`${NOWHERE}/wicket`), 404, "not_found");
    const endpoint = "https://fcm.googleapis.com/fcm/send/contract-test";
    expect(good(await post(`${DEMO}/push`, { endpoint, on: true }), 200, shapes.Pushed).seconds).toBeGreaterThan(0);
    expect(good(await post(`${DEMO}/push`, { endpoint, on: false }), 200, shapes.Pushed).round).toBeNull();
    fails(await post(`${DEMO}/push`, { endpoint: "https://example.com/x", on: true }), 400, "invalid");
    fails(await post(`${NOWHERE}/push`, { endpoint, on: true }), 404, "not_found");
  });

  it("GET /api/matches/:id/scorecard gives the match in play and the last one", async () => {
    const { match } = good(await get(DEMO), 200, shapes.Snapshot);
    const { scorecard, last } = good(await get(`${DEMO}/scorecard`), 200, shapes.Scorecards);
    // On the live link a match can end between the two requests.
    expect([match.round, match.round + 1]).toContain(scorecard.round);
    if (last !== null) expect([last.round, last.innings.length, last.result === null]).toEqual([scorecard.round - 1, 2, false]);
    fails(await get(`${NOWHERE}/scorecard`), 404, "not_found");
  });
});

describe("predictions", () => {
  /** Over 20 of the chase can be predicted until it starts. Waits while it is being bowled, and until the match has a ball. */
  async function duringTheMatch(): Promise<void> {
    await waitFor(
      "a moment when over 1 has started and over 20 of the chase has not",
      async () => {
        const last = good(await get(DEMO), 200, shapes.Snapshot).balls.at(-1);
        // One over of margin, so that it does not start in between.
        return last !== undefined && !(last.innings === 2 && last.over >= 18);
      },
      60_000,
    );
  }

  it("POST /api/matches/:id/predictions: 201, then 409 already_predicted, 409 locked, 400, 401 and 404", { timeout: 90_000 }, async () => {
    await duringTheMatch();
    const pick = { innings: 2, over: 19, bucket: "6-10" };
    const { prediction } = good(await post(`${DEMO}/predictions`, pick, fan), 201, shapes.Predicted);
    expect(prediction).toMatchObject({ ...pick, matchId: "demo", status: "open", points: 0 });
    fails(await post(`${DEMO}/predictions`, { ...pick, bucket: "11+" }, fan), 409, "already_predicted");
    fails(await post(`${DEMO}/predictions`, { ...pick, innings: 1, over: 0 }, fan), 409, "locked");
    for (const wrong of [{ bucket: "7" }, { over: 20 }, { innings: 3 }]) fails(await post(`${DEMO}/predictions`, { ...pick, ...wrong }, fan), 400, "invalid");
    fails(await post(`${DEMO}/predictions`, pick), 401, "unauthorized");
    fails(await post(`${NOWHERE}/predictions`, pick, fan), 404, "not_found");

    expect(good(await get(`${DEMO}/predictions/me`, fan), 200, shapes.Predictions).predictions).toEqual([prediction]);
    fails(await get(`${DEMO}/predictions/me`), 401, "unauthorized");
  });
});

describe("chat", () => {
  it("POST /api/matches/:id/chat: 201, 422 blocked, 429 rate_limited, 400 and 401; what is blocked is not stored (M5.3)", async () => {
    fails(await post(`${DEMO}/chat`, { text: " " }, fan), 400, "invalid");
    fails(await post(`${DEMO}/chat`, { text: "a".repeat(281) }, fan), 400, "invalid");
    fails(await post(`${DEMO}/chat`, { text: "hello" }), 401, "unauthorized");
    const { message } = good(await post(`${DEMO}/chat`, { text: "Good match so far" }, fan), 201, shapes.Said);
    expect(message).toMatchObject({ matchId: "demo", name: newAccount.name, text: "Good match so far" });
    // Blocked messages count towards the limit of 5, so the limit can be reached without filling the chat.
    for (let i = 0; i < 4; i++) fails(await post(`${DEMO}/chat`, { text: "you b1tch" }, fan), 422, "blocked");
    const tooMany = await post(`${DEMO}/chat`, { text: "once more" }, fan);
    fails(tooMany, 429, "rate_limited");
    expect(Number(tooMany.headers.get("retry-after"))).toBeGreaterThan(0);

    const { messages } = good(await get(`${DEMO}/chat`), 200, shapes.Chat);
    expect(messages.filter(({ userId }) => userId === message.userId)).toEqual([message]);
    fails(await get(`${NOWHERE}/chat`), 404, "not_found");
  });
});

describe("Ask", () => {
  it("POST /api/matches/:id/ask: 200, 400, 401, 404, and 429 after 10 in a minute", async () => {
    fails(await post(`${DEMO}/ask`, { question: "" }, fan), 400, "invalid");
    fails(await post(`${DEMO}/ask`, { question: "Who has the most runs?" }), 401, "unauthorized");
    // Rules know this question, so no run spends the daily limit of the AI.
    const { answer, from } = good(await post(`${DEMO}/ask`, { question: "What is the score?" }, fan), 200, shapes.Answer);
    expect(answer).toMatch(/\d+/);
    expect(from).not.toBeNull();
    const next = good(await post(`${DEMO}/ask`, { question: "and in the first innings?", earlier: [{ question: "What is the score?", answer }] }, fan), 200, shapes.Answer);
    expect(next.from).toContain("first innings");
    fails(await post(`${NOWHERE}/ask`, { question: "What is the score?" }, fan), 404, "not_found");
    const more = await Promise.all(Array.from({ length: 8 }, () => post(`${DEMO}/ask`, { question: "What is the score?" }, fan)));
    const refused = more.filter(({ status }) => status === 429);
    expect(refused).toHaveLength(1);
    for (const reply of refused) fails(reply, 429, "rate_limited");
  });
});

describe("the admin", () => {
  it("POST /api/matches/:id/simulate: 200, 400, 401, 403 and 404", async () => {
    const { balls } = good(await post(`${DEMO}/simulate`, { outcome: "1" }, admin), 200, shapes.BowledBalls);
    expect(balls.map(({ runs }) => runs)).toEqual([{ bat: 1, extras: 0, total: 1 }]);
    fails(await post(`${DEMO}/simulate`, { count: 7 }, admin), 400, "invalid");
    fails(await post(`${DEMO}/simulate`, { outcome: "nine" }, admin), 400, "invalid");
    fails(await post(`${DEMO}/simulate`, {}), 401, "unauthorized");
    fails(await post(`${DEMO}/simulate`, {}, fan), 403, "forbidden");
    fails(await post(`${NOWHERE}/simulate`, {}, admin), 404, "not_found");
  });
});

describe("errors that no route decides", () => {
  it("have the same shape: an unknown address, broken JSON and a body over 10 KB", async () => {
    fails(await get("/api/nothing-here"), 404, "not_found");
    fails(await call(target.url, "/api/auth/login", { raw: "{" }), 400, "invalid_json");
    fails(await post("/api/auth/login", { email: "a".repeat(11_000) }), 413, "too_large");
  });
});

describe("WS /ws", () => {
  const open: Fan[] = [];
  const connect = (query: string) => {
    const socket = connectFan(target.url, query);
    open.push(socket);
    return socket;
  };
  afterAll(async () => {
    await Promise.all(open.filter((socket) => socket.closeCode() === null).map((socket) => socket.close()));
  });

  it("sends hello, the missed balls in order, then a whole over live, and nothing outside the contract", { timeout: 60_000 }, async () => {
    const since = (await lastSeq()) - 6;
    const socket = connect(`?matchId=demo&since=${String(since)}`);
    await waitFor("the replay", () => socket.balls().length >= 6);
    if (!target.live) for (let i = 0; i < 2; i++) good(await post(`${DEMO}/simulate`, { count: 6, outcome: "1" }, admin), 200, shapes.BowledBalls);
    const has = (type: string) => socket.messages.some((message) => message.type === type);
    // An over is 6 balls of 2.5 s, or more with extras.
    await waitFor("the end of an over", () => has("prediction_result") && has("leaderboard") && has("commentary"), 40_000);

    const messages = socket.messages.map((message) => shapes.Message.parse(message));
    expect(messages[0]).toMatchObject({ type: "hello", matchId: "demo" });
    const seqs = socket.balls().map(({ seq }) => seq);
    expect(seqs).toEqual(seqs.map((_, i) => since + 1 + i));
    // The same objects as over REST.
    const { balls } = good(await get(`${DEMO}/balls?since=${String(since)}`), 200, shapes.Balls);
    expect(socket.balls().slice(0, 6)).toEqual(balls.slice(0, 6));
  });

  it("closes with 4404 for an unknown match, and 4400 for a since that is not a number", async () => {
    const unknown = connect("?matchId=no-such-match&since=0");
    const wrong = connect("?matchId=demo&since=abc");
    await waitFor("both to close", () => unknown.closeCode() !== null && wrong.closeCode() !== null);
    expect([unknown.closeCode(), wrong.closeCode()]).toEqual([4404, 4400]);
  });

  it("sends a summary when an innings ends, and GET /api/matches/:id/summaries then has the same one (G2)", async ({ skip }) => {
    fails(await get(`${NOWHERE}/summaries`), 404, "not_found");
    const { summaries } = good(await get(`${DEMO}/summaries`), 200, shapes.Summaries);
    expect(summaries.map(({ round, innings }) => round * 2 + innings)).toEqual(summaries.map(({ round, innings }) => round * 2 + innings).toSorted((a, b) => a - b));
    skip(target.live, "an innings of the live match takes five minutes");
    const socket = connect(`?matchId=demo&since=${String(await lastSeq())}`);
    await waitFor("hello", () => socket.messages.length > 0);
    good(await post(`${DEMO}/simulate`, { count: 4, outcome: "wicket" }, admin), 200, shapes.BowledBalls);
    const sent = () => socket.messages.find((message) => message.type === "summary");
    await waitFor("the summary", () => sent() !== undefined);
    expect(shapes.Message.parse(sent())).toMatchObject({ ballSeq: socket.balls().at(-1)?.seq, innings: 1 });
    expect(good(await get(`${DEMO}/summaries`), 200, shapes.Summaries)).toEqual({ summaries: [sent()] });
  });
});
