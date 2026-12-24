import { describe, expect, it } from "vitest";
import type { Delivery } from "./types.js";
import { applyBall, emptyInnings, formatOvers, isLegal, runRate, totalRuns } from "./score.js";
import { delivery, dotOver } from "./test-fixtures.js";

// The seven kinds of delivery from the extras table, with total and legality.
const kinds: { name: string; d: Delivery; total: number; legal: boolean }[] = [
  { name: "hit for 4", d: delivery({ runs: { bat: 4, extras: 0 } }), total: 4, legal: true },
  { name: "2 byes", d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "bye" }), total: 2, legal: true },
  { name: "1 leg bye", d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "leg_bye" }), total: 1, legal: true },
  { name: "wide to the boundary", d: delivery({ runs: { bat: 0, extras: 5 }, extraType: "wide" }), total: 5, legal: false },
  { name: "no-ball hit for 6", d: delivery({ runs: { bat: 6, extras: 1 }, extraType: "no_ball" }), total: 7, legal: false },
  {
    name: "no-ball with 2 byes",
    d: delivery({ runs: { bat: 0, extras: 3 }, extraType: "no_ball", byeType: "bye" }),
    total: 3,
    legal: false,
  },
  {
    name: "no-ball with 1 leg bye",
    d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "no_ball", byeType: "leg_bye" }),
    total: 2,
    legal: false,
  },
];

describe("each kind of delivery (M2.3)", () => {
  it.each(kinds)("$name: total $total, legal $legal", ({ d, total, legal }) => {
    expect(totalRuns(d)).toBe(total);
    expect(isLegal(d)).toBe(legal);

    const after = applyBall(emptyInnings(), d);
    expect(after.runs).toBe(total);
    expect(after.legalBalls).toBe(legal ? 1 : 0);
  });

  it("counts a wicket", () => {
    const d = delivery({ wicket: { kind: "bowled", playerOut: "Vettath", fielder: null } });
    expect(applyBall(emptyInnings(), d).wickets).toBe(1);
  });

  it("does not change the state it was given", () => {
    const before = emptyInnings();
    applyBall(before, delivery({ runs: { bat: 4, extras: 0 } }));
    expect(before).toEqual(emptyInnings());
  });
});

describe("deliveries that cannot happen are rejected", () => {
  const invalid: { name: string; d: Delivery }[] = [
    { name: "byeType on a legal bye", d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "bye", byeType: "leg_bye" }) },
    { name: "byeType on a normal ball", d: delivery({ runs: { bat: 0, extras: 1 }, byeType: "bye" }) },
    { name: "bat runs with byeType", d: delivery({ runs: { bat: 2, extras: 3 }, extraType: "no_ball", byeType: "bye" }) },
    { name: "bat runs on a wide", d: delivery({ runs: { bat: 1, extras: 1 }, extraType: "wide" }) },
    { name: "bat runs on a bye", d: delivery({ runs: { bat: 1, extras: 1 }, extraType: "bye" }) },
    { name: "a wide with no extra", d: delivery({ runs: { bat: 0, extras: 0 }, extraType: "wide" }) },
    { name: "a no-ball with no extra", d: delivery({ runs: { bat: 4, extras: 0 }, extraType: "no_ball" }) },
    { name: "extras on a normal ball", d: delivery({ runs: { bat: 4, extras: 1 } }) },
    { name: "7 bat runs", d: delivery({ runs: { bat: 7, extras: 0 } }) },
    { name: "8 extras", d: delivery({ runs: { bat: 0, extras: 8 }, extraType: "wide" }) },
    { name: "negative runs", d: delivery({ runs: { bat: -1, extras: 0 } }) },
    { name: "fractional runs", d: delivery({ runs: { bat: 1.5, extras: 0 } }) },
  ];

  it.each(invalid)("$name", ({ d }) => {
    expect(() => applyBall(emptyInnings(), d)).toThrow();
  });
});

describe("overs count legal balls only (M2.4)", () => {
  it.each([
    [0, "0.0"],
    [5, "0.5"],
    [6, "1.0"],
    [87, "14.3"],
    [120, "20.0"],
  ])("%i legal balls is %s", (legalBalls, overs) => {
    expect(formatOvers(legalBalls)).toBe(overs);
  });

  it("a wide and a no-ball do not move the over on", () => {
    let state = emptyInnings();
    state = applyBall(state, delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" }));
    state = applyBall(state, delivery({ runs: { bat: 1, extras: 1 }, extraType: "no_ball" }));
    // They ran 1 off the no-ball, so Pereira is now on strike.
    state = applyBall(state, delivery({ batter: "Pereira", nonStriker: "Vettath" }));
    expect(formatOvers(state.legalBalls)).toBe("0.1");
    expect(state.runs).toBe(3);
  });
});

describe("runs in the over", () => {
  it("adds up every run, extras included, and keeps the total until the next over starts", () => {
    let state = applyBall(emptyInnings(), delivery({ runs: { bat: 0, extras: 5 }, extraType: "wide" }));
    state = applyBall(state, delivery({ runs: { bat: 4, extras: 1 }, extraType: "no_ball" }));
    state = applyBall(state, delivery({ runs: { bat: 0, extras: 2 }, extraType: "bye" }));
    expect(state.overRuns).toBe(12);
    for (let i = 0; i < 5; i++) state = applyBall(state, delivery({}));
    expect(formatOvers(state.legalBalls)).toBe("1.0");
    expect(state.overRuns).toBe(12);
  });

  it("starts again from 0 with each over", () => {
    let state = applyBall(emptyInnings(), delivery({ runs: { bat: 6, extras: 0 } }));
    for (let i = 0; i < 5; i++) state = applyBall(state, delivery({}));
    state = dotOver(state, "Rane");
    expect([state.runs, state.overRuns]).toEqual([6, 0]);
  });
});

describe("run rate is runs x 6 / legal balls (M2.5)", () => {
  it("is 0 before the first legal ball, even after a wide", () => {
    const state = applyBall(emptyInnings(), delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" }));
    expect(runRate(state.runs, state.legalBalls)).toBe(0);
  });

  it.each([
    [96, 75, 7.68],
    [0, 6, 0],
    [7, 1, 42],
    [10, 7, 8.57], // 8.571... rounds down
    [1, 240, 0.03], // exactly 0.025 rounds up
  ])("%i runs from %i legal balls is %d", (runs, legalBalls, rate) => {
    expect(runRate(runs, legalBalls)).toBe(rate);
  });
});
