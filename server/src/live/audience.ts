import type { Redis } from "ioredis";

/** How often each instance says that it has fans. */
const REPORT_MS = 5_000;
const keyOf = (name: string) => `watched:${name}`;

export interface ReportOptions {
  redis: Redis;
  /** The match, as for createSender. */
  name: string;
  /** The fans connected to this instance. */
  count: () => number;
  everyMs?: number;
  onError: (error: unknown) => void;
}

/** While this instance has a fan, it keeps a key alive in Redis. The key ends by itself, so a crash leaves nothing behind. */
export function reportFans({ redis, name, count, everyMs = REPORT_MS, onError }: ReportOptions): { stop(): void } {
  const timer = setInterval(() => {
    if (count() > 0) redis.set(keyOf(name), "1", "PX", everyMs * 3).catch(onError);
  }, everyMs);
  return {
    stop() {
      clearInterval(timer);
    },
  };
}

/** If a fan is connected to any instance, or was a moment ago. */
export async function isWatched(redis: Redis, name: string): Promise<boolean> {
  return (await redis.exists(keyOf(name))) === 1;
}
