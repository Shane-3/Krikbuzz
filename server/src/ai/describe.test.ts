import type { BallMessage } from "@krikbuzz/shared";
import { describe as group, expect, it } from "vitest";
import { describe } from "./commentary.js";

const ball = (change: Partial<BallMessage>) =>
  JSON.parse(describe({ batter: "R. Vettath", nonStriker: "A. Pereira", bowler: "C. Lele", runs: { bat: 0, extras: 0, total: 0 }, extraType: null, byeType: null, wicket: null, shot: "drive", zone: "cover", ...change } as BallMessage)) as unknown;
const runs = (bat: number, extras = 0) => ({ runs: { bat, extras, total: bat + extras } });

group("what the AI is told about a ball (M6.1)", () => {
  it.each([
    ["six", ball({ ...runs(6), shot: "loft", zone: "long on" }), { event: "six", batter: "Vettath", bowler: "Lele", shot: "loft", hitOver: "long on" }],
    ["four", ball(runs(4)), { event: "four", batter: "Vettath", bowler: "Lele", shot: "drive", hitTo: "cover" }],
    ["single", ball(runs(1)), { event: "a run", batter: "Vettath", bowler: "Lele", shot: "drive", hitTo: "cover" }],
    ["two", ball(runs(2)), { event: "two runs", batter: "Vettath", bowler: "Lele", shot: "drive", hitTo: "cover" }],
    ["three", ball(runs(3)), { event: "three runs", batter: "Vettath", bowler: "Lele", shot: "drive", hitTo: "cover" }],
    ["dot, without a place, because the pitch or the keeper says nothing", ball({ shot: "defend", zone: "pitch" }), { event: "no run", batter: "Vettath", bowler: "Lele", shot: "defend" }],
    ["wide, without a shot", ball({ ...runs(0, 1), extraType: "wide", shot: "leave", zone: "wide" }), { event: "wide", batter: "Vettath", bowler: "Lele" }],
    ["bye, without a shot", ball({ ...runs(0, 1), extraType: "bye", shot: "leave", zone: "keeper" }), { event: "bye", batter: "Vettath", bowler: "Lele" }],
    ["leg bye, without a shot", ball({ ...runs(0, 1), extraType: "leg_bye", shot: "pad", zone: "square leg" }), { event: "leg bye", batter: "Vettath", bowler: "Lele" }],
    ["no-ball that was hit", ball({ ...runs(4, 1), extraType: "no_ball" }), { event: "no-ball, hit for four", batter: "Vettath", bowler: "Lele", shot: "drive", hitTo: "cover" }],
    ["six off a no-ball", ball({ ...runs(6, 1), extraType: "no_ball", shot: "loft" }), { event: "no-ball, hit for six", batter: "Vettath", bowler: "Lele", shot: "loft", hitOver: "cover" }],
    ["no-ball that was not hit", ball({ ...runs(0, 1), extraType: "no_ball" }), { event: "no-ball", batter: "Vettath", bowler: "Lele" }],
  ])("%s", (_what, told, facts) => {
    expect(told).toEqual(facts);
  });
});
