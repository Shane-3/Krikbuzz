import { describe, expect, it } from "vitest";
import { applyBall, emptyInnings } from "./score.js";
import { delivery } from "./test-fixtures.js";
import type { Delivery, WicketKind } from "./types.js";
import { possibleWickets } from "./wickets.js";

const wide = delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" });
const noBall = delivery({ runs: { bat: 0, extras: 1 }, extraType: "no_ball" });

function out(d: Delivery, kind: WicketKind): Delivery {
  return { ...d, wicket: { kind, playerOut: "Vettath", fielder: null } };
}

describe("which wickets are possible on each delivery", () => {
  it.each([
    { name: "a dot ball", d: delivery({}), kinds: ["bowled", "caught", "lbw", "run_out", "stumped"] },
    { name: "a ball the batters ran 2 off", d: delivery({ runs: { bat: 2, extras: 0 } }), kinds: ["run_out"] },
    { name: "a wide, no run", d: wide, kinds: ["stumped", "run_out"] },
    { name: "a wide and 1 run", d: delivery({ runs: { bat: 0, extras: 2 }, extraType: "wide" }), kinds: ["run_out"] },
    { name: "a no-ball", d: noBall, kinds: ["run_out"] },
    { name: "a bye", d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "bye" }), kinds: ["run_out"] },
    { name: "a leg bye", d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "leg_bye" }), kinds: ["run_out"] },
  ])("$name: $kinds", ({ d, kinds }) => {
    expect([...possibleWickets(false, d)].sort()).toEqual([...kinds].sort());
  });

  it("rejects a wicket that is not possible", () => {
    expect(() => applyBall(emptyInnings(), out(wide, "bowled"))).toThrow();
    expect(() => applyBall(emptyInnings(), out(noBall, "caught"))).toThrow();
    expect(() => applyBall(emptyInnings(), out(delivery({ runs: { bat: 2, extras: 0 } }), "caught"))).toThrow();
    expect(() => applyBall(emptyInnings(), out(wide, "stumped"))).not.toThrow();
  });
});

describe("free hit", () => {
  const afterNoBall = applyBall(emptyInnings(), noBall);

  it("follows a no-ball", () => {
    expect(emptyInnings().freeHit).toBe(false);
    expect(afterNoBall.freeHit).toBe(true);
  });

  it("allows only a run out", () => {
    expect(possibleWickets(true, delivery({}))).toEqual(["run_out"]);
    expect(() => applyBall(afterNoBall, out(delivery({}), "bowled"))).toThrow();
    expect(() => applyBall(afterNoBall, out(delivery({}), "run_out"))).not.toThrow();
  });

  it("ends after a legal ball", () => {
    expect(applyBall(afterNoBall, delivery({})).freeHit).toBe(false);
  });

  it("carries on past a wide or another no-ball", () => {
    expect(applyBall(afterNoBall, wide).freeHit).toBe(true);
    expect(applyBall(afterNoBall, noBall).freeHit).toBe(true);
  });

  it("a wide that is not a free hit does not start one", () => {
    expect(applyBall(emptyInnings(), wide).freeHit).toBe(false);
  });
});

describe("deliveries that cannot happen are rejected", () => {
  it.each([
    { name: "a bye with no runs", d: delivery({ runs: { bat: 0, extras: 0 }, extraType: "bye" }) },
    { name: "a leg bye with no runs", d: delivery({ runs: { bat: 0, extras: 0 }, extraType: "leg_bye" }) },
    {
      name: "a no-ball with byeType but no byes",
      d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "no_ball", byeType: "bye" }),
    },
  ])("$name", ({ d }) => {
    expect(() => applyBall(emptyInnings(), d)).toThrow();
  });
});
