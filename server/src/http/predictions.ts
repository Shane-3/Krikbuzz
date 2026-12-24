import { BUCKETS, OVERS_PER_INNINGS } from "@krikbuzz/shared";
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import type { Tokens } from "../auth/token.js";
import { picksOf, placePrediction, type Pick, type Position } from "../play/predictions.js";
import { requireUser } from "./auth.js";
import { HttpError } from "./errors.js";
import { MatchId } from "./params.js";

const PickBody = z.object({
  innings: z.union([z.literal(1), z.literal(2)], "innings must be 1 or 2."),
  over: z.int("over must be a whole number.").min(0, "over counts from 0.").max(OVERS_PER_INNINGS - 1, "The last over is 19, counted from 0."),
  bucket: z.enum(BUCKETS, `bucket must be one of ${BUCKETS.join(", ")}.`),
});

export function predictionsRouter(pool: pg.Pool, tokens: Tokens): Router {
  const router = Router();

  router.post("/:id/predictions", async (req, res) => {
    const user = await requireUser(req, pool, tokens);
    const pick = PickBody.safeParse(req.body);
    if (!pick.success) throw new HttpError(400, "invalid", pick.error.issues[0]?.message ?? "Check the prediction and try again.");
    const matchId = MatchId.safeParse(req.params.id);
    const outcome = matchId.success ? await placePrediction(pool, user.id, matchId.data, pick.data) : { kind: "no_match" as const };
    switch (outcome.kind) {
      case "stored":
        res.status(201).json({ prediction: outcome.prediction });
        return;
      case "already_predicted":
        throw new HttpError(409, "already_predicted", `You have already predicted over ${String(pick.data.over + 1)}.`);
      case "locked":
        throw new HttpError(409, "locked", lockedMessage(pick.data, outcome.position));
      case "no_match":
        throw new HttpError(404, "not_found", "There is no match with this id.");
    }
  });

  router.get("/:id/predictions/me", async (req, res) => {
    const user = await requireUser(req, pool, tokens);
    const matchId = MatchId.safeParse(req.params.id);
    const predictions = matchId.success ? await picksOf(pool, user.id, matchId.data) : null;
    if (predictions === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json({ predictions });
  });

  return router;
}

/** Fans count overs from 1, so over 12 is "over 13" here. */
function lockedMessage(pick: Pick, position: Position): string {
  const why = pick.innings < position.innings ? "The first innings has ended." : `Over ${String(pick.over + 1)} has started.`;
  const next = position.over + 1;
  if (next < OVERS_PER_INNINGS) return `${why} Predict over ${String(next + 1)}.`;
  return position.innings === 1 ? `${why} Predict over 1 of the second innings.` : `${why} Predict again when the next match begins.`;
}
