import type { BallMessage, MatchEvent } from "@krikbuzz/shared";
import express, { type ErrorRequestHandler, type Express, type RequestHandler } from "express";
import helmet from "helmet";
import path from "node:path";
import type pg from "pg";
import type { Logger } from "pino";
import { createTokens } from "../auth/token.js";
import type { Ask } from "../ai/ask/ask.js";
import type { Moderate } from "../chat/moderation.js";
import type { BowlOptions } from "../match/next-ball.js";
import { announceOver } from "../play/announce.js";
import type { Limiter } from "../redis/rateLimit.js";
import { askRouter } from "./ask.js";
import { authRouter } from "./auth.js";
import { chatRouter } from "./chat.js";
import { HttpError, errorBody, toHttpError } from "./errors.js";
import { matchesRouter } from "./matches.js";
import { predictionsRouter } from "./predictions.js";
import { pushRouter } from "./push.js";
import { simulateRouter } from "./simulate.js";

export interface AppOptions {
  pool: pg.Pool;
  logger: Logger;
  jwtSecret: string;
  limiter: Limiter;
  /** Decides if a chat message is abuse. */
  moderate: Moderate;
  /** Answers a question about a match. */
  ask: Ask;
  /** The public key for notifications. */
  pushKey: string;
  /** Sends a chat message, or the result of an over, to the fans of every instance. */
  tell: (event: MatchEvent) => Promise<void>;
  /** Sends a stored ball to the fans of every instance. */
  publish: (ball: BallMessage) => Promise<void>;
  /** Called with each ball an admin bowls, once it is sent. */
  onBall?: BowlOptions["onBall"];
  /** Called with the ball of an admin that ends an innings, once it is sent. */
  onInningsEnd?: BowlOptions["onInningsEnd"];
  /** The folder of the built web app, or null to serve the API only. */
  webDir: string | null;
}

/** The HTTP API. It is built here and started in main.ts, so tests can serve it on a free port. */
export function createApp({ pool, logger, jwtSecret, limiter, moderate, ask, pushKey, tell, publish, onBall, onInningsEnd, webDir }: AppOptions): Express {
  const app = express();
  // Caddy connects from a private address and adds the fan's address to X-Forwarded-For. Only private
  // addresses are believed, so req.ip is the last public one, and a false one sent by a client is ignored.
  app.set("trust proxy", ["loopback", "uniquelocal"]);
  app.use(requestLog(logger));
  app.use(helmet());
  // A larger body is refused before it is read in full (REQUIREMENTS.md section 4).
  app.use(express.json({ limit: "10kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  const tokens = createTokens(jwtSecret);
  app.use("/api", authRouter(pool, tokens, limiter));
  app.use("/api/matches", matchesRouter(pool), predictionsRouter(pool, tokens));
  const report = (what: string) => (error: unknown) => {
    logger.error({ err: error }, what);
  };
  app.use("/api/matches", simulateRouter({ pool, tokens, limiter, publish, ...(onBall && { onBall }), ...(onInningsEnd && { onInningsEnd }), onOverEnd: (ball) => announceOver(pool, ball, tell), onRoundEnd: tell, onError: report("simulate") }));
  // The id only, so the text can be looked up but never sits in the log.
  const onUnchecked = (messageId: number) => {
    logger.warn({ messageId }, "chat message stored after the local filter only");
  };
  app.use("/api/matches", chatRouter({ pool, tokens, limiter, moderate, tell, onError: report("chat"), onUnchecked }));
  app.use("/api/matches", askRouter({ pool, tokens, limiter, ask }));
  app.get("/api/push/key", (_req, res) => {
    res.json({ key: pushKey });
  });
  app.use("/api/matches", pushRouter({ pool, limiter }));

  if (webDir !== null) app.use(webApp(webDir));

  app.use((_req, _res, next) => {
    next(new HttpError(404, "not_found", "There is nothing at this address."));
  });
  app.use(errorHandler(logger));
  return app;
}

/** The page is checked on every visit. The files it names carry a hash of their content, so they never change. */
function webApp(webDir: string): RequestHandler {
  const assets = path.join(webDir, "assets") + path.sep;
  return express.static(webDir, {
    setHeaders: (res, file) => {
      res.setHeader("Cache-Control", file.startsWith(assets) ? "public, max-age=31536000, immutable" : "no-cache");
    },
  });
}

/** Method, path, status and time only: headers can carry a token and query strings can carry text. */
function requestLog(logger: Logger): RequestHandler {
  return (req, res, next) => {
    const started = performance.now();
    res.on("finish", () => {
      logger.info(
        {
          method: req.method,
          path: req.originalUrl.replace(/\?.*$/s, ""),
          status: res.statusCode,
          ms: Math.round(performance.now() - started),
        },
        "request",
      );
    });
    next();
  };
}

function errorHandler(logger: Logger): ErrorRequestHandler {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- Express knows an error handler by its four parameters
  return (error: unknown, _req, res, _next) => {
    const known = toHttpError(error);
    if (known === null) {
      // The detail goes to the log, never to the client: it can name tables, hosts or code.
      logger.error({ err: error }, "request failed");
      res.status(500).json(errorBody("internal", "Something went wrong. Please try again."));
      return;
    }
    if (known.retryAfterS !== undefined) res.set("Retry-After", String(known.retryAfterS));
    res.status(known.status).json(errorBody(known.code, known.message));
  };
}
