import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { ballsSince } from "../match/feed.js";
import { HttpError } from "./errors.js";

const MatchParams = z.object({ id: z.string().min(1).max(64) });

const BallsQuery = z.object({
  // Digits only: Number() alone would also accept "1e3", " 5" and "0x10". Fifteen digits stay a safe integer.
  since: z
    .string()
    .regex(/^\d{1,15}$/)
    .transform(Number)
    .optional(),
});

interface MatchRow {
  id: string;
  home: string;
  away: string;
  status: string;
  round: number;
  last_seq: string;
}

export function matchesRouter(pool: pg.Pool): Router {
  const router = Router();

  router.get("/", async (_req, res) => {
    const result = await pool.query<MatchRow>("SELECT id, home, away, status, round, last_seq FROM matches ORDER BY id");
    res.json({
      matches: result.rows.map((row) => ({
        id: row.id,
        home: row.home,
        away: row.away,
        status: row.status,
        round: row.round,
        // bigint arrives as a string; see storeBall for why a number is safe.
        lastSeq: Number(row.last_seq),
      })),
    });
  });

  router.get("/:id/balls", async (req, res) => {
    const query = BallsQuery.safeParse(req.query);
    if (!query.success) throw new HttpError(400, "invalid", "since must be a whole number of 0 or more.");
    const params = MatchParams.safeParse(req.params);
    const balls = params.success ? await ballsSince(pool, params.data.id, query.data.since ?? 0) : null;
    if (balls === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json({ balls });
  });

  return router;
}
