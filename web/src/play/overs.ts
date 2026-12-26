import { BALLS_PER_OVER, OVERS_PER_INNINGS, bucketOf, inningsEnd, pointsFor, type InningsState, type Prediction } from "@krikbuzz/shared";
import type { InningsView, LiveMatch } from "../live/match.js";

export interface NextOver {
  innings: 1 | 2;
  /** From 0, as in the API. */
  over: number;
  /** Legal balls left before it. At 0 the next ball starts it, and so locks it. */
  balls: number;
}

/**
 * The one over the page offers, or null when the match has none left. It is only a courtesy: the
 * database decides if an over is still open (M4.1).
 */
export function nextOver({ innings, current }: LiveMatch): NextOver | null {
  const started = current.overs.length;
  if (inningsEnd(current.state) !== null) return innings === 1 ? { innings: 2, over: 0, balls: 0 } : null;
  const balls = started * BALLS_PER_OVER - current.state.legalBalls;
  if (started < OVERS_PER_INNINGS) return { innings, over: started, balls };
  return innings === 1 ? { innings: 2, over: 0, balls } : null;
}

export function lockWords({ balls }: NextOver): string {
  if (balls === 0) return "Locks next ball";
  return `Locks in ${String(balls)} ball${balls === 1 ? "" : "s"}`;
}

export type PickOutcome = { state: "open" | "running" | "not_bowled" } | { state: "scored"; runs: number; points: number };

/**
 * What became of a pick. It is read from the balls and not from the prediction_result message,
 * because a lost ball is always sent again and a lost message is not. The points in the database
 * come from the same two functions.
 */
export function outcomeOf(pick: Pick<Prediction, "innings" | "over" | "bucket">, match: LiveMatch): PickOutcome {
  const innings = inningsOf(match, pick.innings);
  if (innings === null) return { state: "open" };
  const over = innings.overs[pick.over];
  const ended = inningsEnd(innings.state) !== null;
  if (over === undefined) return { state: ended ? "not_bowled" : "open" };
  if (!ended && pick.over >= oversDone(innings.state)) return { state: "running" };
  return { state: "scored", runs: over.runs, points: pointsFor(pick.bucket, bucketOf(over.runs)) };
}

function inningsOf(match: LiveMatch, innings: 1 | 2): InningsView | null {
  if (innings === match.innings) return match.current;
  return innings === 1 ? match.first : null;
}

const oversDone = (state: InningsState) => Math.floor(state.legalBalls / BALLS_PER_OVER);

/** The pick whose result is news: for the last over that was done, until the one after it is done too. */
export function freshPick(picks: readonly Prediction[], match: LiveMatch): { pick: Prediction; outcome: PickOutcome } | null {
  const { overs, state } = match.current;
  const last = inningsEnd(state) === null ? oversDone(state) - 1 : overs.length - 1;
  const breakJustOver = match.first !== null && last < 0;
  for (const pick of picks.toReversed()) {
    const outcome = outcomeOf(pick, match);
    if (outcome.state !== "scored" && outcome.state !== "not_bowled") continue;
    const isLast = pick.innings === match.innings && pick.over >= last;
    if (isLast || (breakJustOver && pick.innings === 1 && pick.over >= (match.first?.overs.length ?? 0) - 1)) return { pick, outcome };
  }
  return null;
}

/** The sentence below the wall: the last result, or else what can be done now. */
export function gameLine(match: LiveMatch, picks: readonly Prediction[]): string {
  const fresh = freshPick(picks, match);
  if (fresh !== null) return resultWords(fresh.pick, fresh.outcome);
  const next = nextOver(match);
  if (next === null) return "Predict again when the next match begins.";
  const over = `over ${String(next.over + 1)}${next.innings === match.innings ? "" : " of the second innings"}`;
  const pick = pickFor(picks, next);
  if (pick !== undefined) return `You picked ${pick.bucket} for ${over}. 10 points if you are right, 3 if you are one band away.`;
  return `How many runs will ${over} give? 10 points for the right band, 3 for the one beside it.`;
}

export function resultWords(pick: Prediction, outcome: PickOutcome): string {
  const over = `Over ${String(pick.over + 1)}`;
  if (outcome.state !== "scored") return `${over} was not bowled, so your pick does not count.`;
  return `${over} gave ${String(outcome.runs)}. You picked ${pick.bucket}: ${String(outcome.points)} points.`;
}

export function pickFor(picks: readonly Prediction[], { innings, over }: { innings: 1 | 2; over: number }): Prediction | undefined {
  return picks.find((pick) => pick.innings === innings && pick.over === over);
}
