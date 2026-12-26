import { describeResult, inningsEnd, matchResult, storyOf, type BallMessage, type MatchEvent, type SummaryMessage } from "@krikbuzz/shared";
import type pg from "pg";
import { BALL_ROW_COLUMNS, deliveryFromRow, type BallRow } from "../match/bowl.js";
import { teamsForRound } from "../match/rounds.js";
import { takeCall } from "./budget.js";
import type { Write } from "./gemini.js";
import { fill, inningsDrafts, reworded, type Draft } from "./highlights.js";
import { repeat } from "./repeat.js";

const FILL_MS = 15_000;
/** Longer than for a ball: four lines take more time, and a summary has no limit of 5 s. */
export const SUMMARY_WRITER = { timeoutMs: 6_000, maxTokens: 300 };

export const SUMMARY_INSTRUCTIONS = `You are a cricket writer with a warm, plain style. You get four sentences as JSON. Reword each "sentence", which is about what "about" says.
Answer with four lines of plain text, one for each sentence, in the same order.
Words in braces such as {runs} are slots, which are filled in later. Each line must have every slot of its sentence exactly once, exactly as it is, braces included, and no other slot. A slot stands for a whole phrase: {runs} becomes "24 runs", {balls} becomes "18 balls", {overs} becomes "4 overs", {score} becomes "167 for 6" or "120 runs". So do not write the unit again.
{result} and {chase} are whole sentences, such as "Falcons won by 5 wickets" and "Falcons need 168 runs to win". Keep each as a sentence of its own, with a full stop after it, and always have a word between two slots.
Good lines: "{batter} led the way with {runs} from {balls}." "{bowler} was the pick of the attack, with {wickets} for {runs} in {overs}." "{pair} built the innings with a stand of {runs} from {balls}." "The bowlers will want to forget {over}, when {runs} came off {bowler}."
Write as a person would say it to a friend, in your own words, not with those of the examples each time. Never write a number, a name or a fact yourself, not even as a word, and do not use the words "one", "bowled" or "caught". You do not know if a figure is high or low.
At most 14 words in a line. Plain words only: no contractions, no apostrophes, no quotation marks, no emoji. End each line with a full stop.`;

export interface SummarizerOptions {
  pool: pg.Pool;
  /** Null without a key: then every summary is worded by code. */
  write: Write | null;
  /** If any fan is connected, to any instance. */
  watched: () => Promise<boolean>;
  dailyCap: number;
  tell: (event: MatchEvent) => Promise<void>;
  onError: (error: unknown) => void;
}

export interface Summarizer {
  /** Takes the last ball of an innings, once it is stored and sent. The match must not wait for this. */
  onInningsEnd: (last: BallMessage) => Promise<void>;
  /** Gives a summary to each finished innings of this match and the one before that has none, such as after a crash. */
  fillGaps: (matchId: string) => Promise<void>;
  keepFilling: (matchId: string, everyMs?: number) => { stop(): Promise<void> };
}

type Drafts = ReturnType<typeof inningsDrafts>;
type Words = Pick<SummaryMessage, "summary" | "highlights" | "source">;
type Innings = Pick<SummaryMessage, "matchId" | "ballSeq" | "round" | "innings">;

export function createSummarizer({ pool, write, watched, dailyCap, tell, onError }: SummarizerOptions): Summarizer {
  async function written(drafts: Drafts): Promise<Words | null> {
    if (write === null) return null;
    try {
      // The count comes last, so a summary that nobody sees costs nothing.
      if (!(await watched()) || !(await takeCall(pool, "summary", dailyCap))) return null;
      const answer = await write(SUMMARY_INSTRUCTIONS, summaryInput(drafts));
      return wordsOf(answer, drafts);
    } catch (error) {
      onError(error);
      return null;
    }
  }

  async function keepAndTell(innings: Innings, words: Words): Promise<void> {
    const message: SummaryMessage = { type: "summary", ...innings, ...words };
    if (await store(pool, message)) await tell(message);
  }

  async function fillGaps(matchId: string): Promise<void> {
    // The innings in play has no summary either, but its last ball is new. If the match stands still, draftsFor finds that it goes on.
    const { rows } = await pool.query<{ round: number; innings: 1 | 2; last: string }>(
      `SELECT b.round, b.innings, max(b.seq) AS last FROM balls b JOIN matches m ON m.id = b.match_id AND b.round >= m.round - 1
       WHERE b.match_id = $1
         AND NOT EXISTS (SELECT 1 FROM innings_summaries s WHERE s.match_id = b.match_id AND s.round = b.round AND s.innings = b.innings)
       GROUP BY b.round, b.innings HAVING max(b.created_at) < now() - interval '15 seconds'
       ORDER BY b.round, b.innings`,
      [matchId],
    );
    for (const { round, innings, last } of rows) {
      const drafts = await draftsFor(pool, matchId, round, innings);
      if (drafts !== null) await keepAndTell({ matchId, ballSeq: Number(last), round, innings }, asTemplate(drafts));
    }
  }

  return {
    async onInningsEnd({ matchId, seq, round, innings }) {
      const drafts = await draftsFor(pool, matchId, round, innings);
      if (drafts !== null) await keepAndTell({ matchId, ballSeq: seq, round, innings }, (await written(drafts)) ?? asTemplate(drafts));
    },
    fillGaps,
    keepFilling: (matchId, everyMs = FILL_MS) => repeat(() => fillGaps(matchId), everyMs, onError),
  };
}

/** The summaries of the match in play and of the one before it, in order, or null if there is no such match. */
export async function currentSummaries(pool: pg.Pool, matchId: string): Promise<SummaryMessage[] | null> {
  const match = await pool.query<{ round: number }>("SELECT round FROM matches WHERE id = $1", [matchId]);
  const round = match.rows[0]?.round;
  if (round === undefined) return null;
  const { rows } = await pool.query<Omit<SummaryMessage, "type" | "matchId" | "ballSeq"> & { last: string }>(
    `SELECT s.round, s.innings, s.summary, s.highlights, s.source,
            (SELECT max(seq) FROM balls b WHERE b.match_id = s.match_id AND b.round = s.round AND b.innings = s.innings) AS last
     FROM innings_summaries s WHERE s.match_id = $1 AND s.round >= $2 - 1 ORDER BY s.round, s.innings`,
    [matchId, round],
  );
  return rows.map(({ last, ...words }) => ({ type: "summary", matchId, ballSeq: Number(last), ...words }));
}

/** What to say about an innings, from its stored balls, or null if it has not ended. */
async function draftsFor(pool: pg.Pool, matchId: string, round: number, innings: 1 | 2): Promise<Drafts | null> {
  const { rows } = await pool.query<BallRow & { innings: 1 | 2 }>(`SELECT innings, ${BALL_ROW_COLUMNS} FROM balls WHERE match_id = $1 AND round = $2 AND innings <= $3 ORDER BY seq`, [matchId, round, innings]);
  const of = (which: 1 | 2) => rows.filter((row) => row.innings === which).map(deliveryFromRow);
  const [batsFirst, chases] = teamsForRound(round);
  const first = storyOf(of(1));
  if (inningsEnd(first.state) === null) return null;
  if (innings === 1) return inningsDrafts(first, batsFirst.name, { chaser: chases.name });
  const chase = storyOf(of(2), first.state.runs + 1);
  if (inningsEnd(chase.state) === null) return null;
  return inningsDrafts(chase, chases.name, { result: describeResult(matchResult(first.state, chase.state), batsFirst.name, chases.name) });
}

/** What the AI is given: the sentences with their slots. It does not see the facts, because it then wrote them itself. */
export function summaryInput(drafts: Drafts): string {
  return JSON.stringify(drafts.map(({ about, text }) => ({ about, sentence: text })));
}

/** The answer of the AI, or null. One line that does more than reword its own sentence discards all of it. */
export function wordsOf(answer: string, drafts: Drafts): Words | null {
  const lines = answer.split(/\n+/).map((line) => line.trim());
  if (lines.length !== drafts.length) return null;
  const [summary, ...highlights] = drafts.map((draft: Draft, i) => reworded(lines[i] ?? "", draft));
  if (summary == null || !isThree(highlights)) return null;
  return { summary, highlights, source: "live" };
}

function isThree(texts: (string | null)[]): texts is [string, string, string] {
  return texts.length === 3 && !texts.includes(null);
}

function plain([summary, one, two, three]: Drafts): [string, string, string, string] {
  const say = ({ text, values }: Draft) => fill(text, values);
  return [say(summary), say(one), say(two), say(three)];
}

function asTemplate(drafts: Drafts): Words {
  const [summary, ...highlights] = plain(drafts);
  return { summary, highlights, source: "template" };
}

/** False if the innings already has one. The first one stays, so a page and a reload never disagree. */
async function store(pool: pg.Pool, { matchId, round, innings, summary, highlights, source }: SummaryMessage): Promise<boolean> {
  const result = await pool.query("INSERT INTO innings_summaries (match_id, round, innings, summary, highlights, source) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING", [matchId, round, innings, summary, highlights, source]);
  return result.rowCount === 1;
}
