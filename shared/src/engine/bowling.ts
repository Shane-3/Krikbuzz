import { MAX_BALLS_PER_BOWLER, MAX_OVERS_PER_BOWLER } from "./rules.js";
import type { Bowling, Delivery, InningsState } from "./types.js";

/** Not the bowler of the last over, and fewer than 4 overs bowled. The simulator asks this when choosing a bowler. */
export function canBowlNextOver(state: InningsState, bowler: string): boolean {
  const bowled = state.bowlers[bowler]?.legalBalls ?? 0;
  return bowler !== state.bowling.previous && bowled < MAX_BALLS_PER_BOWLER;
}

export function assertBowler(state: InningsState, d: Delivery): void {
  const { current, previous } = state.bowling;
  if (current !== null) {
    if (d.bowler !== current) throw new Error(`${current} is bowling this over, not ${d.bowler}`);
    return;
  }
  if (d.bowler === previous) throw new Error(`${d.bowler} bowled the last over`);
  if (!canBowlNextOver(state, d.bowler)) {
    throw new Error(`${d.bowler} has bowled ${String(MAX_OVERS_PER_BOWLER)} overs`);
  }
}

export function nextBowling(state: InningsState, d: Delivery, overEnded: boolean): Bowling {
  return overEnded ? { current: null, previous: d.bowler } : { current: d.bowler, previous: state.bowling.previous };
}
