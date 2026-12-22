import { runsRun } from "./crease.js";
import type { Delivery, InningsState, WicketKind } from "./types.js";

const EVERY_KIND: WicketKind[] = ["bowled", "caught", "lbw", "run_out", "stumped"];

/**
 * The ways a batter can be out on this delivery. The simulator picks from this list, and applyBall
 * rejects anything outside it.
 */
export function possibleWickets(freeHit: boolean, d: Delivery): WicketKind[] {
  // Once runs have been run, only a run out can end the ball. A free hit allows only a run out.
  if (freeHit || runsRun(d) > 0) return ["run_out"];
  switch (d.extraType) {
    case null:
      return EVERY_KIND;
    case "wide":
      return ["stumped", "run_out"];
    default:
      // A no-ball, and a bye or leg bye (which always has runs run).
      return ["run_out"];
  }
}

export function assertWicket(state: InningsState, d: Delivery): void {
  if (d.wicket === null) return;
  if (!possibleWickets(state.freeHit, d).includes(d.wicket.kind)) {
    const why = state.freeHit ? "on a free hit" : "on this delivery";
    throw new Error(`a batter cannot be out ${d.wicket.kind} ${why}`);
  }
}

/** A no-ball gives a free hit. A wide or no-ball bowled on a free hit carries it to the next ball. */
export function nextFreeHit(state: InningsState, d: Delivery): boolean {
  return d.extraType === "no_ball" || (state.freeHit && d.extraType === "wide");
}
