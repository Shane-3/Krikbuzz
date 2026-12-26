import { formatOvers, inningsEnd, surname, type InningsStory } from "@krikbuzz/shared";
import { isGrounded } from "./grounding.js";

/** Three lines on a phone. */
const MAX_LENGTH = 110;
/** From here a stand says more about an innings than its biggest over. */
const BIG_STAND = 50;

/**
 * A sentence with a slot in place of each fact, and the facts. An AI may change the words around the slots and
 * never writes a fact itself. Each value has its unit, "24 runs", so that slots which change places cannot make
 * a false sentence that sounds right, such as 24 wickets for 3 runs.
 */
export interface Draft {
  /** What the sentence is about, so that an AI can fit its words to it without seeing the facts. */
  about: string;
  text: string;
  values: Readonly<Record<string, string>>;
}

/** What comes after an innings: the other side has to chase, or the match is over. */
export type After = { chaser: string } | { result: string };

/** The summary of a finished innings, and then its three highlights (G2). */
export function inningsDrafts(story: InningsStory, team: string, after: After): readonly [Draft, Draft, Draft, Draft] {
  return [summary(story, team, after), ...highlights(story)];
}

function summary({ state }: InningsStory, team: string, after: After): Draft {
  const { runs, wickets, legalBalls } = state;
  const allOut = inningsEnd(state) === "all_out";
  const innings = allOut ? "{team} were all out for {score} in {overs}." : "{team} made {score} in {overs}.";
  const values = { team, score: allOut ? count(runs, "run") : `${String(runs)} for ${String(wickets)}`, overs: oversOf(legalBalls) };
  if ("result" in after) return { about: "the end of the match, and what the side batting second made", text: `{result}. ${innings}`, values: { ...values, result: after.result } };
  return { about: "the end of the first innings, and what the other side now needs", text: `${innings} {chase}.`, values: { ...values, chase: `${after.chaser} need ${count(runs + 1, "run")} to win` } };
}

function highlights({ state, stands, overs }: InningsStory): [Draft, Draft, Draft] {
  const [batterName, batter] = best(Object.entries(state.batters), ([, a], [, b]) => a.runs - b.runs || b.balls - a.balls);
  const [bowlerName, bowler] = best(Object.entries(state.bowlers), ([, a], [, b]) => a.wickets - b.wickets || b.runs - a.runs);
  const stand = best(stands, (a, b) => a.runs - b.runs);
  const over = best(overs, (a, b) => a.runs - b.runs);

  const topScore = { about: "the best batter of the innings", text: "{batter} made {runs} from {balls}.", values: { batter: surname(batterName), runs: count(batter.runs, "run"), balls: count(batter.balls, "ball") } };
  const bigOver = { about: "the over with the most runs, and who bowled it", text: "{bowler} gave away {runs} in {over}.", values: { bowler: surname(over.bowler), runs: count(over.runs, "run"), over: `over ${String(overs.indexOf(over) + 1)}` } };
  const bigStand = { about: "the biggest partnership of the innings", text: "{pair} put on {runs} from {balls}.", values: { pair: stand.batters.map(surname).join(" and "), runs: count(stand.runs, "run"), balls: count(stand.balls, "ball") } };
  if (bowler.wickets === 0) return [topScore, bigOver, bigStand];
  const topBowler = {
    about: "the best bowler of the innings",
    text: "{bowler} took {wickets} for {runs} in {overs}.",
    values: { bowler: surname(bowlerName), wickets: count(bowler.wickets, "wicket"), runs: count(bowler.runs, "run"), overs: oversOf(bowler.legalBalls) },
  };
  return [topScore, topBowler, stand.runs >= BIG_STAND ? bigStand : bigOver];
}

/** The first of the best. An innings that has ended had a ball, and so a batter, a bowler, a stand and an over. */
function best<T>(all: readonly T[], compare: (a: T, b: T) => number): T {
  return all.reduce((top, one) => (compare(one, top) > 0 ? one : top));
}

function count(n: number, word: string): string {
  return `${String(n)} ${word}${n === 1 ? "" : "s"}`;
}

function oversOf(legalBalls: number): string {
  const overs = formatOvers(legalBalls).replace(/\.0$/, "");
  return `${overs} ${overs === "1" ? "over" : "overs"}`;
}

/** Puts the facts in their slots. A slot that has none stays, for the check to find. */
export function fill(text: string, values: Draft["values"]): string {
  return text.replace(/\{(\w+)\}/g, (slot, name: string) => values[name] ?? slot).replace(/(^|[.!?] )([a-z])/g, (start) => start.toUpperCase());
}

/** The words of an AI with the facts filled in, or null if it did anything but reword the draft. */
export function reworded(text: string, draft: Draft): string | null {
  const slots = (of: string) => (of.match(/\{\w+\}/g) ?? []).sort().join();
  // Two slots side by side are two sentences run together: "Mariners won by 9 wickets Mariners made 177".
  if (slots(text) !== slots(draft.text) || !/[.!]$/.test(text) || /\}\s*\{/.test(text)) return null;
  const filled = fill(text, draft.values);
  // No number is allowed beside the slots, and no name either.
  return filled.length <= MAX_LENGTH && isGrounded(filled, { terms: Object.values(draft.values), numbers: [] }) ? filled : null;
}
