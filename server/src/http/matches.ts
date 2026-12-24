import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { ballsSince } from "../match/feed.js";
import { leaderboard } from "../play/leaderboard.js";
import { HttpError } from "./errors.js";
import { MatchId, Since } from "./params.js";

const MatchParams = z.object({ id: MatchId });
const BallsQuery = z.object({ since: Since.optional() });
const LeaderboardQuery = z.object({ round: z.literal("current").optional() });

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
    const feed = params.success ? await ballsSince(pool, params.data.id, query.data.since ?? 0) : null;
    if (feed === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json(feed.truncated ? { balls: feed.balls, truncated: true } : { balls: feed.balls });
  });

  router.get("/:id/leaderboard", async (req, res) => {
    const query = LeaderboardQuery.safeParse(req.query);
    if (!query.success) throw new HttpError(400, "invalid", "round can only be current. Leave it out for all rounds.");
    const params = MatchParams.safeParse(req.params);
    const entries = params.success ? await leaderboard(pool, params.data.id, query.data.round === "current") : null;
    if (entries === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json({ leaderboard: entries });
  });

  return router;
}
