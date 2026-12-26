import { describe, expect, it } from "vitest";
import { inningsEnd, toWin } from "./innings.js";
import { applyBall, emptyInnings } from "./score.js";
import { delivery, dot, dotOver } from "./test-fixtures.js";
import type { InningsState } from "./types.js";

const BATTING_ORDER = ["Vettath", "Pereira", "Rao", "Menon", "Gill", "Nair", "Bose", "Sen", "Iyer", "Das", "Pillai"];
// Five bowlers in turn: each bowls 4 overs and never two in a row.
const BOWLERS = ["Kolhe", "Arora", "Bhat", "Chari", "Desai"];

/** Bowled, every ball, until the side is all out. */
function allOut(): InningsState {
  let s = emptyInnings();
  for (let i = 0; i < 10; i++) {
    const newBatters = BATTING_ORDER.filter((name) => !Object.hasOwn(s.batters, name));
    const batter = s.crease.striker ?? newBatters.shift() ?? "";
    const nonStriker = s.crease.nonStriker ?? newBatters.shift() ?? "";
    const bowler = s.bowling.current ?? (s.bowling.previous === "Kolhe" ? "Arora" : "Kolhe");
    s = applyBall(s, delivery({ batter, nonStriker, bowler, wicket: { kind: "bowled", playerOut: batter, fielder: null } }));
  }
  return s;
}

describe("an innings ends", () => {
  it("is not over at the start", () => {
    expect(inningsEnd(emptyInnings())).toBeNull();
  });

  it("at 10 wickets", () => {
    const s = allOut();
    expect(s.wickets).toBe(10);
    expect(inningsEnd(s)).toBe("all_out");
  });

  it("after 20 overs", () => {
    let s = emptyInnings();
    for (let over = 0; over < 20; over++) {
      expect(inningsEnd(s)).toBeNull();
      s = dotOver(s, BOWLERS[over % BOWLERS.length] ?? "");
    }
    expect(s.legalBalls).toBe(120);
    expect(inningsEnd(s)).toBe("overs");
  });

  it("when the target is reached, even in the middle of an over", () => {
    let s = emptyInnings(10);
    s = applyBall(s, delivery({ runs: { bat: 6, extras: 0 } }));
    expect(inningsEnd(s)).toBeNull();
    s = applyBall(s, delivery({ runs: { bat: 4, extras: 0 } }));
    expect(s.runs).toBe(10);
    expect(inningsEnd(s)).toBe("target");
  });

  it("when a wide reaches the target", () => {
    const s = applyBall(emptyInnings(5), delivery({ runs: { bat: 0, extras: 5 }, extraType: "wide" }));
    expect(inningsEnd(s)).toBe("target");
  });

  it("the first innings has no target", () => {
    expect(emptyInnings().target).toBeNull();
    expect(emptyInnings(167).target).toBe(167);
  });
});

describe("no ball is accepted after the innings ends", () => {
  it("after 10 wickets", () => {
    const s = allOut();
    expect(() => dot(s, "Arora")).toThrow(/innings has ended/);
  });

  it("after the target is reached", () => {
    const s = applyBall(emptyInnings(4), delivery({ runs: { bat: 4, extras: 0 } }));
    expect(() => dot(s, "Kolhe")).toThrow(/innings has ended/);
  });
});

describe("what a chase still needs", () => {
  it("is the runs to the target and the legal balls left", () => {
    const s = applyBall(applyBall(emptyInnings(10), delivery({ runs: { bat: 4, extras: 0 } })), delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" }));
    expect(toWin(s)).toEqual({ runs: 5, balls: 119 });
  });

  it("is nothing once the target is passed, and does not exist in the first innings", () => {
    expect(toWin(applyBall(emptyInnings(5), delivery({ runs: { bat: 6, extras: 0 } })))).toEqual({ runs: 0, balls: 119 });
    expect(toWin(emptyInnings())).toBeNull();
  });
});
