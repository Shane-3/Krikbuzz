import { formatOvers, isLegal, runRate, totalRuns } from "../engine/score.js";
import type { ByeType, Delivery, ExtraType, InningsState, Wicket } from "../engine/types.js";

/** The team's score after a ball, as the scoreboard shows it. */
export interface Score {
  runs: number;
  wickets: number;
  /** Legal balls as overs, such as "12.3". */
  overs: string;
  runRate: number;
  /** Runs needed to win, in the second innings only. */
  target: number | null;
}

/** The ball message of REQUIREMENTS.md section 1. The same object goes over WebSocket and REST. */
export interface BallMessage {
  type: "ball";
  seq: number;
  matchId: string;
  round: number;
  innings: 1 | 2;
  /** From 0, so over 12 is the thirteenth over. */
  over: number;
  /** The delivery in the over, from 1, counting wides and no-balls, so no two balls of an over share it. */
  ball: number;
  legal: boolean;
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: { bat: number; extras: number; total: number };
  extraType: ExtraType | null;
  byeType: ByeType | null;
  wicket: Wicket | null;
  shot: string | null;
  zone: string | null;
  score: Score;
  ts: string;
}

/** A stored delivery and where it sits in the match. The server's StoredBall has this shape. */
export interface PlacedBall {
  seq: number;
  matchId: string;
  round: number;
  innings: 1 | 2;
  over: number;
  delivery: number;
  d: Delivery;
  shot: string | null;
  zone: string | null;
  ts: string;
}

/**
 * Builds the message for a ball from the innings the engine produced by applying it. Nothing is
 * added up here: the score is read from the engine's state, so there is one definition of it.
 */
export function ballMessage(ball: PlacedBall, after: InningsState): BallMessage {
  const { d } = ball;
  return {
    type: "ball",
    seq: ball.seq,
    matchId: ball.matchId,
    round: ball.round,
    innings: ball.innings,
    over: ball.over,
    ball: ball.delivery,
    legal: isLegal(d),
    batter: d.batter,
    nonStriker: d.nonStriker,
    bowler: d.bowler,
    runs: { bat: d.runs.bat, extras: d.runs.extras, total: totalRuns(d) },
    extraType: d.extraType,
    byeType: d.byeType,
    wicket: d.wicket,
    shot: ball.shot,
    zone: ball.zone,
    score: {
      runs: after.runs,
      wickets: after.wickets,
      overs: formatOvers(after.legalBalls),
      runRate: runRate(after.runs, after.legalBalls),
      target: after.target,
    },
    ts: ball.ts,
  };
}

/** The delivery a message was made from, so a client can run it through the same engine as the server. */
export function deliveryOf(ball: BallMessage): Delivery {
  const { batter, nonStriker, bowler, runs, extraType, byeType, wicket } = ball;
  return { batter, nonStriker, bowler, runs: { bat: runs.bat, extras: runs.extras }, extraType, byeType, wicket };
}
