import type { ByeType, ExtraType, Random, WicketKind } from "@krikbuzz/shared";

/**
 * Every number that shapes a simulated match lives here, so tuning never touches the logic.
 * The values were tuned until the simulator tests passed: about 239 deliveries a match, and
 * overs near 32% 0-5, 44% 6-10 and 24% 11+ runs (ARCHITECTURE.md §4 and §12).
 */
export type Phase = "powerplay" | "middle" | "death";

export interface Outcome {
  runs: { bat: number; extras: number };
  extraType: ExtraType | null;
  byeType: ByeType | null;
  /** How likely a wicket is on this outcome, relative to a dot ball (1). Runs leave only a run out. */
  wicketChance: number;
}

type Weighted<T> = readonly (readonly [T, number])[];

/** Picks one item; a weight of 20 is twice as likely as a weight of 10. */
export function pickWeighted<T>(rand: Random, items: Weighted<T>): T {
  const total = items.reduce((sum, [, weight]) => sum + weight, 0);
  let roll = rand() * total;
  for (const [item, weight] of items) {
    roll -= weight;
    if (roll < 0) return item;
  }
  const last = items.at(-1);
  if (last === undefined) throw new Error("pickWeighted needs at least one item");
  return last[0];
}

function hit(bat: number, wicketChance = 0): Outcome {
  return { runs: { bat, extras: 0 }, extraType: null, byeType: null, wicketChance };
}
function extra(extraType: ExtraType, extras: number, wicketChance = 0, bat = 0, byeType: ByeType | null = null): Outcome {
  return { runs: { bat, extras }, extraType, byeType, wicketChance };
}

/** Extras, the same in every phase. Weights are per 1,000 deliveries. */
const EXTRAS: Weighted<Outcome> = [
  [extra("wide", 1, 0.3), 30],
  [extra("wide", 2), 2],
  [extra("wide", 5), 3],
  [extra("no_ball", 1, 0.1), 3],
  [extra("no_ball", 1, 0, 1), 2],
  [extra("no_ball", 1, 0, 4), 1],
  [extra("no_ball", 1, 0, 6), 1],
  [extra("no_ball", 2, 0, 0, "bye"), 0.5],
  [extra("no_ball", 2, 0, 0, "leg_bye"), 0.5],
  [extra("bye", 1, 0.05), 4],
  [extra("bye", 4), 2],
  [extra("leg_bye", 1, 0.05), 12],
  [extra("leg_bye", 2), 3],
];

/** Runs off the bat, by phase: freer in the powerplay, quieter in the middle, all-out at the death. */
export const OUTCOMES: Record<Phase, Weighted<Outcome>> = {
  powerplay: [
    [hit(0, 1), 425],
    [hit(1, 0.15), 270],
    [hit(2, 0.1), 60],
    [hit(3), 8],
    [hit(4), 122],
    [hit(6), 46],
    ...EXTRAS,
  ],
  middle: [
    [hit(0, 1), 350],
    [hit(1, 0.15), 390],
    [hit(2, 0.1), 85],
    [hit(3), 8],
    [hit(4), 70],
    [hit(6), 32],
    ...EXTRAS,
  ],
  death: [
    [hit(0, 1), 305],
    [hit(1, 0.15), 320],
    [hit(2, 0.1), 95],
    [hit(3), 8],
    [hit(4), 118],
    [hit(6), 85],
    ...EXTRAS,
  ],
};

/** The chance of a wicket on a dot ball, by phase. Other outcomes scale it by their wicketChance. */
export const WICKET_CHANCE: Record<Phase, number> = { powerplay: 0.1, middle: 0.1, death: 0.18 };

/** How batters get out, among the kinds the engine allows on that delivery. */
export const WICKET_KINDS: Weighted<WicketKind> = [
  ["caught", 55],
  ["bowled", 18],
  ["lbw", 14],
  ["run_out", 8],
  ["stumped", 5],
];

/** What an admin can ask for by name. "wicket" is a dot ball on which a batter is always out. */
export const ASKED = {
  "0": hit(0),
  "1": hit(1),
  "2": hit(2),
  "3": hit(3),
  "4": hit(4),
  "6": hit(6),
  wicket: hit(0),
  wide: extra("wide", 1),
  no_ball: extra("no_ball", 1),
} as const satisfies Record<string, Outcome>;
export type AskedOutcome = keyof typeof ASKED;

type Shot = readonly [shot: string, zone: string];

/** A shot and the part of the ground it went to, for each kind of delivery. Commentary uses these. */
export const SHOTS: Record<
  WicketKind | "wide" | "bye" | "leg_bye" | "boundary" | "dot" | "runs",
  Weighted<Shot>
> = {
  bowled: [[["drive", "stumps"], 1], [["defend", "stumps"], 1]],
  caught: [[["loft", "long on"], 1], [["pull", "deep midwicket"], 1], [["cut", "point"], 1], [["edge", "slip"], 1]],
  lbw: [[["flick", "pad"], 1], [["sweep", "pad"], 1]],
  run_out: [[["push", "cover"], 1], [["nudge", "midwicket"], 1]],
  stumped: [[["charge", "keeper"], 1]],
  wide: [[["leave", "wide"], 1]],
  bye: [[["leave", "keeper"], 1]],
  leg_bye: [[["flick", "fine leg"], 1], [["pad", "square leg"], 1]],
  boundary: [
    [["drive", "cover"], 3],
    [["drive", "long off"], 2],
    [["pull", "midwicket"], 3],
    [["cut", "point"], 2],
    [["sweep", "fine leg"], 1],
    [["loft", "long on"], 2],
  ],
  dot: [[["defend", "pitch"], 3], [["leave", "keeper"], 1]],
  runs: [[["push", "cover"], 2], [["nudge", "midwicket"], 2], [["glance", "fine leg"], 1], [["dab", "third man"], 1]],
};
