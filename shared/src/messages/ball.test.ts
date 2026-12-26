import { describe, expect, it } from "vitest";
import { applyBall, emptyInnings } from "../engine/score.js";
import { delivery } from "../engine/test-fixtures.js";
import type { InningsState } from "../engine/types.js";
import { ballMessage, deliveryOf, type PlacedBall } from "./ball.js";

function placed(overrides: Partial<PlacedBall> = {}): PlacedBall {
  return {
    seq: 1482,
    matchId: "demo",
    round: 7,
    innings: 2,
    over: 12,
    delivery: 3,
    d: delivery({ batter: "A", nonStriker: "B", bowler: "C", runs: { bat: 4, extras: 0 } }),
    shot: "drive",
    zone: "cover",
    ts: "2026-12-24T14:02:11.482Z",
    ...overrides,
  };
}

/** The innings after the ball: only these four numbers feed the score. */
function after(runs: number, wickets: number, legalBalls: number, target: number | null): InningsState {
  return { ...emptyInnings(target), runs, wickets, legalBalls };
}

describe("ballMessage", () => {
  it("builds the ball message of the contract, field for field", () => {
    expect(ballMessage(placed(), after(96, 3, 75, 167))).toEqual({
      type: "ball",
      seq: 1482,
      matchId: "demo",
      round: 7,
      innings: 2,
      over: 12,
      ball: 3,
      legal: true,
      batter: "A",
      nonStriker: "B",
      bowler: "C",
      runs: { bat: 4, extras: 0, total: 4 },
      extraType: null,
      byeType: null,
      wicket: null,
      shot: "drive",
      zone: "cover",
      score: { runs: 96, wickets: 3, overs: "12.3", runRate: 7.68, target: 167 },
      ts: "2026-12-24T14:02:11.482Z",
    });
  });

  it("marks a wide as not legal, with its runs in the total", () => {
    const wide = delivery({ runs: { bat: 0, extras: 2 }, extraType: "wide" });
    const message = ballMessage(placed({ d: wide }), after(10, 0, 6, null));
    expect(message.legal).toBe(false);
    expect(message.runs).toEqual({ bat: 0, extras: 2, total: 2 });
    expect(message.extraType).toBe("wide");
  });

  it("carries byes off a no-ball and the wicket as the engine has them", () => {
    const nbByes = delivery({ runs: { bat: 0, extras: 3 }, extraType: "no_ball", byeType: "leg_bye" });
    expect(ballMessage(placed({ d: nbByes }), after(3, 0, 0, null))).toMatchObject({ extraType: "no_ball", byeType: "leg_bye" });

    const out = delivery({ wicket: { kind: "caught", playerOut: "striker", fielder: "F" } });
    expect(ballMessage(placed({ d: out }), after(0, 1, 1, null)).wicket).toEqual({ kind: "caught", playerOut: "striker", fielder: "F" });
  });

  it("takes the score from the engine's state, with a run rate of 0 before the first legal ball", () => {
    const wide = delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" });
    const state = applyBall(emptyInnings(), wide);
    expect(ballMessage(placed({ d: wide }), state).score).toEqual({ runs: 1, wickets: 0, overs: "0.0", runRate: 0, target: null });
  });
});

describe("deliveryOf", () => {
  it("gives back the delivery a message was made from, so a client can run it through the engine", () => {
    for (const d of [
      placed().d,
      delivery({ runs: { bat: 0, extras: 3 }, extraType: "no_ball", byeType: "leg_bye" }),
      delivery({ wicket: { kind: "caught", playerOut: "striker", fielder: "F" } }),
    ]) {
      expect(deliveryOf(ballMessage(placed({ d }), after(0, 0, 1, null)))).toEqual(d);
    }
  });
});
