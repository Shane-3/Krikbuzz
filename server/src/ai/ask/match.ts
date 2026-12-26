import { inningsEnd, storyOf, type Delivery, type InningsStory } from "@krikbuzz/shared";
import type pg from "pg";
import { BALL_ROW_COLUMNS, deliveryFromRow, type BallRow } from "../../match/bowl.js";
import { teamsForRound } from "../../match/rounds.js";

/** An innings that has started, or the chase that is about to. */
export interface PlayedInnings {
  number: 1 | 2;
  batting: string;
  bowling: string;
  story: InningsStory;
}

/** All that an answer can be worked out from. */
export interface MatchSoFar {
  /** The side that bats first, then the other. */
  sides: readonly [string, string];
  /** Empty before the first ball. */
  innings: readonly PlayedInnings[];
  /** How the match before this one ended. */
  lastResult: string | null;
}

/** Runs the deliveries of a round through the engine, which is the only place that adds them up. */
export function matchSoFar(round: number, [first, second]: readonly [readonly Delivery[], readonly Delivery[]], lastResult: string | null): MatchSoFar {
  const [one, two] = teamsForRound(round).map(({ name }) => name) as [string, string];
  const sides = [one, two] as const;
  if (first.length === 0) return { sides, innings: [], lastResult };
  const played = { number: 1, batting: one, bowling: two, story: storyOf(first) } as const;
  if (inningsEnd(played.story.state) === null) return { sides, innings: [played], lastResult };
  const chase = { number: 2, batting: two, bowling: one, story: storyOf(second, played.story.state.runs + 1) } as const;
  return { sides, innings: [played, chase], lastResult };
}

/** The round in play as it is stored now, or null if there is no such match. */
export async function loadMatch(pool: pg.Pool, matchId: string): Promise<MatchSoFar | null> {
  const found = await pool.query<{ round: number; last_result: string | null }>(
    `SELECT m.round, (SELECT result FROM rounds r WHERE r.match_id = m.id AND r.round = m.round - 1) AS last_result
     FROM matches m WHERE m.id = $1`,
    [matchId],
  );
  const match = found.rows[0];
  if (match === undefined) return null;
  const { rows } = await pool.query<BallRow & { innings: 1 | 2 }>(
    `SELECT innings, ${BALL_ROW_COLUMNS} FROM balls WHERE match_id = $1 AND round = $2 ORDER BY seq`,
    [matchId, match.round],
  );
  const of = (innings: 1 | 2) => rows.filter((row) => row.innings === innings).map(deliveryFromRow);
  return matchSoFar(match.round, [of(1), of(2)], match.last_result);
}
