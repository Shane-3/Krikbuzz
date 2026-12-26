import type { Bucket, Prediction } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import { fromSnapshot } from "../live/match.js";
import { bowler, snapshotOf, type What } from "../live/test-balls.js";
import { gameLine, nextOver, outcomeOf } from "./overs.js";

const times = (n: number, what: What): What[] => Array.from({ length: n }, () => what);
const after = (...what: What[]) => fromSnapshot(snapshotOf(what.map(bowler())));
const pick = (innings: 1 | 2, over: number, bucket: Bucket): Prediction => ({ id: over, matchId: "demo", round: 1, innings, over, bucket, status: "open", points: 0 });
const allOut = times(10, "W");

describe("the over that can be predicted", () => {
  it.each([
    ["before the first ball", [], { innings: 1, over: 0, balls: 0 }],
    ["after three balls", [1, 0, 0], { innings: 1, over: 1, balls: 3 }],
    ["after a wide that opens the over: all six are to come", ["wd"], { innings: 1, over: 1, balls: 6 }],
    ["when an over is done: only until the next ball", times(6, 0), { innings: 1, over: 1, balls: 0 }],
    ["in the last over: the first of the other side", times(116, 0), { innings: 2, over: 0, balls: 4 }],
    ["when a side is all out early", allOut, { innings: 2, over: 0, balls: 0 }],
    ["in the chase", [...allOut, 0], { innings: 2, over: 1, balls: 5 }],
    ["in the last over of the match: none", [6, ...times(119, 0), ...times(115, 0)], null],
    ["when the match is won: none", [...allOut, 1], null],
  ] as const)("%s", (_name, what, next) => {
    expect(nextOver(after(...what))).toEqual(next);
  });
});

describe("what became of a pick", () => {
  it.each([
    ["not begun", [0], pick(1, 1, "0-5"), { state: "open" }],
    ["being bowled", [4, 4], pick(1, 0, "6-10"), { state: "running" }],
    ["right", [4, 4, 0, 0, 0, 0], pick(1, 0, "6-10"), { state: "scored", runs: 8, points: 10 }],
    ["one band away", [4, 4, 0, 0, 0, 0, 1], pick(1, 0, "11+"), { state: "scored", runs: 8, points: 3 }],
    ["two bands away", times(6, 0), pick(1, 0, "11+"), { state: "scored", runs: 0, points: 0 }],
    ["cut short by the end of the innings", [4, 4, 1, ...allOut], pick(1, 2, "0-5"), { state: "scored", runs: 0, points: 10 }],
    ["never bowled", allOut, pick(1, 5, "0-5"), { state: "not_bowled" }],
    ["in the first innings, seen from the second", [4, 4, ...allOut, 1], pick(1, 0, "6-10"), { state: "scored", runs: 8, points: 10 }],
    ["for the second innings, seen from the first", [4], pick(2, 0, "6-10"), { state: "open" }],
  ] as const)("%s", (_name, what, made, outcome) => {
    expect(outcomeOf(made, after(...what))).toEqual(outcome);
  });
});

describe("the line below the wall", () => {
  const over1 = [4, 4, 0, 0, 0, 0] as const;
  it.each([
    ["asks, and gives the rules", [0], [], "How many runs will over 2 give? 10 points for the right band, 3 for the one beside it."],
    ["names the side at the innings break", allOut, [], "How many runs will over 1 of the second innings give? 10 points for the right band, 3 for the one beside it."],
    ["repeats the pick", [0], [pick(1, 1, "6-10")], "You picked 6-10 for over 2. 10 points if you are right, 3 if you are one band away."],
    ["gives the result when the over ends", over1, [pick(1, 0, "6-10")], "Over 1 gave 8. You picked 6-10: 10 points."],
    ["keeps the result through the next over", [...over1, 0, 0], [pick(1, 0, "11+"), pick(1, 1, "0-5")], "Over 1 gave 8. You picked 11+: 3 points."],
    ["does not keep it longer", [...over1, ...times(6, 0), 0], [pick(1, 0, "11+")], "How many runs will over 4 give? 10 points for the right band, 3 for the one beside it."],
    ["says why a pick does not count", [...allOut, 0], [pick(1, 2, "0-5")], "Over 3 was not bowled, so your pick does not count."],
    ["has an end", [...allOut, 1], [], "Predict again when the next match begins."],
  ] as const)("%s", (_name, what, picks, words) => {
    expect(gameLine(after(...what), picks)).toBe(words);
  });
});
