import type { BallMessage } from "@krikbuzz/shared";
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import type { Tokens } from "../auth/token.js";
import { bowlNext, type BowlOptions } from "../match/next-ball.js";
import { ASKED, type AskedOutcome } from "../match/odds.js";
import type { LoadedMatch } from "../match/rounds.js";
import type { Limit, Limiter } from "../redis/rateLimit.js";
import { requireUser } from "./auth.js";
import { HttpError, tooMany } from "./errors.js";
import { MatchId } from "./params.js";

const MAX_BALLS = 6;
/** Low, because the admin login for the demo is public (ARCHITECTURE.md section 9). It counts balls, not calls. */
const BALLS: Limit = { name: "simulate", max: 30, windowMs: 60_000 };

const outcomes = Object.keys(ASKED) as [AskedOutcome, ...AskedOutcome[]];
const Body = z.object({
  count: z.int("count must be a whole number.").min(1, "count must be at least 1.").max(MAX_BALLS, `count can be at most ${String(MAX_BALLS)}.`).default(1),
  // Runs may come as a number too: 4 is as clear as "4".
  outcome: z
    .union([z.string(), z.number().transform(String)])
    .pipe(z.enum(outcomes))
    .optional(),
});

export interface SimulateOptions extends Omit<BowlOptions, "matchId"> {
  tokens: Tokens;
  limiter: Limiter;
}

export function simulateRouter({ tokens, limiter, ...options }: SimulateOptions): Router {
  const { pool } = options;
  const router = Router();
  // One call at a time on this instance, so many at once wait for each other and do not race for every ball.
  let before: Promise<unknown> = Promise.resolve();

  router.post("/:id/simulate", async (req, res) => {
    const user = await requireUser(req, pool, tokens);
    // From the database on every call, so a token given to an admin ends with the role (M1.3).
    if (user.role !== "admin") throw new HttpError(403, "forbidden", "Only an admin can bowl.");
    const body = Body.safeParse(req.body ?? {});
    if (!body.success) {
      const issue = body.error.issues[0];
      throw new HttpError(400, "invalid", issue?.path[0] === "outcome" ? `outcome must be one of ${outcomes.join(", ")}. Leave it out for a random ball.` : (issue?.message ?? "Check the request and try again."));
    }
    const matchId = MatchId.safeParse(req.params.id);
    if (!matchId.success || !(await exists(pool, matchId.data))) throw new HttpError(404, "not_found", "There is no match with this id.");
    const { count, outcome } = body.data;
    const taken = await limiter.take(BALLS, user.id, count);
    if (!taken.allowed) throw tooMany("balls", taken.retryAfterS);

    const mine = before.then(() => bowlSeveral({ ...options, matchId: matchId.data }, count, outcome));
    before = mine.catch(() => undefined);
    res.json({ balls: await mine });
  });

  return router;
}

async function bowlSeveral(options: BowlOptions, count: number, outcome: AskedOutcome | undefined): Promise<BallMessage[]> {
  const balls: BallMessage[] = [];
  let match: LoadedMatch | null = null;
  for (let i = 0; i < count; i++) {
    const { ball, after } = await bowlNext(options, match, Math.random, outcome);
    balls.push(ball);
    match = after;
  }
  return balls;
}

async function exists(pool: pg.Pool, matchId: string): Promise<boolean> {
  return (await pool.query("SELECT 1 FROM matches WHERE id = $1", [matchId])).rowCount !== 0;
}
