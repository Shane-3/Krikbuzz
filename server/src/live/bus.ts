import { Redis } from "ioredis";

/**
 * Calls each channel's handler for every message any instance publishes there, in the order sent. A connection that subscribes can do nothing
 * else, so it is one of its own. It subscribes again by itself after a lost connection; messages
 * sent meanwhile are gone. The relay reads lost balls from the database; other messages are not repaired.
 */
export function subscribe(
  redisUrl: string,
  handlers: Record<string, (message: unknown) => void>,
  onError: (error: unknown) => void,
): { close(): void } {
  // Unlike createRedis, this one waits as long as it takes: nobody is waiting for its answer.
  const redis = new Redis(redisUrl, { maxRetriesPerRequest: null });
  let closed = false;
  redis.on("error", onError);
  redis.on("message", (channel, text) => {
    try {
      handlers[channel]?.(JSON.parse(text));
    } catch (error) {
      onError(error);
    }
  });
  redis.subscribe(...Object.keys(handlers)).catch((error: unknown) => {
    if (!closed) onError(error);
  });
  return {
    close() {
      closed = true;
      redis.disconnect();
    },
  };
}
