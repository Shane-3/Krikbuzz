import type { Redis } from "ioredis";
import { createHash, randomUUID } from "node:crypto";

export interface Limit {
  name: string;
  max: number;
  windowMs: number;
}

export type Taken =
  | { allowed: true; /** Uncounts what was taken. */ giveBack: () => Promise<void> }
  | { allowed: false; retryAfterS: number };

export interface Limiter {
  /** Counts `count` tries by `who`, 1 if left out, unless that makes more than `max` in the last `windowMs`. All or none. */
  take(limit: Limit, who: string, count?: number): Promise<Taken>;
}

/**
 * One sorted set for each limit and person: a member for each try, scored by its time. Redis runs a
 * script as one step, so tries arriving together on both instances cannot all see room for one more.
 * The time is Redis's own, so the instances' clocks do not matter. A refused try is not added, so
 * trying again does not extend the wait. Returns 0 if allowed, or the
 * milliseconds until enough of the oldest tries are forgotten.
 */
const TAKE = `
local time = redis.call('TIME')
local now = time[1] * 1000 + math.floor(time[2] / 1000)
local window = tonumber(ARGV[2])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local over = redis.call('ZCARD', KEYS[1]) + #ARGV - 2 - tonumber(ARGV[1])
if over > 0 then
  local last = redis.call('ZRANGE', KEYS[1], over - 1, over - 1, 'WITHSCORES')
  return tonumber(last[2]) + window - now
end
for i = 3, #ARGV do redis.call('ZADD', KEYS[1], now, ARGV[i]) end
redis.call('PEXPIRE', KEYS[1], window)
return 0`;

/** If Redis fails, the try is allowed and the error reported: a fault in Redis must not lock every fan out. */
export function createLimiter(redis: Redis, onError: (error: unknown) => void): Limiter {
  return {
    async take({ name, max, windowMs }, who, count = 1) {
      // Hashed, because `who` can hold an email, and an error from Redis carries the key into the log.
      const key = `limit:${name}:${createHash("sha256").update(who).digest("hex")}`;
      const members = Array.from({ length: count }, () => randomUUID());
      const giveBack = async () => {
        await redis.zrem(key, ...members).catch(onError);
      };
      try {
        const waitMs = Number(await redis.eval(TAKE, 1, key, max, windowMs, ...members));
        return waitMs === 0 ? { allowed: true, giveBack } : { allowed: false, retryAfterS: Math.ceil(waitMs / 1000) };
      } catch (error) {
        onError(error);
        return { allowed: true, giveBack };
      }
    },
  };
}
