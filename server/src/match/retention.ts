import type pg from "pg";

/** The round in play and the 5 before it: about 1,400 balls, or one hour (ARCHITECTURE.md section 5). */
export const KEPT_ROUNDS = 6;

/**
 * Deletes the balls of rounds that are too old to keep. The rounds stay, with their result and scorecard.
 * Only whole rounds go, because a score is worked out by running its round from the first ball.
 * It removes everything old and not just one round, so a clean-up that failed is made good by the next.
 */
export async function dropOldRounds(pool: pg.Pool, matchId: string, currentRound: number, kept = KEPT_ROUNDS): Promise<void> {
  await pool.query("DELETE FROM balls WHERE match_id = $1 AND round <= $2", [matchId, currentRound - kept]);
}
