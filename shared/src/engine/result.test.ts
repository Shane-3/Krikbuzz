import { describe, expect, it } from "vitest";
import { battingSide, describeResult, matchResult } from "./result.js";
import { applyBall, emptyInnings } from "./score.js";
import { delivery, dot, dotOver } from "./test-fixtures.js";
import type { InningsState } from "./types.js";

// Over k is bowled by bowler k mod 5: four overs each, never two in a row.
const BOWLERS = ["Kolhe", "Arora", "Bhat", "Chari", "Desai"];
function bowlerFor(s: InningsState): string {
  return BOWLERS[Math.floor(s.legalBalls / 6) % BOWLERS.length] ?? "";
}

/** Twos (and a single if odd) to make exactly `runs`, then dots until 20 overs are done. */
function firstInnings(runs: number): InningsState {
  let s = emptyInnings();
  for (let made = 0; made < runs; made += 2) {
    const bat = Math.min(2, runs - made);
    s = applyBall(s, delivery({ batter: s.crease.striker ?? "Vettath", nonStriker: s.crease.nonStriker ?? "Pereira", bowler: bowlerFor(s), runs: { bat, extras: 0 } }));
  }
  return bowlOut20(s);
}

function bowlOut20(state: InningsState): InningsState {
  let s = state;
  while (s.legalBalls < 120) s = dot(s, bowlerFor(s));
  return s;
}

describe("the result of a match", () => {
  it("the chasing side wins by the wickets it has left", () => {
    const first = firstInnings(10);
    let second = emptyInnings(11);
    second = applyBall(second, delivery({ wicket: { kind: "bowled", playerOut: "Vettath", fielder: null } }));
    second = applyBall(second, delivery({ batter: "Rao", runs: { bat: 6, extras: 0 } }));
    second = applyBall(second, delivery({ batter: "Rao", runs: { bat: 6, extras: 0 } }));
    expect(matchResult(first, second)).toEqual({ kind: "won_by_wickets", winner: 2, margin: 9 });
  });

  it("the side batting first wins by the runs the chase fell short", () => {
    const first = firstInnings(10);
    const second = bowlOut20(applyBall(emptyInnings(11), delivery({ runs: { bat: 4, extras: 0 } })));
    expect(matchResult(first, second)).toEqual({ kind: "won_by_runs", winner: 1, margin: 6 });
  });

  it("level scores at the end are a tie", () => {
    const first = firstInnings(4);
    const second = bowlOut20(applyBall(emptyInnings(5), delivery({ runs: { bat: 4, extras: 0 } })));
    expect(matchResult(first, second)).toEqual({ kind: "tied" });
  });

  it("is not decided while the second innings is still going", () => {
    const first = firstInnings(10);
    const second = dotOver(emptyInnings(11), "Kolhe");
    expect(() => matchResult(first, second)).toThrow();
  });
});

describe("a result in words", () => {
  it.each([
    [{ kind: "won_by_runs", winner: 1, margin: 6 }, "Mariners won by 6 runs"],
    [{ kind: "won_by_runs", winner: 1, margin: 1 }, "Mariners won by 1 run"],
    [{ kind: "won_by_wickets", winner: 2, margin: 1 }, "Falcons won by 1 wicket"],
    [{ kind: "tied" }, "Match tied"],
  ] as const)("%o", (result, words) => {
    expect(describeResult(result, "Mariners", "Falcons")).toBe(words);
  });
});

describe("the side that bats", () => {
  it("is the home side first in round 1, and the sides take turns round by round", () => {
    expect([battingSide(1, 1), battingSide(1, 2), battingSide(2, 1), battingSide(2, 2)]).toEqual(["home", "away", "away", "home"]);
  });
});
