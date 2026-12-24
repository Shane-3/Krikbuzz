import { bucketOf, type MatchEvent } from "@krikbuzz/shared";
import type pg from "pg";
import type { StoredBall } from "../match/bowl.js";
import { leaderboard } from "./leaderboard.js";

/**
 * Tells every fan what the over gave, and then the leaderboard (M4.5). The points are stored by now, so this
 * only reports them. The result goes to everyone and holds no fan's pick, so the WebSocket needs no login:
 * each browser compares it with its own.
 */
export async function announceOver(pool: pg.Pool, ball: StoredBall, tell: (event: MatchEvent) => Promise<void>): Promise<void> {
  if (ball.overEnd === null) return;
  const { matchId, seq: ballSeq, round, innings, over } = ball;
  const { runs } = ball.overEnd;
  await tell({ type: "prediction_result", matchId, ballSeq, round, innings, over, runs, bucket: bucketOf(runs) });
  const entries = await leaderboard(pool, matchId, false);
  if (entries !== null) await tell({ type: "leaderboard", matchId, ballSeq, leaderboard: entries });
}
