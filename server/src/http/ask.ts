import { EARLIER } from "@krikbuzz/shared";
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import type { Ask } from "../ai/ask/ask.js";
import type { Tokens } from "../auth/token.js";
import type { Limit, Limiter } from "../redis/rateLimit.js";
import { requireUser } from "./auth.js";
import { HttpError, tooMany } from "./errors.js";
import { fanText, MatchId } from "./params.js";

const QUESTIONS: Limit = { name: "ask", max: 10, windowMs: 60_000 };
const Question = fanText("a question", 200);
const AskBody = z.object({
  question: Question,
  earlier: z.array(z.object({ question: Question, answer: z.string().max(EARLIER.answer) })).max(EARLIER.max).optional(),
});

export interface AskOptions {
  pool: pg.Pool;
  tokens: Tokens;
  limiter: Limiter;
  ask: Ask;
}

export function askRouter({ pool, tokens, limiter, ask }: AskOptions): Router {
  const router = Router();

  router.post("/:id/ask", async (req, res) => {
    const user = await requireUser(req, pool, tokens);
    const body = AskBody.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "invalid", body.error.issues[0]?.message ?? "Write a question.");
    const taken = await limiter.take(QUESTIONS, user.id);
    if (!taken.allowed) throw tooMany("questions", taken.retryAfterS);
    const matchId = MatchId.safeParse(req.params.id);
    const answer = matchId.success ? await ask(matchId.data, body.data.question, body.data.earlier) : null;
    if (answer === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    // A refusal is an answer too: the request was good, and nothing the fan sends again would change it.
    res.json(answer);
  });

  return router;
}
