import { isLegal, OVERS_PER_INNINGS, type Delivery, type WicketKind } from "@krikbuzz/shared";
import type pg from "pg";
import { scoreOver } from "../play/scoring.js";

/** What the engine says when a ball ends its over. */
export interface OverEnd {
  /** All runs of the over. */
  runs: number;
  inningsEnded: boolean;
}

/** A delivery and where it sits in the match. The engine has already accepted it. */
export interface BallToStore {
  matchId: string;
  round: number;
  innings: 1 | 2;
  /** Counted from 0, so over 12 is the thirteenth over. */
  over: number;
  /** Position in the over, counting wides and no-balls, from 1. */
  delivery: number;
  d: Delivery;
  shot: string | null;
  zone: string | null;
  /** Null while the over goes on. Required, so no caller can store a ball and forget the predictions. */
  overEnd: OverEnd | null;
}

export interface StoredBall extends BallToStore {
  seq: number;
  /** When the ball was committed, as an ISO string. */
  ts: string;
}

/** Thrown when last_seq is not what this process expected: another leader has written since. */
export class StaleLeaderError extends Error {
  constructor(matchId: string, expectedSeq: number) {
    super(`match ${matchId} is no longer at seq ${String(expectedSeq)}`);
    this.name = "StaleLeaderError";
  }
}

/**
 * Commit first, publish second (M2.1). If storing fails, nothing is published.
 * If publishing fails, the ball is still stored; hubs repair a missed ball from the database (M3.6).
 */
export async function bowl(
  pool: pg.Pool,
  expectedSeq: number,
  ball: BallToStore,
  publish: (stored: StoredBall) => void | Promise<void>,
): Promise<StoredBall> {
  const stored = await storeBall(pool, expectedSeq, ball);
  await publish(stored);
  return stored;
}

/**
 * One transaction: move the match on by exactly one seq, insert the ball with that seq (M2.2), and score the
 * predictions if the over has ended (M4.4).
 */
export async function storeBall(pool: pg.Pool, expectedSeq: number, ball: BallToStore): Promise<StoredBall> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // This UPDATE locks the match row, which a prediction must also lock (M4.1), and is the
    // stale-leader fence: it matches no row unless last_seq is still what this process expects.
    const moved = await client.query<{ last_seq: string }>(
      `UPDATE matches SET last_seq = last_seq + 1, round = $3, innings = $4, over_no = $5
       WHERE id = $1 AND last_seq = $2
       RETURNING last_seq`,
      [ball.matchId, expectedSeq, ball.round, ...positionAfter(ball)],
    );
    const row = moved.rows[0];
    if (row === undefined) throw new StaleLeaderError(ball.matchId, expectedSeq);
    // pg returns bigint as a string, because JavaScript numbers lose precision above 2^53.
    // At one ball every 2.5 s that limit is millions of years away, so a number is safe here.
    const seq = Number(row.last_seq);

    const inserted = await client.query<{ created_at: Date }>(
      `INSERT INTO balls (match_id, seq, round, innings, over_no, delivery, legal, batter, non_striker, bowler,
                          runs_bat, runs_extra, extra_type, bye_type, wicket_kind, player_out, fielder, shot, zone)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
       RETURNING created_at`,
      [
        ball.matchId,
        seq,
        ball.round,
        ball.innings,
        ball.over,
        ball.delivery,
        isLegal(ball.d),
        ball.d.batter,
        ball.d.nonStriker,
        ball.d.bowler,
        ball.d.runs.bat,
        ball.d.runs.extras,
        ball.d.extraType,
        ball.d.byeType,
        ball.d.wicket?.kind ?? null,
        ball.d.wicket?.playerOut ?? null,
        ball.d.wicket?.fielder ?? null,
        ball.shot,
        ball.zone,
      ],
    );
    if (ball.overEnd !== null) await scoreOver(client, { ...ball, ...ball.overEnd });
    await client.query("COMMIT");
    return { ...ball, seq, ts: (inserted.rows[0]?.created_at ?? new Date()).toISOString() };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * The innings and the last over that no prediction may be made for any more. An innings that ends early closes
 * all its overs at once; waiting for the next ball would accept picks for overs that will never be bowled.
 */
function positionAfter({ innings, over, overEnd }: BallToStore): [innings: number, over: number] {
  if (overEnd?.inningsEnded !== true) return [innings, over];
  return innings === 1 ? [2, -1] : [2, OVERS_PER_INNINGS - 1];
}

/** Where the match stands in the database. A restarted process starts from here, not from memory. */
export async function lastSeq(pool: pg.Pool, matchId: string): Promise<number> {
  const result = await pool.query<{ last_seq: string }>("SELECT last_seq FROM matches WHERE id = $1", [matchId]);
  const row = result.rows[0];
  if (row === undefined) throw new Error(`no match ${matchId}`);
  return Number(row.last_seq);
}

/** The columns of a stored ball that describe the delivery. */
export interface BallRow {
  batter: string;
  non_striker: string;
  bowler: string;
  runs_bat: number;
  runs_extra: number;
  extra_type: string | null;
  bye_type: string | null;
  wicket_kind: string | null;
  player_out: string | null;
  fielder: string | null;
}

export const BALL_ROW_COLUMNS =
  "batter, non_striker, bowler, runs_bat, runs_extra, extra_type, bye_type, wicket_kind, player_out, fielder";

/**
 * The reverse of the INSERT in storeBall. The text columns are cast to the engine's types: the
 * CHECK constraints on balls allow no other values, and the engine re-checks every ball it applies.
 */
export function deliveryFromRow(row: BallRow): Delivery {
  return {
    batter: row.batter,
    nonStriker: row.non_striker,
    bowler: row.bowler,
    runs: { bat: row.runs_bat, extras: row.runs_extra },
    extraType: row.extra_type as Delivery["extraType"],
    byeType: row.bye_type as Delivery["byeType"],
    wicket:
      row.wicket_kind === null || row.player_out === null
        ? null
        : { kind: row.wicket_kind as WicketKind, playerOut: row.player_out, fielder: row.fielder },
  };
}
