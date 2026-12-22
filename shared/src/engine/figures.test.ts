import { describe, expect, it } from "vitest";
import type { Delivery } from "./types.js";
import { applyBall, emptyInnings } from "./score.js";

function delivery(overrides: Partial<Delivery>): Delivery {
  return {
    batter: "Vettath",
    nonStriker: "Pereira",
    bowler: "Kolhe",
    runs: { bat: 0, extras: 0 },
    extraType: null,
    byeType: null,
    wicket: null,
    ...overrides,
  };
}

// The faced and charged columns of the extras table, one row per kind of delivery.
const kinds: {
  name: string;
  d: Delivery;
  batter: { runs: number; balls: number };
  bowler: { runs: number; legalBalls: number };
  extras: { wides: number; noBalls: number; byes: number; legByes: number };
}[] = [
  {
    name: "hit for 4",
    d: delivery({ runs: { bat: 4, extras: 0 } }),
    batter: { runs: 4, balls: 1 },
    bowler: { runs: 4, legalBalls: 1 },
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  },
  {
    name: "2 byes",
    d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "bye" }),
    batter: { runs: 0, balls: 1 },
    bowler: { runs: 0, legalBalls: 1 },
    extras: { wides: 0, noBalls: 0, byes: 2, legByes: 0 },
  },
  {
    name: "1 leg bye",
    d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "leg_bye" }),
    batter: { runs: 0, balls: 1 },
    bowler: { runs: 0, legalBalls: 1 },
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 1 },
  },
  {
    name: "wide to the boundary",
    d: delivery({ runs: { bat: 0, extras: 5 }, extraType: "wide" }),
    batter: { runs: 0, balls: 0 },
    bowler: { runs: 5, legalBalls: 0 },
    extras: { wides: 5, noBalls: 0, byes: 0, legByes: 0 },
  },
  {
    name: "no-ball hit for 4",
    d: delivery({ runs: { bat: 4, extras: 1 }, extraType: "no_ball" }),
    batter: { runs: 4, balls: 1 },
    bowler: { runs: 5, legalBalls: 0 },
    extras: { wides: 0, noBalls: 1, byes: 0, legByes: 0 },
  },
  {
    name: "no-ball with 2 byes",
    d: delivery({ runs: { bat: 0, extras: 3 }, extraType: "no_ball", byeType: "bye" }),
    batter: { runs: 0, balls: 1 },
    bowler: { runs: 1, legalBalls: 0 },
    extras: { wides: 0, noBalls: 1, byes: 2, legByes: 0 },
  },
  {
    name: "no-ball with 1 leg bye",
    d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "no_ball", byeType: "leg_bye" }),
    batter: { runs: 0, balls: 1 },
    bowler: { runs: 1, legalBalls: 0 },
    extras: { wides: 0, noBalls: 1, byes: 0, legByes: 1 },
  },
];

describe("who is credited and charged for each kind of delivery", () => {
  it.each(kinds)("$name", ({ d, batter, bowler, extras }) => {
    const after = applyBall(emptyInnings(), d);
    expect(after.batters.Vettath).toMatchObject(batter);
    expect(after.bowlers.Kolhe).toMatchObject(bowler);
    expect(after.extras).toEqual(extras);
  });
});

describe("boundaries", () => {
  it("counts a 4 and a 6, including off a no-ball", () => {
    let state = applyBall(emptyInnings(), delivery({ runs: { bat: 4, extras: 0 } }));
    state = applyBall(state, delivery({ runs: { bat: 6, extras: 1 }, extraType: "no_ball" }));
    expect(state.batters.Vettath).toMatchObject({ fours: 1, sixes: 1 });
  });
});

describe("wickets", () => {
  it("credits the bowler for a catch, and records how the batter was out", () => {
    const after = applyBall(
      emptyInnings(),
      delivery({ wicket: { kind: "caught", playerOut: "Vettath", fielder: "Rao" } }),
    );
    expect(after.bowlers.Kolhe?.wickets).toBe(1);
    expect(after.batters.Vettath?.out).toEqual({ kind: "caught", bowler: "Kolhe", fielder: "Rao" });
  });

  it("does not credit the bowler for a run out", () => {
    const after = applyBall(
      emptyInnings(),
      delivery({ runs: { bat: 1, extras: 0 }, wicket: { kind: "run_out", playerOut: "Vettath", fielder: "Rao" } }),
    );
    expect(after.wickets).toBe(1);
    expect(after.bowlers.Kolhe?.wickets).toBe(0);
    expect(after.batters.Vettath?.out).toEqual({ kind: "run_out", bowler: null, fielder: "Rao" });
  });

  it("can run out the non-striker before they have faced a ball", () => {
    const after = applyBall(
      emptyInnings(),
      delivery({ wicket: { kind: "run_out", playerOut: "Pereira", fielder: "Rao" } }),
    );
    expect(after.batters.Pereira).toMatchObject({ runs: 0, balls: 0, out: { kind: "run_out" } });
    expect(after.batters.Vettath?.out).toBeNull();
  });

  it("lists both batters at the crease, in the order they came in", () => {
    const after = applyBall(emptyInnings(), delivery({}));
    expect(Object.keys(after.batters)).toEqual(["Vettath", "Pereira"]);
  });
});

describe("deliveries that cannot happen are rejected", () => {
  it.each([
    { name: "a no-ball with 3 extras and no byeType", d: delivery({ runs: { bat: 0, extras: 3 }, extraType: "no_ball" }) },
    { name: "the same player at both ends", d: delivery({ nonStriker: "Vettath" }) },
    {
      name: "a wicket for a player not at the crease",
      d: delivery({ wicket: { kind: "bowled", playerOut: "Rao", fielder: null } }),
    },
  ])("$name", ({ d }) => {
    expect(() => applyBall(emptyInnings(), d)).toThrow();
  });

  it("a batter who is already out", () => {
    const out = applyBall(emptyInnings(), delivery({ wicket: { kind: "bowled", playerOut: "Vettath", fielder: null } }));
    expect(() => applyBall(out, delivery({}))).toThrow();
    expect(() => applyBall(out, delivery({ batter: "Rao", nonStriker: "Vettath" }))).toThrow();
  });
});
