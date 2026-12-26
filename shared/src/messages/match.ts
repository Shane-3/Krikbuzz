import type { Scorecard } from "../engine/scorecard.js";
import type { BallMessage } from "./ball.js";

export interface MatchInfo {
  id: string;
  home: string;
  away: string;
  status: string;
  round: number;
  /** The seq of the latest ball. */
  lastSeq: number;
}

/**
 * GET /api/matches/:id: what a page needs to draw the match in one go. It holds balls and no score,
 * because the page runs them through the engine, as the server does. The page then joins the live
 * stream after the last of these balls, or after `lastSeq` if there are none.
 */
export interface MatchSnapshot {
  match: MatchInfo;
  /** How the round before this one ended, such as "Falcons won by 3 wickets". */
  lastResult: string | null;
  /** Every ball of the round in play, from its first. */
  balls: BallMessage[];
}

/** GET /api/matches/:id/scorecard */
export interface Scorecards {
  /** The match in play, or the one that has just ended until the next begins. */
  scorecard: Scorecard;
  /** The match before it. Null in the first one. */
  last: Scorecard | null;
}
