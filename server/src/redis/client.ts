import { Redis } from "ioredis";

/**
 * A client that fails fast. By default ioredis holds commands until Redis is back, so with Redis
 * down every login would hang. Here a command fails at once when there is no connection, and after
 * half a second without an answer. The client keeps reconnecting by itself.
 */
export function createRedis(url: string, onError: (error: unknown) => void, keyPrefix = ""): Redis {
  const redis = new Redis(url, { keyPrefix, enableOfflineQueue: false, commandTimeout: 500, maxRetriesPerRequest: 1 });
  redis.on("error", onError);
  return redis;
}
