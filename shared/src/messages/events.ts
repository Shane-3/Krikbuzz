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

/** The line said about one ball. It follows its ball by a moment, or by up to 5 s if an AI writes it. */
export interface CommentaryMessage {
  type: "commentary";
  matchId: string;
  ballSeq: number;
  text: string;
  /** `live`: an AI wrote it for this ball. `bank`: chosen from lines written before. `template`: the bare facts. */
  source: "live" | "bank" | "template";
}

/** Who won. It follows the last ball of a match, once the next match is open. */
export interface RoundEndMessage {
  type: "round_end";
  matchId: string;
  ballSeq: number;
  round: number;
  /** Such as "Falcons won by 3 wickets". */
  result: string;
}

/** What an innings was about. It follows the last ball of the innings by a moment, or by some seconds if an AI words it. */
export interface SummaryMessage {
  type: "summary";
  matchId: string;
  /** The ball that ended the innings. */
  ballSeq: number;
  round: number;
  innings: 1 | 2;
  /** The score, and what the other side needs or who won. */
  summary: string;
  highlights: [string, string, string];
  /** Code chooses the highlights and counts every number. `live`: an AI worded them. `template`: code did. */
  source: "live" | "template";
}

/** Everything sent to all fans of a match that is not a ball. Unlike a ball, a lost one is not repaired. */
export type MatchEvent = PredictionResultMessage | LeaderboardMessage | RoundEndMessage | SummaryMessage | ChatMessage | CommentaryMessage;
