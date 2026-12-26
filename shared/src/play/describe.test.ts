import { describe, expect, it } from "vitest";
import { delivery } from "../engine/test-fixtures.js";
import { ballNumber, describeBall } from "./describe.js";
import type { Delivery } from "../engine/types.js";

const say = (d: Partial<Delivery>, shot: string | null = null, zone: string | null = null) =>
  describeBall({ ...delivery({ batter: "R. Vettath", nonStriker: "A. Pereira", bowler: "C. Lele", ...d }), shot, zone });

describe("a ball in words", () => {
  it.each([
    ["Vettath drives through cover. Four.", say({ runs: { bat: 4, extras: 0 } }, "drive", "cover")],
    ["Vettath lofts it over long on. Six.", say({ runs: { bat: 6, extras: 0 } }, "loft", "long on")],
    ["Vettath nudges to midwicket. 1 run.", say({ runs: { bat: 1, extras: 0 } }, "nudge", "midwicket")],
    ["Vettath defends. No run.", say({}, "defend", "pitch")],
    ["Vettath leaves it. No run.", say({}, "leave", "keeper")],
    ["2 runs.", say({ runs: { bat: 2, extras: 0 } }, null, null)],
    ["2 runs.", say({ runs: { bat: 2, extras: 0 } }, "a shot added later", "cover")],
    ["Wide. 1 run.", say({ runs: { bat: 0, extras: 1 }, extraType: "wide" }, "leave", "wide")],
    ["Wide. 3 runs.", say({ runs: { bat: 0, extras: 3 }, extraType: "wide" }, "leave", "wide")],
    ["No-ball. Vettath pulls to midwicket. Four.", say({ runs: { bat: 4, extras: 1 }, extraType: "no_ball" }, "pull", "midwicket")],
    ["No-ball. 2 byes.", say({ runs: { bat: 0, extras: 3 }, extraType: "no_ball", byeType: "bye" }, "leave", "keeper")],
    ["1 leg bye.", say({ runs: { bat: 0, extras: 1 }, extraType: "leg_bye" }, "pad", "square leg")],
    ["Wicket. Vettath bowled by Lele.", say({ wicket: { kind: "bowled", playerOut: "R. Vettath", fielder: null } }, "drive", "stumps")],
    ["Wicket. Vettath lbw to Lele.", say({ wicket: { kind: "lbw", playerOut: "R. Vettath", fielder: null } })],
    ["Wicket. Vettath caught by Jathar off Lele.", say({ wicket: { kind: "caught", playerOut: "R. Vettath", fielder: "B. Jathar" } })],
    ["Wicket. Vettath caught and bowled by Lele.", say({ wicket: { kind: "caught", playerOut: "R. Vettath", fielder: "C. Lele" } })],
    ["Wicket. Vettath stumped by Hingne off Lele.", say({ wicket: { kind: "stumped", playerOut: "R. Vettath", fielder: "L. Hingne" } })],
    ["Wicket. Pereira run out by Jathar. 1 run.", say({ runs: { bat: 1, extras: 0 }, wicket: { kind: "run_out", playerOut: "A. Pereira", fielder: "B. Jathar" } }, "push", "cover")],
    ["Wide. Wicket. Vettath stumped by Hingne off Lele. 1 run.", say({ runs: { bat: 0, extras: 1 }, extraType: "wide", wicket: { kind: "stumped", playerOut: "R. Vettath", fielder: "L. Hingne" } })],
  ])("%s", (words, said) => {
    expect(said).toBe(words);
  });
});

describe("the number of a ball", () => {
  it.each([
    ["12.3", { over: 12, legal: true, score: { overs: "12.3" } }],
    ["12.6", { over: 12, legal: true, score: { overs: "13.0" } }],
    ["12.4", { over: 12, legal: false, score: { overs: "12.3" } }], // a wide: the fourth ball is still to come
    ["12.1", { over: 12, legal: false, score: { overs: "12.0" } }],
  ])("is %s", (number, ball) => {
    expect(ballNumber(ball)).toBe(number);
  });
});
