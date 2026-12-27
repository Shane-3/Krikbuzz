import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { ALERTS_FOR_S, forget, isPushService, lastWicket, remember } from "../push/push.js";
import type { Limit, Limiter } from "../redis/rateLimit.js";
import { HttpError, tooMany } from "./errors.js";
import { MatchId } from "./params.js";

/** By address and not by fan: like reading, this needs no account. */
const CHANGES: Limit = { name: "push", max: 10, windowMs: 60_000 };

const Body = z.object({
  endpoint: z.string("endpoint must be a text.").max(1_000, "endpoint is too long.").refine(isPushService, "endpoint must be the address of a push service."),
  on: z.boolean("on must be true or false."),
});

export function pushRouter({ pool, limiter }: { pool: pg.Pool; limiter: Limiter }): Router {
  const router = Router();

  router.post("/:id/push", async (req, res) => {
    const body = Body.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "invalid", body.error.issues[0]?.message ?? "Check the request and try again.");
    const taken = await limiter.take(CHANGES, req.ip ?? "");
    if (!taken.allowed) throw tooMany("changes", taken.retryAfterS);
    const { endpoint, on } = body.data;
    if (!on) {
      await forget(pool, endpoint);
      res.json({ round: null, seconds: 0 });
      return;
    }
    const matchId = MatchId.safeParse(req.params.id);
    const round = matchId.success ? await remember(pool, matchId.data, endpoint) : null;
    if (round === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json({ round, seconds: ALERTS_FOR_S });
  });

  router.get("/:id/wicket", async (req, res) => {
    const matchId = MatchId.safeParse(req.params.id);
    const wicket = matchId.success ? await lastWicket(pool, matchId.data) : undefined;
    if (wicket === undefined) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json({ wicket });
  });

  return router;
}
