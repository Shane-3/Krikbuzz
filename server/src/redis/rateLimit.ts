import type { Redis } from "ioredis";
import { createHash, randomUUID } from "node:crypto";

export interface Limit {
  name: string;
  max: number;
  windowMs: number;
}

export type Taken =
  | { allowed: true; /** Uncounts this try. */ giveBack: () => Promise<void> }
  | { allowed: false; retryAfterS: number };

export interface Limiter {
  /** Counts one try by `who`, unless `max` tries were already counted in the last `windowMs`. */
  take(limit: Limit, who: string): Promise<Taken>;
}

/**
 * One sorted set for each limit and person: a member for each try, scored by its time. Redis runs a
 * script as one step, so tries arriving together on both instances cannot all see room for one more.
 * The time is Redis's own, so the instances' clocks do not matter. A refused try is not added, so
 * trying again does not extend the wait. Returns 0 if allowed, or the milliseconds to wait.
 */
const TAKE = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[1]) then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return tonumber(oldest[2]) + window - now
end
redis.call('ZADD', KEYS[1], now, ARGV[3])
redis.call('PEXPIRE', KEYS[1], window)
return 0`;

/** If Redis fails, the try is allowed and the error reported: a fault in Redis must not lock every fan out. */
export function createLimiter(redis: Redis, onError: (error: unknown) => void): Limiter {
  return {
    async take({ name, max, windowMs }, who) {
      // Hashed, because `who` can hold an email, and an error from Redis carries the key into the log.
      const key = `limit:${name}:${createHash("sha256").update(who).digest("hex")}`;
      const member = randomUUID();
      const giveBack = async () => {
        await redis.zrem(key, member).catch(onError);
      };
      try {
        const waitMs = Number(await redis.eval(TAKE, 1, key, max, windowMs, member));
        return waitMs === 0 ? { allowed: true, giveBack } : { allowed: false, retryAfterS: Math.ceil(waitMs / 1000) };
      } catch (error) {
        onError(error);
        return { allowed: true, giveBack };
      }
    },
  };
}
