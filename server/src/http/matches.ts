import { Router } from "express";
import type pg from "pg";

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

  return router;
}
