import { BALLS_PER_OVER, describeBall, inningsEnd, surname, type Prediction, type WicketKind } from "@krikbuzz/shared";
import { sideBatting, type LiveMatch } from "../live/match.js";
import { freshPick, resultWords } from "../play/overs.js";

const OUT: Record<WicketKind, string> = { bowled: "bowled", caught: "caught", lbw: "lbw", run_out: "run out", stumped: "stumped" };

/**
 * What a screen reader hears after a ball: wickets, fours, sixes, over ends and what a pick gave, in whole sentences.
 * Null for the rest, because a sentence every 2.5 seconds would leave no room for anything else, unless the fan asks for `every` ball.
 */
export function announcement(match: LiveMatch, picks: readonly Prediction[], every = false): string | null {
  const ball = match.balls.at(-1);
  if (ball === undefined) return null;
  const { state } = match.current;
  const runsOf = (name: string) => String(state.batters[name]?.runs ?? 0);
  const said: string[] = [];
  if (ball.wicket !== null) said.push(`Wicket. ${surname(ball.wicket.playerOut)} ${OUT[ball.wicket.kind]} for ${runsOf(ball.wicket.playerOut)}.`);
  else if (ball.runs.bat === 4 || ball.runs.bat === 6) said.push(`${ball.runs.bat === 4 ? "Four" : "Six"}. ${surname(ball.batter)} has ${runsOf(ball.batter)}.`);
  const overDone = ball.legal && state.legalBalls % BALLS_PER_OVER === 0;
  if (overDone) {
    said.push(`End of over ${String(ball.over + 1)}, ${String(state.overRuns)} run${state.overRuns === 1 ? "" : "s"}.`);
  }
  if (said.length === 0 && every) said.push(describeBall(ball));
  if (said.length === 0) return null;
  said.push(`${match[sideBatting(match)]} ${String(state.runs)} for ${String(state.wickets)}.`);
  const fresh = overDone || inningsEnd(state) !== null ? freshPick(picks, match) : null;
  if (fresh !== null) said.push(resultWords(fresh.pick, fresh.outcome));
  return said.join(" ");
}
