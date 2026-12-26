import { describe, expect, it } from "vitest";
import { storyOf } from "./story.js";
import { delivery } from "./test-fixtures.js";
import type { Delivery } from "./types.js";

const one = (overrides: Partial<Delivery> = {}) => delivery({ runs: { bat: 1, extras: 0 }, ...overrides });
const out = (playerOut: string, overrides: Partial<Delivery> = {}) => delivery({ wicket: { kind: "bowled", playerOut, fielder: null }, ...overrides });

describe("the partnerships of an innings", () => {
  it("count every run while two batters are together, extras too, and every ball but a wide", () => {
    const { stands } = storyOf([
      one(),
      delivery({ batter: "Pereira", nonStriker: "Vettath", runs: { bat: 0, extras: 1 }, extraType: "wide" }),
      delivery({ batter: "Pereira", nonStriker: "Vettath", runs: { bat: 4, extras: 1 }, extraType: "no_ball" }),
    ]);
    expect(stands).toEqual([{ batters: ["Vettath", "Pereira"], runs: 7, balls: 2, open: true }]);
  });

  it("end with a wicket, and the runs of that ball belong to the pair that ran them", () => {
    const { stands } = storyOf([
      one({ wicket: { kind: "run_out", playerOut: "Vettath", fielder: null } }),
      delivery({ batter: "Pereira", nonStriker: "Rao", runs: { bat: 6, extras: 0 } }),
    ]);
    expect(stands).toEqual([
      { batters: ["Vettath", "Pereira"], runs: 1, balls: 1, open: false },
      { batters: ["Pereira", "Rao"], runs: 6, balls: 1, open: true },
    ]);
  });

  it("have none in progress between a wicket and the next ball", () => {
    expect(storyOf([out("Vettath")]).stands.map(({ open }) => open)).toEqual([false]);
  });
});

describe("the overs of an innings", () => {
  it("hold the bowler, all runs and the wickets, and say which one is still going on", () => {
    const wide = delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" });
    const { overs } = storyOf([
      ...Array.from({ length: 4 }, () => delivery({})),
      wide,
      out("Vettath"),
      delivery({ batter: "Rao", runs: { bat: 4, extras: 0 } }),
      delivery({ batter: "Pereira", nonStriker: "Rao", bowler: "Arora", runs: { bat: 2, extras: 0 } }),
    ]);
    expect(overs).toEqual([
      { bowler: "Kolhe", runs: 5, wickets: 1, complete: true },
      { bowler: "Arora", runs: 2, wickets: 0, complete: false },
    ]);
  });
});

describe("the wickets of an innings", () => {
  it("hold how each fell and the score at that moment", () => {
    const { falls } = storyOf([one({ runs: { bat: 4, extras: 0 } }), out("Vettath")]);
    expect(falls).toEqual([{ wicket: { kind: "bowled", playerOut: "Vettath", fielder: null }, bowler: "Kolhe", runs: 4, wickets: 1, legalBalls: 2 }]);
  });
});

describe("an innings with no ball yet", () => {
  it("has a story with nothing in it", () => {
    expect(storyOf([], 120)).toMatchObject({ state: { target: 120, runs: 0 }, overs: [], stands: [], falls: [] });
  });
});
