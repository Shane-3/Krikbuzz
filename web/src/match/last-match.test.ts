import type { Scorecard } from "@krikbuzz/shared";
import { expect, it, vi } from "vitest";
import { createLastMatch } from "./last-match.js";

const card = (round: number): Scorecard => ({ round, innings: [], result: "Match tied" });

it("keeps the scorecard of the last match", async () => {
  const call = vi.fn(() => Promise.resolve({ scorecard: card(3), last: card(2) }));
  const store = createLastMatch("demo", call);
  expect(store.get()).toEqual({ card: null, status: "loading" });
  await store.load();
  expect(call).toHaveBeenCalledWith("/matches/demo/scorecard");
  expect(store.get()).toEqual({ card: card(2), status: "ready" });
});

it("is ready with none in the first match", async () => {
  const store = createLastMatch("demo", () => Promise.resolve({ scorecard: card(1), last: null }));
  await store.load();
  expect(store.get()).toEqual({ card: null, status: "ready" });
});

it("says that it failed only if it has nothing to show", async () => {
  const answers = [Promise.resolve({ scorecard: card(3), last: card(2) })];
  const store = createLastMatch("demo", () => answers.shift() ?? Promise.reject(new Error("no connection")));
  await store.load();
  await store.load();
  expect(store.get()).toEqual({ card: card(2), status: "ready" });

  const never = createLastMatch("demo", () => Promise.reject(new Error("no connection")));
  await never.load();
  expect(never.get()).toEqual({ card: null, status: "failed" });
});

it("is kept on the phone, and shown only if none can be loaded (B1)", async () => {
  const kept = new Map<string, string>();
  const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
  await createLastMatch("demo", () => Promise.resolve({ scorecard: card(3), last: card(2) }), storage).load();

  const offline = createLastMatch("demo", () => Promise.reject(new Error("no connection")), storage);
  expect(offline.get()).toEqual({ card: null, status: "loading" });
  await offline.load();
  expect(offline.get()).toEqual({ card: card(2), status: "ready" });

  kept.set("krikbuzz.last.demo", "{");
  const broken = createLastMatch("demo", () => Promise.reject(new Error("no connection")), storage);
  await broken.load();
  expect(broken.get().status).toBe("failed");
});

it("does not let a slow old answer replace a newer one", async () => {
  const { promise: slow, resolve } = Promise.withResolvers<unknown>();
  const answers = [slow, Promise.resolve({ scorecard: card(4), last: card(3) })];
  const store = createLastMatch("demo", () => answers.shift() ?? Promise.reject(new Error("no call expected")));
  const first = store.load();
  await store.load();
  resolve({ scorecard: card(3), last: card(2) });
  await first;
  expect(store.get().card).toEqual(card(3));
});
