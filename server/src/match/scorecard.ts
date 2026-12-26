import { scorecardOf, type Scorecards } from "@krikbuzz/shared";
import type pg from "pg";
import { BALL_ROW_COLUMNS, deliveryFromRow, type BallRow } from "./bowl.js";

/** The scorecards of the match in play and of the one before it, or null if there is no such match. */
export async function readScorecards(pool: pg.Pool, matchId: string): Promise<Scorecards | null> {
  const found = await pool.query<{ home: string; away: string; round: number }>("SELECT home, away, round FROM matches WHERE id = $1", [matchId]);
  const match = found.rows[0];
  if (match === undefined) return null;
  const { rows } = await pool.query<BallRow & { round: number; innings: 1 | 2 }>(
    `SELECT round, innings, ${BALL_ROW_COLUMNS} FROM balls WHERE match_id = $1 AND round BETWEEN $2 - 1 AND $2 ORDER BY seq`,
    [matchId, match.round],
  );
  // From the balls and not from rounds.scorecard: jsonb does not keep the order of keys, and so not the batting order.
  const of = (round: number) => rows.filter((row) => row.round === round).map((row) => ({ innings: row.innings, d: deliveryFromRow(row) }));
  const before = of(match.round - 1);
  return {
    scorecard: scorecardOf(match.round, match, of(match.round)),
    last: before.length === 0 ? null : scorecardOf(match.round - 1, match, before),
  };
}
