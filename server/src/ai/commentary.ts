import { surname, type BallMessage, type CommentaryMessage, type MatchEvent } from "@krikbuzz/shared";
import type pg from "pg";
import { ballsSince } from "../match/feed.js";
import { bankLine } from "./bank.js";
import { takeCall } from "./budget.js";
import type { Write } from "./gemini.js";
import { factsOf, isGrounded } from "./grounding.js";

/** Two lines of text on a phone, as for the lines of the bank. */
const MAX_LENGTH = 72;
const FILL_MS = 15_000;

export const INSTRUCTIONS = `You are a cricket commentator on live television. Say one short sentence, at most 10 words, about the ball you are given.
Bring out the drama. The viewer already sees the facts, so do not list them.
Use only the names and facts given. Never mention any other player, team, place, score, record or number, and do not use the word "one".
Plain words only: no contractions, no apostrophes, no quotation marks, no emoji. Do not write he, she, his or her.`;

export interface CommentatorOptions {
  pool: pg.Pool;
  /** Null without a key: then every line comes from the bank. */
  write: Write | null;
  /** If any fan is connected, to any instance. With nobody there, a written line would waste the free limit. */
  watched: () => Promise<boolean>;
  dailyCap: number;
  tell: (event: MatchEvent) => Promise<void>;
  onError: (error: unknown) => void;
}

export interface Commentator {
  /** Finds a line for a ball that is stored and sent, keeps it and sends it. The ball must not wait for this. */
  onBall: (ball: BallMessage) => Promise<void>;
  /** Gives a line to each ball of the match in play that has none, such as one bowled just before a crash. */
  fillGaps: (matchId: string) => Promise<void>;
  /** Fills the gaps now and from time to time. Once at the start is not enough: the last balls before a restart are then too new. */
  keepFilling: (matchId: string, everyMs?: number) => { stop(): Promise<void> };
}

export function createCommentator({ pool, write, watched, dailyCap, tell, onError }: CommentatorOptions): Commentator {
  async function writtenLine(ball: BallMessage): Promise<{ text: string; source: "live" } | null> {
    if (write === null || (ball.wicket === null && ball.runs.bat !== 6)) return null;
    try {
      // The count comes last, so a ball that nobody sees costs nothing.
      if (!(await watched()) || !(await takeCall(pool, "commentary", dailyCap))) return null;
      const text = await write(INSTRUCTIONS, describe(ball));
      return text.length <= MAX_LENGTH && isGrounded(text, factsOf(ball)) ? { text, source: "live" } : null;
    } catch (error) {
      onError(error);
      return null;
    }
  }

  async function keepAndTell(ball: BallMessage, line: Pick<CommentaryMessage, "text" | "source">): Promise<void> {
    const message: CommentaryMessage = { type: "commentary", matchId: ball.matchId, ballSeq: ball.seq, ...line };
    if (await store(pool, message)) await tell(message);
  }

  async function fillGaps(matchId: string): Promise<void> {
    // A ball of the last 10 s may be waiting for its written line on another instance.
    const gaps = await pool.query<{ seq: string }>(
      `SELECT b.seq FROM balls b JOIN matches m ON m.id = b.match_id AND m.round = b.round
       WHERE b.match_id = $1 AND b.created_at < now() - interval '10 seconds'
         AND NOT EXISTS (SELECT 1 FROM commentary c WHERE c.match_id = b.match_id AND c.seq = b.seq)
       ORDER BY b.seq`,
      [matchId],
    );
    const missing = new Set(gaps.rows.map(({ seq }) => Number(seq)));
    const [first] = missing;
    if (first === undefined) return;
    for (const ball of (await ballsSince(pool, matchId, first - 1))?.balls ?? []) {
      if (missing.has(ball.seq)) await keepAndTell(ball, bankLine(ball));
    }
  }

  return {
    async onBall(ball) {
      await keepAndTell(ball, (await writtenLine(ball)) ?? bankLine(ball));
    },
    fillGaps,
    keepFilling(matchId, everyMs = FILL_MS) {
      let running: Promise<void> = Promise.resolve();
      const fill = () => {
        running = running.then(() => fillGaps(matchId)).catch(onError);
      };
      fill();
      const timer = setInterval(fill, everyMs);
      return {
        async stop() {
          clearInterval(timer);
          await running;
        },
      };
    },
  };
}

/** Every line of the match in play, in the order of its balls, or null if there is no such match. */
export async function currentCommentary(pool: pg.Pool, matchId: string): Promise<CommentaryMessage[] | null> {
  const match = await pool.query<{ round: number }>("SELECT round FROM matches WHERE id = $1", [matchId]);
  const round = match.rows[0]?.round;
  if (round === undefined) return null;
  const lines = await pool.query<{ seq: string; text: string; source: CommentaryMessage["source"] }>(
    `SELECT c.seq, c.text, c.source FROM commentary c JOIN balls b USING (match_id, seq)
     WHERE c.match_id = $1 AND b.round = $2 ORDER BY c.seq`,
    [matchId, round],
  );
  return lines.rows.map(({ seq, text, source }) => ({ type: "commentary", matchId, ballSeq: Number(seq), text, source }));
}

/** False if the ball already has a line. The first one stays, so a page and a reload never disagree. */
async function store(pool: pg.Pool, { matchId, ballSeq, text, source }: Omit<CommentaryMessage, "type">): Promise<boolean> {
  const result = await pool.query("INSERT INTO commentary (match_id, seq, text, source) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", [matchId, ballSeq, text, source]);
  return result.rowCount === 1;
}

/** The ball for the model: what it may use, and nothing that would tempt it to say more. */
export function describe({ batter, bowler, shot, zone, wicket }: BallMessage): string {
  if (wicket === null) return JSON.stringify({ event: "six", batter: surname(batter), bowler: surname(bowler), shot, hitOver: zone });
  const { kind, playerOut, fielder } = wicket;
  const by = fielder === null ? {} : { fielder: surname(fielder) };
  // The bowler has no part in a run out, and the shot says little about it.
  if (kind === "run_out") return JSON.stringify({ event: "wicket", howOut: "run out", out: surname(playerOut), bowler: surname(bowler), ...by });
  return JSON.stringify({ event: "wicket", howOut: kind, out: surname(playerOut), bowler: surname(bowler), ...by, shot, ...(kind === "caught" ? { caughtAt: zone } : {}) });
}
