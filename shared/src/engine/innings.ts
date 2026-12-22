import { MAX_LEGAL_BALLS, MAX_WICKETS } from "./rules.js";
import type { InningsState } from "./types.js";

export type InningsEnd = "target" | "all_out" | "overs";

/**
 * Why the innings is over, or null while it goes on. The target comes first: a run out
 * completing the winning run still wins the match.
 */
export function inningsEnd(state: InningsState): InningsEnd | null {
  if (state.target !== null && state.runs >= state.target) return "target";
  if (state.wickets >= MAX_WICKETS) return "all_out";
  if (state.legalBalls >= MAX_LEGAL_BALLS) return "overs";
  return null;
}

export function assertInningsOpen(state: InningsState): void {
  const end = inningsEnd(state);
  if (end !== null) throw new Error(`the innings has ended (${end})`);
}
