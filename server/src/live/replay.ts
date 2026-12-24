import type { BallMessage } from "@krikbuzz/shared";
import type pg from "pg";
import { ballsSince } from "../match/feed.js";

export interface Replay {
  /** The latest ball when the balls were read. */
  latest: number;
  /** True if `balls` does not carry on from `since`, so the client must forget what it has. */
  reset: boolean;
  balls: BallMessage[];
}

/** Null if there is no such match. */
export type ReadReplay = (matchId: string, since: number) => Promise<Replay | null>;

export async function readReplay(pool: pg.Pool, matchId: string, since: number): Promise<Replay | null> {
  const match = await pool.query<{ last_seq: string }>("SELECT last_seq FROM matches WHERE id = $1", [matchId]);
  const row = match.rows[0];
  if (row === undefined) return null;
  const lastSeq = Number(row.last_seq);
  // A ball is stored before it is sent, so no client is ahead of the database unless the database was
  // started again. Every live ball would then look old to it, and it would show nothing.
  const ahead = since > lastSeq;
  const feed = await ballsSince(pool, matchId, ahead ? 0 : since);
  const balls = feed?.balls ?? [];
  // A ball may have been stored between the two reads.
  return { latest: Math.max(lastSeq, balls.at(-1)?.seq ?? 0), reset: ahead || feed?.truncated === true, balls };
}
