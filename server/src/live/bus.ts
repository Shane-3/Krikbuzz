import type { BallMessage } from "@krikbuzz/shared";
import { Redis } from "ioredis";

/**
 * Calls `onBall` for each ball any instance publishes. A connection that subscribes can do nothing
 * else, so it is one of its own. It subscribes again by itself after a lost connection; balls sent
 * meanwhile are gone, and the relay reads those from the database.
 */
export function subscribeToBalls(
  redisUrl: string,
  channel: string,
  onBall: (ball: BallMessage) => void,
  onError: (error: unknown) => void,
): { close(): void } {
  // Unlike createRedis, this one waits as long as it takes: nobody is waiting for its answer.
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
  let closed = false;
  redis.on("error", onError);
  redis.on("message", (_channel, text) => {
    try {
      // Only our own servers can publish here, and the database corrects a wrong seq.
      onBall(JSON.parse(text) as BallMessage);
    } catch (error) {
      onError(error);
    }
  });
  redis.subscribe(channel).catch((error: unknown) => {
    if (!closed) onError(error);
  });
  return {
    close() {
      closed = true;
      redis.disconnect();
    },
  };
}
