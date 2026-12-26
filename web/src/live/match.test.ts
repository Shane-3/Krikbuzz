import { describe, expect, it } from "vitest";
import { addBall, fromSnapshot, resultOf, sideBatting, thisOver, type LiveMatch } from "./match.js";
import { bowler, snapshotOf, type What } from "./test-balls.js";

/** Adds balls that must all fit. */
function play(match: LiveMatch, balls: Parameters<typeof addBall>[1][]): LiveMatch {
  return balls.reduce((m, ball) => {
    const next = addBall(m, ball);
    if (next === "gap") throw new Error(`gap at ${String(ball.seq)}`);
    return next;
  }, match);
}

describe("the match built from balls", () => {
  it("is the same from a snapshot as ball by ball, and agrees with the server's score at every ball", () => {
    const bowl = bowler();
    const balls = Array.from({ length: 700 }, (_, i) => bowl(([0, 1, 4, "wd", 0, 2, "W", 0, 1, 6] as const)[(i * 7 + (i >> 3)) % 10]));
    let match = fromSnapshot(snapshotOf([], { round: 1 }));
    for (const ball of balls) {
      match = play(match, [ball]);
      const { state } = match.current;
      expect({ runs: state.runs, wickets: state.wickets, target: state.target }).toEqual({ runs: ball.score.runs, wickets: ball.score.wickets, target: ball.score.target });
    }
    expect(match.round).toBeGreaterThan(1);
    const { lastResult, ...rest } = fromSnapshot(snapshotOf(balls));
    expect({ ...match, lastResult: null }).toEqual({ ...rest, lastResult });
  });

  it("knows the runs and wickets of each over, and the balls of this one", () => {
    const bowl = bowler();
    const match = fromSnapshot(snapshotOf(([1, 0, "wd", 4, 0, "W", 0, 6, "W"] satisfies What[]).map(bowl)));
    expect(match.current.overs).toEqual([{ runs: 6, wickets: 1 }, { runs: 6, wickets: 1 }]);
    expect(thisOver(match).map((ball) => ball.runs.total)).toEqual([6, 0]);
  });

  it("keeps the first innings when the chase begins, and swaps the side", () => {
    const bowl = bowler();
    const first = Array.from({ length: 10 }, () => bowl("W"));
    const before = fromSnapshot(snapshotOf(first));
    expect([sideBatting(before), before.first]).toEqual(["home", null]);
    const match = play(before, [bowl(0)]);
    expect([sideBatting(match), match.innings, match.first?.state.wickets, match.current.state.target]).toEqual(["away", 2, 10, 1]);
  });

  it("says who won until the next round begins, and remembers it then", () => {
    const bowl = bowler();
    const balls = [...Array.from({ length: 10 }, () => bowl("W")), bowl(1)];
    const ended = fromSnapshot(snapshotOf(balls));
    expect(resultOf(ended)).toBe("Falcons won by 10 wickets");
    const next = play(ended, [bowl(4)]);
    expect([next.round, next.lastResult, resultOf(next), next.balls.length, sideBatting(next)]).toEqual([2, "Falcons won by 10 wickets", null, 1, "away"]);
  });

  it("ignores a ball it has, as the very same object so nothing is drawn again, and reports a gap", () => {
    const bowl = bowler();
    const [one, two] = [bowl(1), bowl(2)];
    const match = fromSnapshot(snapshotOf([one, two]));
    expect(addBall(match, two)).toBe(match);
    bowl(3); // never arrives
    expect(addBall(match, bowl(0))).toBe("gap");
  });

  it("joins after the match's latest ball when the round has no balls yet", () => {
    expect(fromSnapshot(snapshotOf([], { round: 4, lastSeq: 812 })).lastSeq).toBe(812);
  });
});
