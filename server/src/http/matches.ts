import type { MatchInfo, MatchSnapshot } from "@krikbuzz/shared";
import { Router } from "express";
import type pg from "pg";
import { z } from "zod";
import { currentCommentary } from "../ai/commentary.js";
import { currentSummaries } from "../ai/summary.js";
import { ballsSince } from "../match/feed.js";
import { readScorecards } from "../match/scorecard.js";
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
    res.json({ matches: result.rows.map(toInfo) });
  });

  router.get("/:id", async (req, res) => {
    const params = MatchParams.safeParse(req.params);
    const snapshot = params.success ? await readSnapshot(pool, params.data.id) : null;
    if (snapshot === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json(snapshot);
  });

  router.get("/:id/balls", async (req, res) => {
    const query = BallsQuery.safeParse(req.query);
    if (!query.success) throw new HttpError(400, "invalid", "since must be a whole number of 0 or more.");
    const params = MatchParams.safeParse(req.params);
    const feed = params.success ? await ballsSince(pool, params.data.id, query.data.since ?? 0) : null;
    if (feed === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json(feed.truncated ? { balls: feed.balls, truncated: true } : { balls: feed.balls });
  });

  router.get("/:id/commentary", async (req, res) => {
    const params = MatchParams.safeParse(req.params);
    const commentary = params.success ? await currentCommentary(pool, params.data.id) : null;
    if (commentary === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json({ commentary });
  });

  router.get("/:id/summaries", async (req, res) => {
    const params = MatchParams.safeParse(req.params);
    const summaries = params.success ? await currentSummaries(pool, params.data.id) : null;
    if (summaries === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json({ summaries });
  });

  router.get("/:id/scorecard", async (req, res) => {
    const params = MatchParams.safeParse(req.params);
    const cards = params.success ? await readScorecards(pool, params.data.id) : null;
    if (cards === null) throw new HttpError(404, "not_found", "There is no match with this id.");
    res.json(cards);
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

/** Null if there is no such match. */
async function readSnapshot(pool: pg.Pool, matchId: string): Promise<MatchSnapshot | null> {
  // One statement, so the round and its first ball belong together even if the round ends meanwhile.
  const result = await pool.query<MatchRow & { last_result: string | null; first_seq: string | null }>(
    `SELECT m.id, m.home, m.away, m.status, m.round, m.last_seq,
            (SELECT result FROM rounds r WHERE r.match_id = m.id AND r.round = m.round - 1) AS last_result,
            (SELECT min(seq) FROM balls b WHERE b.match_id = m.id AND b.round = m.round) AS first_seq
     FROM matches m WHERE m.id = $1`,
    [matchId],
  );
  const row = result.rows[0];
  if (row === undefined) return null;
  // Balls bowled since that statement are simply included: they carry on from the others.
  const feed = row.first_seq === null ? null : await ballsSince(pool, matchId, Number(row.first_seq) - 1);
  return { match: toInfo(row), lastResult: row.last_result, balls: feed?.balls ?? [] };
}

function toInfo(row: MatchRow): MatchInfo {
  // bigint arrives as a string; see storeBall for why a number is safe.
  return { id: row.id, home: row.home, away: row.away, status: row.status, round: row.round, lastSeq: Number(row.last_seq) };
}
