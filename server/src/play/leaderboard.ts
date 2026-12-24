import type pg from "pg";

export interface LeaderboardEntry {
  rank: number;
  /** Names can repeat, so a client finds its own row by this. */
  userId: string;
  name: string;
  points: number;
  /** How many of the fan's predictions have been scored. */
  predictions: number;
}

const LEADERBOARD_SIZE = 100;

/**
 * Fans with at least one scored prediction, best first. rank() gives a tie the same rank and skips the next
 * (M4.5). An admin can bowl balls and so influence an over, and is left out.
 */
export async function leaderboard(pool: pg.Pool, matchId: string, currentRoundOnly: boolean): Promise<LeaderboardEntry[] | null> {
  const known = await pool.query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
  if (known.rowCount === 0) return null;
  const result = await pool.query<LeaderboardEntry>(
    `SELECT rank() OVER (ORDER BY sum(p.points) DESC)::int AS rank, u.id AS "userId", u.name,
            sum(p.points)::int AS points, count(*)::int AS predictions
     FROM predictions p
     JOIN users u ON u.id = p.user_id
     JOIN matches m ON m.id = p.match_id
     WHERE p.match_id = $1 AND p.status = 'scored' AND u.role <> 'admin' AND (NOT $2 OR p.round = m.round)
     GROUP BY u.id
     ORDER BY points DESC, u.name, u.id
     LIMIT ${String(LEADERBOARD_SIZE)}`,
    [matchId, currentRoundOnly],
  );
  return result.rows;
}
