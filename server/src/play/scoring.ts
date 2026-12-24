import { BUCKETS, bucketOf, pointsFor } from "@krikbuzz/shared";
import type pg from "pg";

interface EndedOver {
  matchId: string;
  round: number;
  innings: 1 | 2;
  over: number;
  /** All runs of the over, from the engine. */
  runs: number;
  inningsEnded: boolean;
}

/**
 * Scores the predictions for an over that has just ended. It runs inside the ball's own transaction (M4.4),
 * after that has locked the match row, so every accepted prediction is counted and none can arrive later.
 */
export async function scoreOver(client: pg.PoolClient, ended: EndedOver): Promise<void> {
  const place = [ended.matchId, ended.round, ended.innings, ended.over];
  const actual = bucketOf(ended.runs);
  const points = Object.fromEntries(BUCKETS.map((pick) => [pick, pointsFor(pick, actual)]));
  await client.query(
    `UPDATE predictions SET status = 'scored', points = ($5::jsonb ->> bucket)::smallint
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND over_no = $4 AND status = 'open'`,
    [...place, points],
  );
  if (!ended.inningsEnded) return;
  await client.query(
    `UPDATE predictions SET status = 'void'
     WHERE match_id = $1 AND round = $2 AND innings = $3 AND over_no > $4 AND status = 'open'`,
    place,
  );
}
