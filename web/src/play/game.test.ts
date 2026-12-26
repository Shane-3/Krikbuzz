import type { LeaderboardEntry, Prediction } from "@krikbuzz/shared";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../api.js";
import { createGame } from "./game.js";

const entry = (name: string, points: number): LeaderboardEntry => ({ rank: 1, userId: name, name, points, predictions: 1 });
const made: Prediction = { id: 1, matchId: "demo", round: 1, innings: 1, over: 3, bucket: "6-10", status: "open", points: 0 };
const pick = { innings: 1, over: 3, bucket: "6-10" } as const;
const board = (leaderboard: LeaderboardEntry[]) => ({ type: "leaderboard", matchId: "demo", ballSeq: 6, leaderboard }) as const;

/** Answers by path. A path without an answer fails, as a lost network does. */
function server(answers: Record<string, unknown>) {
  return vi.fn((path: string) => {
    const answer = answers[path];
    if (answer === undefined) return Promise.reject(new ApiError(0, "no_connection", "No connection."));
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
}

describe("the points table", () => {
  it("loads, then follows the live messages", async () => {
    const game = createGame("demo", server({ "/matches/demo/leaderboard": { leaderboard: [entry("Meera", 3)] } }));
    expect(game.get().table).toBeNull();
    await game.loadTable();
    expect(game.get().table).toEqual([entry("Meera", 3)]);
    game.receive(board([entry("Meera", 13)]));
    expect(game.get().table).toEqual([entry("Meera", 13)]);
  });

  it("does not let a slow load replace a newer live message", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const game = createGame("demo", () => new Promise((resolve) => (answer = resolve)));
    const loading = game.loadTable();
    game.receive(board([entry("Meera", 13)]));
    answer({ leaderboard: [entry("Meera", 3)] });
    await loading;
    expect(game.get().table).toEqual([entry("Meera", 13)]);
  });

  it("says when it did not load, and keeps the table it had", async () => {
    const answers: Record<string, unknown> = {};
    const game = createGame("demo", server(answers));
    await game.loadTable();
    expect(game.get()).toMatchObject({ table: null, tableFailed: true });
    answers["/matches/demo/leaderboard"] = { leaderboard: [] };
    await game.loadTable();
    expect(game.get()).toMatchObject({ table: [], tableFailed: false });
  });
});

describe("a pick", () => {
  it("counts only when the server has stored it", async () => {
    const call = server({ "/matches/demo/predictions": { prediction: made } });
    const game = createGame("demo", call);
    const placing = game.place(pick);
    expect(game.get()).toMatchObject({ picks: [], sending: true });
    await placing;
    expect(call).toHaveBeenCalledWith("/matches/demo/predictions", pick);
    expect(game.get()).toMatchObject({ picks: [made], sending: false, problem: null });
  });

  it("goes out once, however fast a fan taps", async () => {
    const call = server({ "/matches/demo/predictions": { prediction: made } });
    const game = createGame("demo", call);
    await Promise.all([game.place(pick), game.place(pick)]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it("shows the server's words when the over has started, until the next over is done", async () => {
    const game = createGame("demo", server({ "/matches/demo/predictions": new ApiError(409, "locked", "Over 4 has started. Predict over 5.") }));
    await game.place(pick);
    expect(game.get()).toMatchObject({ picks: [], sending: false, problem: "Over 4 has started. Predict over 5." });
    game.receive(board([]));
    expect(game.get().problem).toBeNull();
  });

  it("made on another device is fetched, so the wall shows the one that counts", async () => {
    const other = { ...made, bucket: "0-5" };
    const answers = { "/matches/demo/predictions": new ApiError(409, "already_predicted", "You have already predicted over 4."), "/matches/demo/predictions/me": { predictions: [other] } };
    const game = createGame("demo", server(answers));
    await game.place(pick);
    expect(game.get()).toMatchObject({ picks: [other], problem: "You have already predicted over 4." });
  });

  it("belongs to one fan: signing out takes the picks away, even those still loading", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const game = createGame("demo", () => new Promise((resolve) => (answer = resolve)));
    const loading = game.loadPicks();
    game.forgetPicks();
    answer({ predictions: [made] });
    await loading;
    expect(game.get().picks).toEqual([]);
  });

  it("stored while the list was loading is not lost", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const game = createGame("demo", (path) => (path.endsWith("/me") ? new Promise((resolve) => (answer = resolve)) : Promise.resolve({ prediction: made })));
    const loading = game.loadPicks();
    await game.place(pick);
    answer({ predictions: [] });
    await loading;
    expect(game.get().picks).toEqual([made]);
  });
});
