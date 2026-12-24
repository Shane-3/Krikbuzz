import { matchResult, type MatchResult } from "@krikbuzz/shared";
import type pg from "pg";
import { BALL_ROW_COLUMNS, deliveryFromRow, lastSeq, type BallRow } from "./bowl.js";
import { applyToMatch, newMatch, type MatchState } from "./simulator.js";
import { FALCONS, MARINERS, type Team } from "./teams.js";

/** The side batting first, then the side chasing. They take turns, round by round. */
export function teamsForRound(round: number): readonly [Team, Team] {
  return round % 2 === 1 ? [MARINERS, FALCONS] : [FALCONS, MARINERS];
}

export interface LoadedMatch {
  round: number;
  match: MatchState;
  lastSeq: number;
}

/**
 * Rebuilds the current round by running its stored balls through the engine again. Nothing
 * important lives only in memory, so a restarted process carries on exactly where the last one
 * stopped. Called by the leader before it bowls, when no one else is writing.
 * A round that ended without being closed (a stop between its last ball and finishRound) is closed here.
 */
export async function rebuildMatch(pool: pg.Pool, matchId: string): Promise<LoadedMatch> {
  const round = await currentRound(pool, matchId);
  const balls = await pool.query<BallRow>(
    `SELECT ${BALL_ROW_COLUMNS} FROM balls WHERE match_id = $1 AND round = $2 ORDER BY seq`,
    [matchId, round],
  );
  const [battingFirst, chasing] = teamsForRound(round);
  let match = newMatch(battingFirst, chasing);
  for (const row of balls.rows) match = applyToMatch(match, { d: deliveryFromRow(row) });

  if (match.ended) {
    await finishRound(pool, matchId, round, match);
    return rebuildMatch(pool, matchId);
  }
  return { round, match, lastSeq: await lastSeq(pool, matchId) };
}

/**
 * Closes a finished round with its result and scorecard, opens the next round and puts the
 * match back before over 0, in one transaction. A second call for the same round does nothing.
 */
export async function finishRound(pool: pg.Pool, matchId: string, round: number, match: MatchState): Promise<void> {
  if (!match.ended || match.first === null) throw new Error(`round ${String(round)} has not ended`);
  const result = matchResult(match.first, match.current);
  // At the end of the chase, `batting` is the chasing side and `bowling` the side that batted first.
  const text = describeResult(result, match.bowling.name, match.batting.name);
  const scorecard = { first: match.first, second: match.current, result };

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const closed = await client.query(
      `UPDATE rounds SET result = $3, scorecard = $4, ended_at = now()
       WHERE match_id = $1 AND round = $2 AND ended_at IS NULL`,
      [matchId, round, text, scorecard],
    );
    if (closed.rowCount === 0) {
      await client.query("ROLLBACK");
      return;
    }
    await client.query("INSERT INTO rounds (match_id, round) VALUES ($1, $2) ON CONFLICT DO NOTHING", [matchId, round + 1]);
    await client.query("UPDATE matches SET round = $2, innings = 1, over_no = -1 WHERE id = $1", [matchId, round + 1]);
    // Every over was scored with its last ball, so none should be left. If one is, it must not stay open for ever.
    await client.query("UPDATE predictions SET status = 'void' WHERE match_id = $1 AND round <= $2 AND status = 'open'", [matchId, round]);
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function describeResult(result: MatchResult, battedFirst: string, chased: string): string {
  const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
  switch (result.kind) {
    case "tied":
      return "Match tied";
    case "won_by_runs":
      return `${battedFirst} won by ${plural(result.margin, "run")}`;
    case "won_by_wickets":
      return `${chased} won by ${plural(result.margin, "wicket")}`;
  }
}

async function currentRound(pool: pg.Pool, matchId: string): Promise<number> {
  const result = await pool.query<{ round: number | null }>("SELECT max(round) AS round FROM rounds WHERE match_id = $1", [
    matchId,
  ]);
  const round = result.rows[0]?.round ?? null;
  if (round === null) throw new Error(`match ${matchId} has no rounds`);
  return round;
}
