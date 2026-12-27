// The app process: migrations, the HTTP API and the live match. npm run dev runs it, watching.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { BallMessage } from "@krikbuzz/shared";
import pg from "pg";
import { pino } from "pino";
import { z } from "zod";
import { createAsker } from "./ai/ask/ask.js";
import { createCommentator } from "./ai/commentary.js";
import { createChooser, createGemini, createWriter, OPEN_WRITE_TIMEOUT_MS, OPEN_WRITING_MODEL, SECOND_WRITING_MODEL } from "./ai/gemini.js";
import { createSummarizer, SUMMARY_WRITER } from "./ai/summary.js";
import { createModerator } from "./chat/moderation.js";
import { MIGRATIONS_DIR, migrate } from "./db/migrate.js";
import { createPool } from "./db/pool.js";
import { createApp } from "./http/app.js";
import { isWatched, reportFans } from "./live/audience.js";
import { createSender } from "./live/bus.js";
import { startRealtime } from "./live/realtime.js";
import { ELECTION_MS, LIVE_TICK_MS, startLive } from "./match/live.js";
import { announceOver } from "./play/announce.js";
import { createPusher } from "./push/push.js";
import { createRedis } from "./redis/client.js";
import { createLimiter } from "./redis/rateLimit.js";

/** Made by `npm run build`. Without it, as in development, Vite serves the page. */
const WEB_DIR = fileURLToPath(new URL("../../web/dist", import.meta.url));

// Checked once at start, so a missing setting stops the process at once instead of failing later.
// The values are never logged: DATABASE_URL holds a password, and JWT_SECRET can sign in as anyone.
const env = z
  .object({
    DATABASE_URL: z.string().min(1, "DATABASE_URL is not set: copy .env.example to .env"),
    REDIS_URL: z.string("REDIS_URL is not set: see .env.example").min(1),
    JWT_SECRET: z.string("JWT_SECRET is not set: see .env.example").min(32, "JWT_SECRET needs at least 32 characters"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
    // Empty means none: Docker Compose passes a variable that is not set as an empty text.
    GEMINI_API_KEY: z.string().default(""),
    // Google's free limit is 10,000 a day for the model, and Ask needs a share of it.
    AI_MODERATION_DAILY: z.coerce.number().int().min(0).default(7_000),
    // What the free limit has left for Ask. Both use the same model.
    AI_ASK_DAILY: z.coerce.number().int().min(0).default(3_000),
    // Google does not publish the free limit of the writing model. Others report about 500 a day.
    AI_COMMENTARY_DAILY: z.coerce.number().int().min(0).default(400),
    // The same, for the second model, which writes for every other ordinary ball.
    AI_COMMENTARY_SECOND_DAILY: z.coerce.number().int().min(0).default(450),
    // Google does not say how many calls a day its open model allows. This is ten hours of a watched match.
    AI_COMMENTARY_OPEN_DAILY: z.coerce.number().int().min(0).default(14_000),
    // Two for a match, and the same model as commentary, so they share its limit.
    AI_SUMMARY_DAILY: z.coerce.number().int().min(0).default(80),
    LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
  })
  .parse(process.env);

const logger = pino({ level: env.LOG_LEVEL });
const pool = createPool(env.DATABASE_URL, logger);

// Safe on every instance: migrate() holds an advisory lock, so two never migrate at once.
const applied = await migrate(pool, MIGRATIONS_DIR);
if (applied.length > 0) logger.info({ applied }, "migrations applied");

const onRedisError = (error: unknown) => {
  logger.error({ err: error }, "redis");
};
const redis = createRedis(env.REDIS_URL, onRedisError);
const sender = createSender(redis, "demo");

if (env.GEMINI_API_KEY === "") logger.warn("GEMINI_API_KEY is not set: only the local filter checks chat, no AI writes commentary, and Ask knows only common questions");
const moderate = createModerator({
  pool,
  decide: env.GEMINI_API_KEY === "" ? null : createGemini({ apiKey: env.GEMINI_API_KEY }),
  dailyCap: env.AI_MODERATION_DAILY,
  onError: (error) => {
    logger.error({ err: error }, "moderation");
  },
});

const ask = createAsker({
  pool,
  choose: env.GEMINI_API_KEY === "" ? null : createChooser({ apiKey: env.GEMINI_API_KEY }),
  dailyCap: env.AI_ASK_DAILY,
  onError: (error) => {
    logger.error({ err: error }, "ask");
  },
});

const commentator = createCommentator({
  pool,
  write: env.GEMINI_API_KEY === "" ? null : createWriter({ apiKey: env.GEMINI_API_KEY }),
  watched: () => isWatched(redis, "demo"),
  dailyCap: env.AI_COMMENTARY_DAILY,
  second: { write: createWriter({ apiKey: env.GEMINI_API_KEY, model: SECOND_WRITING_MODEL }), dailyCap: env.AI_COMMENTARY_SECOND_DAILY },
  open: { write: createWriter({ apiKey: env.GEMINI_API_KEY, model: OPEN_WRITING_MODEL, timeoutMs: OPEN_WRITE_TIMEOUT_MS }), dailyCap: env.AI_COMMENTARY_OPEN_DAILY },
  tell: sender.tell,
  onError: (error) => {
    logger.error({ err: error }, "commentary");
  },
});
const lineKeeper = commentator.keepFilling("demo");

const pusher = createPusher({
  pool,
  secret: env.JWT_SECRET,
  onError: (error) => {
    logger.error({ err: error }, "push");
  },
});
/** What follows a ball that is stored and sent. Neither waits for the other. */
const onBall = async (ball: BallMessage) => {
  await Promise.all([commentator.onBall(ball), pusher.onBall(ball)]);
};

const summarizer = createSummarizer({
  pool,
  write: env.GEMINI_API_KEY === "" ? null : createWriter({ apiKey: env.GEMINI_API_KEY, ...SUMMARY_WRITER }),
  watched: () => isWatched(redis, "demo"),
  dailyCap: env.AI_SUMMARY_DAILY,
  tell: sender.tell,
  onError: (error) => {
    logger.error({ err: error }, "summary");
  },
});
const summaryKeeper = summarizer.keepFilling("demo");

const app = createApp({ pool, logger, jwtSecret: env.JWT_SECRET, limiter: createLimiter(redis, onRedisError), moderate, ask, pushKey: pusher.key, tell: sender.tell, publish: sender.publish, onBall, onInningsEnd: summarizer.onInningsEnd, webDir: existsSync(WEB_DIR) ? WEB_DIR : null });
const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "listening");
});

const realtime = await startRealtime({
  server,
  pool,
  redisUrl: env.REDIS_URL,
  matchId: "demo",
  onError: (error) => {
    logger.error({ err: error }, "realtime");
  },
});

const audience = reportFans({ redis, name: "demo", count: realtime.fans, onError: onRedisError });

const live = startLive({
  pool,
  newClient: () => new pg.Client({ connectionString: env.DATABASE_URL }),
  matchId: "demo",
  tickMs: LIVE_TICK_MS,
  electionMs: ELECTION_MS,
  publish: sender.publish,
  onBall,
  onOverEnd: (ball) => announceOver(pool, ball, sender.tell),
  onInningsEnd: summarizer.onInningsEnd,
  onRoundEnd: sender.tell,
  onError: (error) => {
    logger.error({ err: error }, "live match");
  },
});

// A graceful stop hands the lock over at once, instead of after the database notices the session is gone.
let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info({ signal }, "stopping");
  await live.stop();
  audience.stop();
  await lineKeeper.stop();
  await summaryKeeper.stop();
  realtime.close();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  redis.disconnect();
  await pool.end();
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    shutdown(signal).catch((error: unknown) => {
      logger.error({ err: error }, "stop failed");
      process.exitCode = 1;
    });
  });
}
