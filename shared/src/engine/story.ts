import { applyBall, emptyInnings, totalRuns } from "./score.js";
import type { Delivery, InningsState, Wicket } from "./types.js";

/** The runs made while two batters were together. */
export interface Stand {
  batters: readonly [string, string];
  /** All runs, extras included, as the score counts them. */
  runs: number;
  /** Balls faced by either of them: every delivery except a wide. */
  balls: number;
  /** False once one of them is out. */
  open: boolean;
}

export interface OverBowled {
  bowler: string;
  runs: number;
  wickets: number;
  complete: boolean;
}

/** A wicket, with the score just after it. */
export interface Fall {
  wicket: Wicket;
  bowler: string;
  runs: number;
  wickets: number;
  legalBalls: number;
}

/** What the state of an innings no longer shows, because it holds only totals. */
export interface InningsStory {
  state: InningsState;
  /** From over 0, up to the one in play. */
  overs: readonly OverBowled[];
  stands: readonly Stand[];
  falls: readonly Fall[];
}

export function storyOf(deliveries: readonly Delivery[], target: number | null = null): InningsStory {
  return deliveries.reduce(nextStory, { state: emptyInnings(target), overs: [], stands: [], falls: [] });
}

function nextStory({ state: before, overs, stands, falls }: InningsStory, d: Delivery): InningsStory {
  const state = applyBall(before, d);
  const { runs, wickets, legalBalls } = state;
  return {
    state,
    overs: nextOvers(overs, before, state, d),
    stands: nextStands(stands, d),
    falls: d.wicket === null ? falls : [...falls, { wicket: d.wicket, bowler: d.bowler, runs, wickets, legalBalls }],
  };
}

function nextOvers(overs: readonly OverBowled[], before: InningsState, state: InningsState, d: Delivery): readonly OverBowled[] {
  // No current bowler means that this ball starts an over.
  const starts = before.bowling.current === null;
  const wickets = (starts ? 0 : (overs.at(-1)?.wickets ?? 0)) + (d.wicket === null ? 0 : 1);
  const over = { bowler: d.bowler, runs: state.overRuns, wickets, complete: state.bowling.current === null };
  return [...(starts ? overs : overs.slice(0, -1)), over];
}

function nextStands(stands: readonly Stand[], d: Delivery): readonly Stand[] {
  const last = stands.at(-1);
  const stand = last?.open === true ? last : { batters: [d.batter, d.nonStriker] as const, runs: 0, balls: 0 };
  const next = {
    batters: stand.batters,
    runs: stand.runs + totalRuns(d),
    balls: stand.balls + (d.extraType === "wide" ? 0 : 1),
    open: d.wicket === null,
  };
  return [...(last?.open === true ? stands.slice(0, -1) : stands), next];
}
