import { surname, type BallMessage, type CommentaryMessage, type MatchEvent } from "@krikbuzz/shared";
import type pg from "pg";
import { ballsSince } from "../match/feed.js";
import { bankLine } from "./bank.js";
import { takeCall } from "./budget.js";
import type { Write } from "./gemini.js";
import { factsOf, isGrounded } from "./grounding.js";
import { repeat } from "./repeat.js";

/** Two lines of text on a phone, as for the lines of the bank. */
const MAX_LENGTH = 72;
const FILL_MS = 15_000;

const say = (mood: string) => `You are a cricket commentator on live television. Say one short sentence, at most 10 words, about the ball you are given.
${mood} The viewer already sees the facts, so do not list them.
Use only the names and facts given. Never mention any other player, team, place, score, record or number, and do not use the word "one".
Plain words only: no contractions, no apostrophes, no quotation marks, no emoji. Do not write he, she, his or her.`;
/** For a wicket or a six. */
const DRAMATIC = say("Bring out the drama.");
/** For any other ball. With the drama of a wicket, every push for a single would sound like the end of the world. */
const ORDINARY = say("Match the mood to the ball: a quiet ball gets a calm, dry remark, a boundary gets some joy.");

/** The balls a fan remembers. */
export function isKeyBall({ wicket, runs }: BallMessage): boolean {
  return wicket !== null || runs.bat === 6;
}

/** The models that may write about a ball, in the order they are asked. There is time for two. */
export function turnsFor<T>(ball: BallMessage, { main, second, open }: { main: T; second: T | null; open: T | null }): T[] {
  const turns = isKeyBall(ball) ? [main, open] : [open, ball.seq % 2 === 1 ? main : (second ?? main)];
  return turns.filter((turn) => turn !== null);
}

export function instructionsFor(ball: BallMessage): string {
  return isKeyBall(ball) ? DRAMATIC : ORDINARY;
}

/** If a written line fits its row and says nothing that the ball does not (M6.3). */
export function isAcceptable(text: string, ball: BallMessage): boolean {
  return text.length <= MAX_LENGTH && isGrounded(text, factsOf(ball));
}

export interface CommentatorOptions {
  pool: pg.Pool;
  /** Null without a key: then every line comes from the bank. */
  write: Write | null;
  /** If any fan is connected, to any instance. With nobody there, a written line would waste the free limit. */
  watched: () => Promise<boolean>;
  dailyCap: number;
  /** Another model, for every second ordinary ball. A ball comes 24 times a minute, and Google's free limit is 15 for each model. */
  second?: { write: Write; dailyCap: number } | null;
  /** A model with a wide free limit that is often busy. It is asked first for an ordinary ball, and saves the small limits of the others. */
  open?: { write: Write; dailyCap: number } | null;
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

export function createCommentator({ pool, write, watched, dailyCap, second = null, open = null, tell, onError }: CommentatorOptions): Commentator {
  async function writtenLine(ball: BallMessage): Promise<{ text: string; source: "live" } | null> {
    if (write === null) return null;
    const turns = turnsFor(ball, {
      // Ordinary balls stop at half of the day's calls, so that wickets and sixes still have the other half.
      main: { write, purpose: "commentary", cap: isKeyBall(ball) ? dailyCap : Math.floor(dailyCap / 2) },
      second: second && { write: second.write, purpose: "commentary_second", cap: second.dailyCap },
      open: open && { write: open.write, purpose: "commentary_open", cap: open.dailyCap },
    });
    // Asked before anything is counted, so a ball that nobody sees costs nothing.
    if (!(await isSeen())) return null;
    for (const turn of turns) {
      try {
        if (!(await takeCall(pool, turn.purpose, turn.cap))) continue;
        const text = await turn.write(instructionsFor(ball), describe(ball));
        if (isAcceptable(text, ball)) return { text, source: "live" };
      } catch (error) {
        onError(error);
      }
    }
    return null;
  }

  async function isSeen(): Promise<boolean> {
    try {
      return await watched();
    } catch (error) {
      onError(error);
      return false;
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
    keepFilling: (matchId, everyMs = FILL_MS) => repeat(() => fillGaps(matchId), everyMs, onError),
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
export function describe(ball: BallMessage): string {
  const { batter, bowler, runs, extraType, shot, zone, wicket } = ball;
  if (wicket === null) {
    const hit = runs.bat > 0;
    // On a wide or a bye the shot is only a bat that missed, and a ball that was stopped went nowhere.
    const stroke = hit ? { shot, [runs.bat === 6 ? "hitOver" : "hitTo"]: zone } : extraType === null ? { shot } : {};
    return JSON.stringify({ event: eventOf(ball), batter: surname(batter), bowler: surname(bowler), ...stroke });
  }
  const { kind, playerOut, fielder } = wicket;
  const by = fielder === null ? {} : { fielder: surname(fielder) };
  // The bowler has no part in a run out, and the shot says little about it.
  if (kind === "run_out") return JSON.stringify({ event: "wicket", howOut: "run out", out: surname(playerOut), bowler: surname(bowler), ...by });
  return JSON.stringify({ event: "wicket", howOut: kind, out: surname(playerOut), bowler: surname(bowler), ...by, shot, ...(kind === "caught" ? { caughtAt: zone } : {}) });
}

const RUNS: Record<number, string> = { 0: "no run", 1: "a run", 2: "two runs", 3: "three runs", 4: "four", 6: "six" };

function eventOf({ runs, extraType }: BallMessage): string {
  const hit = RUNS[runs.bat] ?? "runs";
  if (extraType === null) return hit;
  if (extraType === "no_ball") return runs.bat > 0 ? `no-ball, hit for ${hit}` : "no-ball";
  return extraType.replace("_", " ");
}
