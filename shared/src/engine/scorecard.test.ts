import { describe, expect, it } from "vitest";
import { applyBall, emptyInnings } from "./score.js";
import { scorecardOf } from "./scorecard.js";
import { delivery } from "./test-fixtures.js";
import type { Delivery } from "./types.js";

const TEAMS = { home: "Mariners", away: "Falcons" };
/** An innings of `runs` off the first ball and then ten wickets. The engine says who is at the crease. */
function allOut(innings: 1 | 2, runs = 0): { innings: 1 | 2; d: Delivery }[] {
  const waiting = "A B C D E F G H I J K".split(" ");
  const balls = [];
  let state = emptyInnings();
  while (state.wickets < 10) {
    const batter = state.crease.striker ?? waiting.shift() ?? "";
    const nonStriker = state.crease.nonStriker ?? waiting.shift() ?? "";
    const isOut = balls.length > 0 || runs === 0;
    const d = delivery({ batter, nonStriker, bowler: state.legalBalls < 6 ? "V" : "W", runs: { bat: isOut ? 0 : runs, extras: 0 }, wicket: isOut ? { kind: "bowled", playerOut: batter, fielder: null } : null });
    state = applyBall(state, d);
    balls.push({ innings, d });
  }
  return balls;
}

describe("the scorecard of a match", () => {
  it("has the batters in the order they came in, how each was out, the extras, the wickets as they fell and the bowlers", () => {
    const { innings, result } = scorecardOf(1, TEAMS, [
      { innings: 1, d: delivery({ runs: { bat: 4, extras: 0 } }) },
      { innings: 1, d: delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" }) },
      { innings: 1, d: delivery({ wicket: { kind: "caught", playerOut: "Vettath", fielder: "Jathar" } }) },
      { innings: 1, d: delivery({ batter: "Arora", runs: { bat: 6, extras: 1 }, extraType: "no_ball" }) },
    ]);
    expect(result).toBeNull();
    expect(innings).toEqual([
      {
        team: "Mariners",
        runs: 12,
        wickets: 1,
        overs: "0.2",
        runRate: 36,
        target: null,
        batters: [
          { name: "Vettath", runs: 4, balls: 2, fours: 1, sixes: 0, out: { kind: "caught", bowler: "Kolhe", fielder: "Jathar" } },
          { name: "Pereira", runs: 0, balls: 0, fours: 0, sixes: 0, out: null },
          { name: "Arora", runs: 6, balls: 1, fours: 0, sixes: 1, out: null },
        ],
        extras: { total: 2, wides: 1, noBalls: 1, byes: 0, legByes: 0 },
        fallOfWickets: [{ batter: "Vettath", runs: 5, wickets: 1, overs: "0.2" }],
        bowlers: [{ name: "Kolhe", overs: "0.2", runs: 12, wickets: 1, economy: 36 }],
      },
    ]);
  });

  it("begins with nothing on the board for the side that bats first", () => {
    expect(scorecardOf(1, TEAMS, []).innings).toMatchObject([{ team: "Mariners", runs: 0, overs: "0.0", batters: [], bowlers: [] }]);
    expect(scorecardOf(2, TEAMS, []).innings).toMatchObject([{ team: "Falcons" }]);
  });

  it("opens the chase, with its target, as soon as the first innings has ended", () => {
    const { innings, result } = scorecardOf(1, TEAMS, allOut(1, 4));
    expect(innings).toMatchObject([{ team: "Mariners", runs: 4, wickets: 10 }, { team: "Falcons", runs: 0, target: 5 }]);
    expect(innings[0]?.fallOfWickets).toHaveLength(10);
    expect(result).toBeNull();
  });

  it("says who won once the chase is over", () => {
    expect(scorecardOf(1, TEAMS, [...allOut(1, 4), ...allOut(2)]).result).toBe("Mariners won by 4 runs");
    expect(scorecardOf(2, TEAMS, [...allOut(1), ...allOut(2, 4).slice(0, 1)]).result).toBe("Mariners won by 10 wickets");
  });
});
