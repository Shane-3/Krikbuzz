import type { ChatMessage } from "./chat.js";
import type { Bucket } from "./prediction.js";

export interface LeaderboardEntry {
  rank: number;
  /** Names can repeat, so a client finds its own row by this. */
  userId: string;
  name: string;
  points: number;
  /** How many of the fan's predictions have been scored. */
  predictions: number;
}

/** What an over gave. `ballSeq` is the ball that ended it. */
export interface PredictionResultMessage {
  type: "prediction_result";
  matchId: string;
  ballSeq: number;
  round: number;
  innings: 1 | 2;
  /** From 0, as in the ball message. */
  over: number;
  runs: number;
  bucket: Bucket;
}

/** All rounds, best first, as GET /api/matches/:id/leaderboard gives it. */
export interface LeaderboardMessage {
  type: "leaderboard";
  matchId: string;
  ballSeq: number;
  leaderboard: LeaderboardEntry[];
}

/** Everything sent to all fans of a match that is not a ball. Unlike a ball, a lost one is not repaired. */
export type MatchEvent = PredictionResultMessage | LeaderboardMessage | ChatMessage;
