import type { BallMessage, MatchEvent } from "@krikbuzz/shared";
import { Redis } from "ioredis";

/** `name` is the match, unless a test needs channels of its own: they are shared by all of Redis. */
export const channelsOf = (name: string) => ({ balls: `balls:${name}`, events: `events:${name}` });

export interface Sender {
  /** Sends a stored ball to the fans of every instance, this one included. */
  publish: (ball: BallMessage) => Promise<void>;
  /** Sends any other message the same way. One lost in Redis is not repaired. */
  tell: (event: MatchEvent) => Promise<void>;
}

export function createSender(redis: Redis, name: string): Sender {
  const channels = channelsOf(name);
  async function send(channel: string, message: BallMessage | MatchEvent): Promise<void> {
    try {
      await redis.publish(channel, JSON.stringify(message));
    } catch (error) {
      // The original carries the whole command, and so the text of a chat message, which must not reach the log.
      // eslint-disable-next-line preserve-caught-error -- for that reason it is not attached as the cause either
      throw new Error(`publishing to ${channel} failed: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
  return {
    publish: (ball) => send(channels.balls, ball),
    tell: (event) => send(channels.events, event),
  };
}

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
