import { describe, expect, it } from "vitest";
import { applyBall, emptyInnings } from "./score.js";
import { delivery, dot } from "./test-fixtures.js";

const SAME = { striker: "Vettath", nonStriker: "Pereira" };
const SWAPPED = { striker: "Pereira", nonStriker: "Vettath" };

describe("strike changes when an odd number of runs is run", () => {
  it.each([
    { name: "1 run", d: delivery({ runs: { bat: 1, extras: 0 } }), crease: SWAPPED },
    { name: "2 runs", d: delivery({ runs: { bat: 2, extras: 0 } }), crease: SAME },
    { name: "3 runs", d: delivery({ runs: { bat: 3, extras: 0 } }), crease: SWAPPED },
    { name: "a four", d: delivery({ runs: { bat: 4, extras: 0 } }), crease: SAME },
    { name: "a six", d: delivery({ runs: { bat: 6, extras: 0 } }), crease: SAME },
    { name: "1 bye", d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "bye" }), crease: SWAPPED },
    { name: "1 leg bye", d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "leg_bye" }), crease: SWAPPED },
    { name: "a wide, no run", d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" }), crease: SAME },
    { name: "a wide and 1 run", d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "wide" }), crease: SWAPPED },
    { name: "a wide to the boundary", d: delivery({ runs: { bat: 0, extras: 5 }, extraType: "wide" }), crease: SAME },
    { name: "a no-ball hit for 1", d: delivery({ runs: { bat: 1, extras: 1 }, extraType: "no_ball" }), crease: SWAPPED },
    {
      name: "a no-ball and 1 bye",
      d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "no_ball", byeType: "bye" }),
      crease: SWAPPED,
    },
    {
      name: "a no-ball and 2 leg byes",
      d: delivery({ runs: { bat: 0, extras: 3 }, extraType: "no_ball", byeType: "leg_bye" }),
      crease: SAME,
    },
  ])("$name", ({ d, crease }) => {
    expect(applyBall(emptyInnings(), d).crease).toEqual(crease);
  });
});

describe("strike changes at the end of an over", () => {
  it("after six dot balls", () => {
    let s = emptyInnings();
    for (let i = 0; i < 6; i++) s = dot(s, "Kolhe");
    expect(s.crease).toEqual(SWAPPED);
  });

  it("a single off the last ball brings the striker back on strike", () => {
    let s = emptyInnings();
    for (let i = 0; i < 5; i++) s = dot(s, "Kolhe");
    s = applyBall(s, delivery({ runs: { bat: 1, extras: 0 } }));
    expect(s.crease).toEqual(SAME);
  });

  it("a wide after five balls does not end the over", () => {
    let s = emptyInnings();
    for (let i = 0; i < 5; i++) s = dot(s, "Kolhe");
    s = applyBall(s, delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" }));
    expect(s.crease).toEqual(SAME);
  });
});

describe("the delivery must match who is at the crease", () => {
  it("rejects the wrong batter on strike", () => {
    const s = applyBall(emptyInnings(), delivery({ runs: { bat: 1, extras: 0 } }));
    expect(() => applyBall(s, delivery({}))).toThrow();
    expect(() => applyBall(s, delivery({ batter: "Pereira", nonStriker: "Vettath" }))).not.toThrow();
  });

  it("only the striker can be bowled, caught, lbw or stumped", () => {
    const d = delivery({ wicket: { kind: "bowled", playerOut: "Pereira", fielder: null } });
    expect(() => applyBall(emptyInnings(), d)).toThrow();
  });
});

describe("a wicket leaves a gap that only a new batter can fill", () => {
  const bowled = applyBall(emptyInnings(), delivery({ wicket: { kind: "bowled", playerOut: "Vettath", fielder: null } }));

  it("bowled: the gap is at the striker's end", () => {
    expect(bowled.crease).toEqual({ striker: null, nonStriker: "Pereira" });
  });

  it("accepts a new batter, and rejects one who has already batted", () => {
    expect(() => applyBall(bowled, delivery({ batter: "Rao" }))).not.toThrow();
    expect(() => applyBall(bowled, delivery({ batter: "Vettath" }))).toThrow();
    expect(() => applyBall(bowled, delivery({ batter: "Rao", nonStriker: "Menon" }))).toThrow();
  });

  it("caught: the new batter takes strike", () => {
    const s = applyBall(emptyInnings(), delivery({ wicket: { kind: "caught", playerOut: "Vettath", fielder: "Iyer" } }));
    expect(s.crease).toEqual({ striker: null, nonStriker: "Pereira" });
  });

  it("caught off the last ball: the not-out batter faces the next over", () => {
    let s = emptyInnings();
    for (let i = 0; i < 5; i++) s = dot(s, "Kolhe");
    s = applyBall(s, delivery({ wicket: { kind: "caught", playerOut: "Vettath", fielder: "Iyer" } }));
    expect(s.crease).toEqual({ striker: "Pereira", nonStriker: null });
  });

  it("run out after a single: the new batter takes the end of the one run out", () => {
    const s = applyBall(
      emptyInnings(),
      delivery({ runs: { bat: 1, extras: 0 }, wicket: { kind: "run_out", playerOut: "Pereira", fielder: "Iyer" } }),
    );
    expect(s.crease).toEqual({ striker: null, nonStriker: "Vettath" });
  });

  it("run out with no run completed: the striker's end is empty", () => {
    const s = applyBall(emptyInnings(), delivery({ wicket: { kind: "run_out", playerOut: "Vettath", fielder: "Iyer" } }));
    expect(s.crease).toEqual({ striker: null, nonStriker: "Pereira" });
  });
});
