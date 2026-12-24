import { ballMessage, type BallMessage } from "@krikbuzz/shared";
import type pg from "pg";
import { BALL_ROW_COLUMNS, deliveryFromRow, type BallRow } from "./bowl.js";
import { teamsForRound } from "./rounds.js";
import { applyToMatch, inningsOf, newMatch, type MatchState } from "./simulator.js";

interface FeedRow extends BallRow {
  seq: string;
  round: number;
  innings: 1 | 2;
  over_no: number;
  delivery: number;
  shot: string | null;
  zone: string | null;
  created_at: Date;
}

export interface Feed {
  balls: BallMessage[];
  /** True if balls after `since` have been deleted, so `balls` does not carry on from it. */
  truncated: boolean;
}

/**
 * Every stored ball after `since`, as ball messages in seq order, or null if there is no such match.
 * The balls table holds no score, so each round needed is run through the engine from its first
 * ball, and only the balls after `since` are returned.
 */
export async function ballsSince(pool: pg.Pool, matchId: string, since: number): Promise<Feed | null> {
  const known = await pool.query("SELECT 1 FROM matches WHERE id = $1", [matchId]);
  if (known.rowCount === 0) return null;

  const first = await pool.query<{ round: number }>(
    "SELECT round FROM balls WHERE match_id = $1 AND seq > $2 ORDER BY seq LIMIT 1",
    [matchId, since],
  );
  const fromRound = first.rows[0]?.round;
  if (fromRound === undefined) return { balls: [], truncated: false };

  const rows = await pool.query<FeedRow>(
    `SELECT seq, round, innings, over_no, delivery, shot, zone, created_at, ${BALL_ROW_COLUMNS}
     FROM balls WHERE match_id = $1 AND round >= $2 ORDER BY seq`,
    [matchId, fromRound],
  );

  const messages: BallMessage[] = [];
  let round = 0;
  let match: MatchState | null = null;
  for (const row of rows.rows) {
    if (match === null || row.round !== round) {
      round = row.round;
      match = newMatch(...teamsForRound(round));
    }
    // A stored ball that disagrees with the engine about its innings means the data is wrong: stop.
    if (row.innings !== match.innings) throw new Error(`ball ${row.seq} is in innings ${String(row.innings)}, the engine is in ${String(match.innings)}`);
    const d = deliveryFromRow(row);
    match = applyToMatch(match, { d });
    const seq = Number(row.seq);
    if (seq <= since) continue;
    messages.push(
      ballMessage(
        { seq, matchId, round, innings: row.innings, over: row.over_no, delivery: row.delivery, d, shot: row.shot, zone: row.zone, ts: row.created_at.toISOString() },
        inningsOf(match, row.innings),
      ),
    );
  }
  // Seq has no holes, so a first ball that is not since + 1 means the ones between are gone. This looks at the
  // balls that were read, so a round deleted between the two queries counts too.
  const firstSeq = messages[0]?.seq;
  return { balls: messages, truncated: firstSeq !== undefined && firstSeq > since + 1 };
}
