import { ballMessage, inningsEnd, type BallMessage, type Random, type RoundEndMessage } from "@krikbuzz/shared";
import type pg from "pg";
import { bowl, StaleLeaderError, type StoredBall } from "./bowl.js";
import type { AskedOutcome } from "./odds.js";
import { rebuildMatch, resultOf, type LoadedMatch } from "./rounds.js";
import { applyToMatch, inningsOf, nextDelivery, overEndOf } from "./simulator.js";

/** Each loss is a ball that someone else has stored, and one admin can bowl 30 in a minute, back to back. */
const MAX_TRIES = 31;

export interface BowlOptions {
  pool: pg.Pool;
  matchId: string;
  publish: (ball: BallMessage) => void | Promise<void>;
  /** Called with every ball, after it is published. Nothing waits for it, so it may be slow (M6.2). */
  onBall?: (ball: BallMessage) => Promise<void>;
  /** Called with the last ball of each over, after it is published. Nothing waits for it. */
  onOverEnd?: (ball: StoredBall) => Promise<void>;
  /** Called with the last ball of each innings, after it is published. Nothing waits for it, so it may be slow. */
  onInningsEnd?: (ball: BallMessage) => Promise<void>;
  /** Called after the last ball of a match, once the match is closed. Nothing waits for it. */
  onRoundEnd?: (message: RoundEndMessage) => Promise<void>;
  onError: (error: unknown) => void;
}

/**
 * Bowls the next ball of the match, for the leader and for an admin (M1.3). `known` is the match as the
 * caller last saw it, or null to read it. If someone else has bowled since, the fence in storeBall refuses
 * the ball. The match is then read again and the ball after theirs is bowled at once: waiting for the next
 * tick would leave a gap of up to two ticks, which is over the limit of 3 s.
 */
export async function bowlNext(options: BowlOptions, known: LoadedMatch | null, rand: Random, asked?: AskedOutcome): Promise<{ ball: BallMessage; after: LoadedMatch }> {
  let loaded = known;
  for (let tries = 1; ; tries++) {
    const now = loaded ?? (await rebuildMatch(options.pool, options.matchId));
    try {
      return await bowlFrom(options, now, rand, asked);
    } catch (error) {
      if (!(error instanceof StaleLeaderError) || tries === MAX_TRIES) throw error;
      loaded = null;
    }
  }
}

async function bowlFrom(options: BowlOptions, { round, match, lastSeq }: LoadedMatch, rand: Random, asked?: AskedOutcome) {
  const { pool, matchId, onBall, onOverEnd, onInningsEnd, onRoundEnd, onError } = options;
  const planned = nextDelivery(match, rand, asked);
  // The engine accepts the ball before it is stored, so the database never holds a ball it would reject.
  const next = applyToMatch(match, planned);
  const message = (stored: StoredBall) => ballMessage(stored, inningsOf(next, stored.innings));
  const stored = await bowl(pool, lastSeq, { matchId, round, ...planned, overEnd: overEndOf(next, planned.innings) }, async (ball) => {
    try {
      await options.publish(message(ball));
    } catch (error) {
      // It must not fail the ball, which is stored: hubs repair a missed one (M3.6).
      onError(error);
    }
  });
  const sent = message(stored);
  void onBall?.(sent).catch(onError);
  if (stored.overEnd !== null) void onOverEnd?.(stored).catch(onError);
  if (inningsEnd(inningsOf(next, stored.innings)) !== null) void onInningsEnd?.(sent).catch(onError);

  // rebuildMatch closes a match that has ended and opens the next one, so the next ball follows without a pause.
  const after = next.ended ? await rebuildMatch(pool, matchId) : { round, match: next, lastSeq: stored.seq };
  // Only now, so that a fan who asks for the scorecard at once finds this match as the last one.
  if (next.ended) void onRoundEnd?.({ type: "round_end", matchId, ballSeq: stored.seq, round, result: resultOf(next) }).catch(onError);
  return { ball: sent, after };
}
