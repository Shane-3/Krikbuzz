import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api.js";
import { fromSnapshot } from "../live/match.js";
import { bowler, snapshotOf } from "../live/test-balls.js";
import { createAsk, offered } from "./ask.js";

const answer = { answer: "Vettath has the most runs, 41 from 28 balls.", from: "the first innings, up to 12.3 overs" };

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("asking", () => {
  it("sends the question, keeps the answer with its match, newest first, and empties the box", async () => {
    const call = vi.fn(() => Promise.resolve(answer));
    const ask = createAsk("demo", call);
    ask.write("Who has the most runs? ");
    await ask.send("Who has the most runs?", 4);
    await ask.send("And now?", 4);
    expect(call).toHaveBeenCalledWith("/matches/demo/ask", { question: "Who has the most runs?" });
    expect(ask.get()).toMatchObject({ draft: "", asking: null, problem: null });
    expect(ask.get().answers).toEqual([
      { id: 2, round: 4, question: "And now?", ...answer },
      { id: 1, round: 4, question: "Who has the most runs?", ...answer },
    ]);
  });

  it("sends the last five questions of this match that had an answer, newest first, so that the next one can add to them", async () => {
    const long = { answer: "a".repeat(600), from: "this match" };
    const replies = [answer, { answer: "I can only answer from this match.", from: null }, long, answer, answer, answer, answer];
    const call = vi.fn<(path: string, body?: unknown) => Promise<unknown>>(() => Promise.resolve(replies.shift() ?? answer));
    const ask = createAsk("demo", call);
    await ask.send("Of the match before", 3);
    for (const question of ["Refused?", "1?", "2?", "3?", "4?", "5?", "and Falcons?"]) await ask.send(question, 4);
    const sent = (n: number) => call.mock.calls.at(n)?.[1];
    expect(sent(1)).toEqual({ question: "Refused?" });
    expect(sent(3)).toEqual({ question: "2?", earlier: [{ question: "1?", answer: "a".repeat(500) }] });
    expect((sent(-1) as { earlier: { question: string }[] }).earlier.map(({ question }) => question)).toEqual(["5?", "4?", "3?", "2?", "1?"]);
    await ask.send("6?", 4);
    expect((sent(-1) as { earlier: { question: string }[] }).earlier).toHaveLength(5);
  });

  it("shows the question while it waits, and sends no other one meanwhile", async () => {
    let done: (value: unknown) => void = () => undefined;
    const call = vi.fn(() => new Promise((resolve) => (done = resolve)));
    const ask = createAsk("demo", call);
    const first = ask.send("One?", 1);
    expect(ask.get().asking).toBe("One?");
    await ask.send("Two?", 1);
    expect(call).toHaveBeenCalledTimes(1);
    done(answer);
    await first;
    expect(ask.get().asking).toBeNull();
  });

  it("leaves what a fan writes meanwhile in the box", async () => {
    const ask = createAsk("demo", () => Promise.resolve(answer));
    ask.write("my own question");
    await ask.send("Who has the most runs?", 1);
    expect(ask.get().draft).toBe("my own question");
  });

  it("keeps the question in the box when it fails, says why, and counts down a wait", async () => {
    const ask = createAsk("demo", () => Promise.reject(new ApiError(429, "rate_limited", "Too many questions.", 2)));
    await ask.send("Who has the most runs?", 1);
    expect(ask.get()).toMatchObject({ draft: "Who has the most runs?", problem: "You can ask again in 2 seconds.", waitS: 2, answers: [] });
    vi.advanceTimersByTime(1000);
    expect(ask.get().problem).toBe("You can ask again in 1 second.");
    vi.advanceTimersByTime(1000);
    expect(ask.get()).toMatchObject({ problem: null, waitS: 0 });
  });

  it("does not grow without end, and forgets everything when the fan signs out", async () => {
    const ask = createAsk("demo", () => Promise.resolve(answer));
    for (let i = 0; i < 25; i++) await ask.send("Who has the most runs?", 1);
    expect(ask.get().answers).toHaveLength(20);
    ask.forget();
    expect(ask.get()).toMatchObject({ answers: [], draft: "" });
  });
});

describe("the questions that are offered", () => {
  it("fit the innings and name a batter of the side that is in", () => {
    const bowl = bowler();
    const first = [bowl(6), ...Array.from({ length: 10 }, () => bowl("W"))];
    expect(offered(fromSnapshot(snapshotOf(first.slice(0, 3))))).toEqual(["Who has the most runs?", "What is the partnership now?", "How is A doing?"]);
    const chase = fromSnapshot(snapshotOf([...first, bowl(1)]));
    expect(offered(chase).slice(0, 2)).toEqual(["Who has the most runs?", "How many runs are needed to win?"]);
    expect(offered(chase)[2]).toMatch(/^How is \w+ doing\?$/);
  });

  it("do not change while the same innings goes on, so none moves under a finger", () => {
    const bowl = bowler();
    const balls = [bowl(1), bowl("W"), bowl(4), bowl(3)];
    const all = balls.map((_, i) => offered(fromSnapshot(snapshotOf(balls.slice(0, i + 1)))).join());
    expect(new Set(all).size).toBe(1);
  });

  it("are there before the match has loaded", () => {
    expect(offered(null)).toEqual(["Who has the most runs?", "Who has the most wickets?", "What happened in the last over?"]);
  });
});
