import { assertBowler, nextBowling } from "./bowling.js";
import { assertCrease, nextCrease } from "./crease.js";
import { updateBatters, updateBowlers, updateExtras } from "./figures.js";
import { assertInningsOpen } from "./innings.js";
import { BALLS_PER_OVER } from "./rules.js";
import type { Delivery, InningsState } from "./types.js";
import { assertWicket, nextFreeHit } from "./wickets.js";

/** A new innings. Pass the target (runs needed to win) for the second innings. */
export function emptyInnings(target: number | null = null): InningsState {
  return {
    target,
    freeHit: false,
    crease: { striker: null, nonStriker: null },
    bowling: { current: null, previous: null },
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    overRuns: 0,
    batters: {},
    bowlers: {},
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
  };
}

/** Wides and no-balls are bowled again, so they are not legal balls (M2.3). */
export function isLegal(d: Delivery): boolean {
  return d.extraType !== "wide" && d.extraType !== "no_ball";
}

/** All runs, extras included. */
export function totalRuns(d: Delivery): number {
  return d.runs.bat + d.runs.extras;
}

export function applyBall(state: InningsState, d: Delivery): InningsState {
  assertInningsOpen(state);
  assertPossible(d);
  assertCrease(state, d);
  assertBowler(state, d);
  assertWicket(state, d);

  const legal = isLegal(d);
  const legalBalls = state.legalBalls + (legal ? 1 : 0);
  const overEnded = legal && legalBalls % BALLS_PER_OVER === 0;
  return {
    target: state.target,
    freeHit: nextFreeHit(state, d),
    crease: nextCrease(d, overEnded),
    bowling: nextBowling(state, d, overEnded),
    runs: state.runs + totalRuns(d),
    wickets: state.wickets + (d.wicket === null ? 0 : 1),
    legalBalls,
    // No current bowler means this ball starts an over.
    overRuns: (state.bowling.current === null ? 0 : state.overRuns) + totalRuns(d),
    batters: updateBatters(state.batters, d),
    bowlers: updateBowlers(state.bowlers, d, legal),
    extras: updateExtras(state.extras, d),
  };
}

/** Overs count legal balls only: 87 legal balls is "14.3" (M2.4). */
export function formatOvers(legalBalls: number): string {
  return `${String(Math.floor(legalBalls / BALLS_PER_OVER))}.${String(legalBalls % BALLS_PER_OVER)}`;
}

/** Runs x 6 / legal balls, to 2 decimal places; 0 before the first legal ball (M2.5). */
export function runRate(runs: number, legalBalls: number): number {
  if (legalBalls === 0) return 0;
  // Rounding runs x 600 / balls keeps the division on whole numbers, so 0.025 reliably becomes 0.03.
  return Math.round((runs * 600) / legalBalls) / 100;
}

// Mirrors the CHECK constraints on the balls table, so a bad delivery fails here before it reaches the database.
function assertPossible(d: Delivery): void {
  const { bat, extras } = d.runs;
  if (!isWhole(bat, 0, 6)) throw new Error(`bat runs must be a whole number from 0 to 6, got ${String(bat)}`);
  if (!isWhole(extras, 0, 7)) throw new Error(`extras must be a whole number from 0 to 7, got ${String(extras)}`);

  if (d.byeType !== null && (d.extraType !== "no_ball" || bat !== 0)) {
    throw new Error("byeType is only for byes or leg byes off a no-ball, with no bat runs");
  }
  if (d.extraType !== null && d.extraType !== "no_ball" && bat !== 0) {
    throw new Error(`a ${d.extraType} cannot score bat runs`);
  }
  if (d.extraType === null && extras !== 0) {
    throw new Error("extras need an extraType");
  }
  if (d.extraType !== null && extras < 1) {
    throw new Error(`a ${d.extraType} gives at least 1 extra`);
  }
  if (d.byeType !== null && extras < 2) {
    throw new Error("byeType needs at least 1 bye on top of the no-ball run");
  }
  if (d.extraType === "no_ball" && d.byeType === null && extras !== 1) {
    throw new Error("a no-ball without byes has exactly 1 extra");
  }
  if (d.batter === d.nonStriker) {
    throw new Error("the batter and non-striker must be different players");
  }
  if (d.wicket !== null && d.wicket.playerOut !== d.batter && d.wicket.playerOut !== d.nonStriker) {
    throw new Error("only a batter at the crease can be out");
  }
  if (d.wicket !== null && d.wicket.kind !== "run_out" && d.wicket.playerOut !== d.batter) {
    throw new Error(`only the striker can be out ${d.wicket.kind}`);
  }
}

function isWhole(n: number, min: number, max: number): boolean {
  return Number.isInteger(n) && n >= min && n <= max;
}
