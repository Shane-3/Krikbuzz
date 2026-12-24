import type { Bucket, Prediction } from "@krikbuzz/shared";
import pg from "pg";

export interface Pick {
  innings: 1 | 2;
  over: number;
  bucket: Bucket;
}

/** Where the match is. `over` is the last one that has started, or -1 before the first ball. */
export interface Position {
  innings: 1 | 2;
  over: number;
}

export type Outcome =
  | { kind: "stored"; prediction: Prediction }
  | { kind: "already_predicted" }
  | { kind: "locked"; position: Position }
  | { kind: "no_match" };

/** The fan's picks in the round in play, in the order of play, or null if there is no such match. */
export async function picksOf(pool: pg.Pool, userId: string, matchId: string): Promise<Prediction[] | null> {
  const match = await pool.query<{ round: number }>("SELECT round FROM matches WHERE id = $1", [matchId]);
  const round = match.rows[0]?.round;
  if (round === undefined) return null;
  const result = await pool.query<Omit<Prediction, "id"> & { id: string }>(
    `SELECT id, match_id AS "matchId", round, innings, over_no AS over, bucket, status, points
     FROM predictions WHERE user_id = $1 AND match_id = $2 AND round = $3 ORDER BY innings, over_no`,
    [userId, matchId, round],
  );
  return result.rows.map((row) => ({ ...row, id: Number(row.id) }));
}

const UNIQUE_VIOLATION = "23505";

/**
 * The database decides, in one statement, whether the over has started (M4.1). storeBall updates the match
 * row that this locks. So while a ball is being stored the prediction waits, then checks the new position;
 * and while a prediction is being stored the ball waits. No clocks are compared.
 * The unique constraint allows one prediction for each fan, over and round (M4.2).
 */
export async function placePrediction(pool: pg.Pool, userId: string, matchId: string, pick: Pick): Promise<Outcome> {
  try {
    const result = await pool.query<{ id: string; round: number }>(
      `INSERT INTO predictions (user_id, match_id, round, innings, over_no, bucket)
       SELECT $1, m.id, m.round, $3, $4, $5
       FROM matches m
       WHERE m.id = $2 AND m.status = 'live' AND ($3::smallint, $4::smallint) > (m.innings, m.over_no)
       FOR SHARE OF m
       RETURNING id, round`,
      [userId, matchId, pick.innings, pick.over, pick.bucket],
    );
    const row = result.rows[0];
    if (row !== undefined) {
      return { kind: "stored", prediction: { id: Number(row.id), matchId, round: row.round, ...pick, status: "open", points: 0 } };
    }
  } catch (error) {
    if (error instanceof pg.DatabaseError && error.code === UNIQUE_VIOLATION) return { kind: "already_predicted" };
    throw error;
  }
  // Nothing was stored. This second look only chooses the words of the answer.
  const match = await pool.query<Position>("SELECT innings, over_no AS over FROM matches WHERE id = $1", [matchId]);
  const position = match.rows[0];
  return position === undefined ? { kind: "no_match" } : { kind: "locked", position };
}
