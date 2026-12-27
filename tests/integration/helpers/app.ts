import type { BallMessage, MatchEvent } from "@krikbuzz/shared";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import type pg from "pg";
import { pino } from "pino";
import { createAsker } from "../../../server/src/ai/ask/ask.js";
import { createCommentator } from "../../../server/src/ai/commentary.js";
import type { Choose, Decide } from "../../../server/src/ai/gemini.js";
import { createSummarizer } from "../../../server/src/ai/summary.js";
import { createModerator } from "../../../server/src/chat/moderation.js";
import { createApp } from "../../../server/src/http/app.js";
import { createHub, type Hub } from "../../../server/src/live/hub.js";
import { readReplay, type ReadReplay } from "../../../server/src/live/replay.js";
import { serveSockets, type SocketLimits } from "../../../server/src/live/sockets.js";
import { createPusher } from "../../../server/src/push/push.js";
import { createRedis } from "../../../server/src/redis/client.js";
import { createLimiter } from "../../../server/src/redis/rateLimit.js";
import { logLines, serve, type Served } from "./http.js";

/** Signs tokens in tests only. */
export const TEST_JWT_SECRET = "test-only-secret-of-32-characters-or-more";
/** Nothing listens on port 1, so this Redis is down. */
export const REDIS_DOWN = "redis://127.0.0.1:1";

export interface TestApp extends Served {
  hub: Hub;
  lines: string[];
}

export function testRedisUrl(): string {
  const url = new URL(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
  // Database 1, so tests never touch development data in database 0.
  url.pathname = "/1";
  return url.toString();
}

/** A client whose keys no other test can see, as each test has its own schema. The keys expire by themselves. */
export async function testRedis(url = testRedisUrl(), onError: (error: unknown) => void = () => undefined) {
  const redis = createRedis(url, onError, `test_${randomUUID()}:`);
  if (url !== REDIS_DOWN) await once(redis, "ready");
  return redis;
}

export interface TestAppOptions {
  redisUrl?: string;
  /** A test can pass its own, to act during a replay. */
  read?: ReadReplay;
  /** False if the test accepts the connections itself. */
  sockets?: SocketLimits | false;
  /** Where chat goes: straight to this app's own fans, unless a test sends it through Redis. */
  tell?: (event: MatchEvent) => Promise<void>;
  /** Where an admin's balls go: straight to this app's own fans, unless a test says otherwise. */
  publish?: (ball: BallMessage) => Promise<void>;
  /** The AI that checks chat. Without it, the local filter works alone. */
  decide?: Decide;
  /** The AI that chooses what a question is about. Without it, the rules work alone. */
  choose?: Choose;
  /** True to give each ball an admin bowls its line, from the bank, and each innings its summary. */
  commentary?: boolean;
  /** The folder of the built web app. */
  webDir?: string;
}

/** The whole app on a free port, with a log the test can read. */
export async function startTestApp(pool: pg.Pool, options: TestAppOptions = {}): Promise<TestApp> {
  const {
    redisUrl = testRedisUrl(),
    read = (matchId: string, since: number) => readReplay(pool, matchId, since),
    sockets: limits = {},
  } = options;
  const { lines, stream } = logLines();
  const logger = pino({ level: "trace" }, stream);
  const onError = (error: unknown) => {
    logger.error({ err: error }, "fault");
  };
  const redis = await testRedis(redisUrl, onError);
  const hub = createHub(read, onError);
  const toOwnFans = (event: MatchEvent) => {
    hub.tell(event);
    return Promise.resolve();
  };
  const ballToOwnFans = (ball: BallMessage) => {
    hub.publish(ball);
    return Promise.resolve();
  };
  const { tell = toOwnFans, publish = ballToOwnFans, decide = null } = options;
  const noAi = { pool, write: null, watched: () => Promise.resolve(false), dailyCap: 0, tell, onError };
  const { onBall } = createCommentator(noAi);
  const { onInningsEnd } = createSummarizer(noAi);
  const moderate = createModerator({ pool, decide, dailyCap: 1000, onError });
  const ask = createAsker({ pool, choose: options.choose ?? null, dailyCap: 1000, onError });
  const served = await serve(createApp({ pool, logger, jwtSecret: TEST_JWT_SECRET, limiter: createLimiter(redis, onError), moderate, ask, pushKey: createPusher({ pool, secret: TEST_JWT_SECRET, onError }).key, tell, publish, ...(options.commentary && { onBall, onInningsEnd }), webDir: options.webDir ?? null }));
  const sockets = limits === false ? null : serveSockets(served.server, hub, limits);
  return {
    url: served.url,
    server: served.server,
    hub,
    lines,
    async close() {
      sockets?.close();
      await served.close();
      redis.disconnect();
    },
  };
}
