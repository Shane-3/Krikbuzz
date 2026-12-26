import type { ChatMessage } from "@krikbuzz/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api.js";
import { fromSnapshot } from "../live/match.js";
import { bowler, snapshotOf } from "../live/test-balls.js";
import { createChat, whenSent } from "./chat.js";

const message = (id: number, ts = "2026-12-26T10:00:00.000Z"): ChatMessage => ({ type: "chat", id, matchId: "demo", userId: "u1", name: "Meera", text: `m${String(id)}`, ts });
const ids = (chat: ReturnType<typeof createChat>) => chat.get().messages.map(({ id }) => id);
/** Answers the calls in turn. */
const answers = (...list: unknown[]) => vi.fn(() => (list[0] instanceof Error ? Promise.reject(list.shift() as Error) : Promise.resolve(list.shift())));

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("the messages", () => {
  it("load newest first", async () => {
    const chat = createChat("demo", answers({ messages: [message(1), message(2)] }));
    expect(chat.get().status).toBe("loading");
    await chat.load();
    expect(chat.get().status).toBe("ready");
    expect(ids(chat)).toEqual([2, 1]);
  });

  it("are shown once and in order, however they arrive", async () => {
    const chat = createChat("demo", answers({ messages: [message(1), message(3)] }));
    chat.receive(message(4));
    await chat.load();
    chat.receive(message(2));
    chat.receive(message(4));
    expect(ids(chat)).toEqual([4, 3, 2, 1]);
  });

  it("include what was missed while the network was away", async () => {
    const chat = createChat("demo", answers({ messages: [message(1)] }, { messages: [message(1), message(2)] }));
    await chat.load();
    await chat.load();
    expect(ids(chat)).toEqual([2, 1]);
  });

  it("do not grow without end while a page stays open", () => {
    const chat = createChat("demo", answers());
    for (let id = 1; id <= 250; id++) chat.receive(message(id));
    expect(ids(chat)).toHaveLength(200);
    expect(ids(chat)[0]).toBe(250);
  });

  it("say when they did not load, but not once there are some", async () => {
    const chat = createChat("demo", answers(new ApiError(0, "no_connection", "No connection."), { messages: [message(1)] }, new ApiError(0, "no_connection", "No connection.")));
    await chat.load();
    expect(chat.get().status).toBe("failed");
    await chat.load();
    await chat.load();
    expect(chat.get().status).toBe("ready");
    expect(ids(chat)).toEqual([1]);
  });
});

describe("sending", () => {
  it("shows the stored message at once, and not again when it comes back live", async () => {
    const call = answers({ message: message(7) });
    const chat = createChat("demo", call);
    expect(await chat.send("m7")).toBe(true);
    expect(call).toHaveBeenCalledWith("/matches/demo/chat", { text: "m7" });
    chat.receive(message(7));
    expect(ids(chat)).toEqual([7]);
  });

  it("goes out once, however often Enter is pressed", async () => {
    const call = answers({ message: message(7) });
    const chat = createChat("demo", call);
    expect(await Promise.all([chat.send("m7"), chat.send("m7")])).toEqual([true, false]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("says why a message was refused, until the next try", async () => {
    const words = "This was not sent because it reads as abuse. Edit it and try again.";
    const chat = createChat("demo", answers(new ApiError(422, "blocked", words), { message: message(8) }));
    expect(await chat.send("...")).toBe(false);
    expect(chat.get()).toMatchObject({ problem: words, sending: false, messages: [] });
    await chat.send("better");
    expect(chat.get().problem).toBeNull();
  });

  it("counts down when a fan is too fast, and sends nothing until then", async () => {
    const call = answers(new ApiError(429, "rate_limited", "Too many messages.", 2), { message: message(9) });
    const chat = createChat("demo", call);
    await chat.send("a");
    expect(chat.get().problem).toBe("You can send again in 2 seconds.");
    vi.advanceTimersByTime(1000);
    expect(chat.get().problem).toBe("You can send again in 1 second.");
    expect(await chat.send("a")).toBe(false);
    expect(call).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1000);
    expect(chat.get()).toMatchObject({ problem: null, waitS: 0 });
    expect(await chat.send("a")).toBe(true);
  });
});

describe("the ball a message was sent after", () => {
  const bowl = bowler();
  const balls = [bowl(1), ...Array.from({ length: 10 }, () => bowl("W")), bowl(0), bowl(0)].map((ball, i) => ({ ...ball, ts: `2026-12-26T10:00:${String(10 + i)}.000Z` }));
  const match = fromSnapshot(snapshotOf(balls));
  it.each([
    ["the ball before it", "2026-12-26T10:00:11.500Z", { part: "now", ball: "0.2" }, 2],
    ["the same moment", "2026-12-26T10:00:10.000Z", { part: "now", ball: "0.1" }, 2],
    ["earlier than the match", "2026-12-26T10:00:09.999Z", { part: "Before this match", ball: null }, 2],
    ["the first innings, seen from the second", "2026-12-26T10:00:11.500Z", { part: "First innings", ball: "0.2" }, 13],
    ["the second innings", "2026-12-26T10:00:22.500Z", { part: "now", ball: "0.2" }, 13],
  ] as const)("%s", (_name, ts, when, seen) => {
    expect(whenSent(message(1, ts), seen === 13 ? match.balls : match.balls.slice(0, seen))).toEqual(when);
  });
});
