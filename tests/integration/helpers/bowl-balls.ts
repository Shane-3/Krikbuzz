import { ballMessage, mulberry32, type BallMessage } from "@krikbuzz/shared";
import type pg from "pg";
import { storeBall } from "../../../server/src/match/bowl.js";
import { finishRound, rebuildMatch } from "../../../server/src/match/rounds.js";
import { applyToMatch, inningsOf, nextDelivery, overEndOf } from "../../../server/src/match/simulator.js";

/**
 * Bowls `count` balls of the demo match, as the live loop does but without waiting, and returns
 * the message each ball had at the moment it was bowled. Seeded, so every run bowls the same balls.
 */
export async function bowlBalls(pool: pg.Pool, count: number, seed = 7): Promise<BallMessage[]> {
  const rand = mulberry32(seed);
  let loaded = await rebuildMatch(pool, "demo");
  const messages: BallMessage[] = [];
  for (let i = 0; i < count; i++) {
    const ball = nextDelivery(loaded.match, rand);
    const match = applyToMatch(loaded.match, ball);
    const stored = await storeBall(pool, loaded.lastSeq, {
      matchId: "demo",
      round: loaded.round,
      ...ball,
      overEnd: overEndOf(match, ball.innings),
    });
    messages.push(ballMessage(stored, inningsOf(match, ball.innings)));
    loaded = { ...loaded, match, lastSeq: stored.seq };
    if (match.ended) {
      await finishRound(pool, "demo", loaded.round, match);
      loaded = await rebuildMatch(pool, "demo");
    }
  }
  return messages;
}
