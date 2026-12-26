// The wording that several answers share. Every number in it comes from the engine.
import {
  describeWicket,
  formatOvers,
  inningsEnd,
  runRate,
  totalExtras,
  toWin,
  type BatterFigures,
  type BowlerFigures,
  type OverBowled,
} from "@krikbuzz/shared";
import type { PlayedInnings } from "./match.js";

export const count = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
export const none = (n: number, word: string) => (n === 0 ? `no ${word}` : count(n, word));
export const wicketsOf = (n: number) => none(n, "wicket");
/** 120 balls are "20 overs" and 87 are "14.3 overs". */
export const overs = (legalBalls: number) => {
  const text = formatOvers(legalBalls).replace(/\.0$/, "");
  return `${text} over${text === "1" ? "" : "s"}`;
};
export const list = (parts: readonly string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`);
export const inningsName = (number: 1 | 2) => (number === 1 ? "the first innings" : "the second innings");
export const hasEnded = ({ story }: PlayedInnings) => inningsEnd(story.state) !== null;
export const hasBalls = ({ story }: PlayedInnings) => story.overs.length > 0;

export function scoreOf(one: PlayedInnings): string {
  const { runs, wickets, legalBalls } = one.story.state;
  const end = inningsEnd(one.story.state);
  if (end === null) return `${one.batting} are ${String(runs)} for ${String(wickets)} after ${overs(legalBalls)}.`;
  return `${one.batting} made ${String(runs)}${end === "all_out" ? ", all out," : ` for ${String(wickets)}`} in ${overs(legalBalls)}.`;
}

export function need(chase: PlayedInnings): string | null {
  const left = toWin(chase.story.state);
  return left === null ? null : `${chase.batting} need ${hasBalls(chase) ? `${String(left.runs)} more` : String(left.runs)} run${left.runs === 1 ? "" : "s"} from ${count(left.balls, "ball")}.`;
}

export function batting(figures: BatterFigures | undefined): string {
  return `${String(figures?.runs ?? 0)} from ${count(figures?.balls ?? 0, "ball")}`;
}

export const hits = ({ fours, sixes }: { fours: number; sixes: number }) => `${count(fours, "four")} and ${String(sixes)} six${sixes === 1 ? "" : "es"}`;

export function playerStory(name: string, innings: readonly PlayedInnings[]): string {
  const parts: string[] = [];
  for (const { story, ...one } of innings) {
    const { batters, bowlers } = story.state;
    const batter = batters[name];
    const bowler = bowlers[name];
    if (batter !== undefined) {
      const { fours, sixes, out } = batter;
      const boundary = fours + sixes === 0 ? "" : `, with ${list([...(fours > 0 ? [count(fours, "four")] : []), ...(sixes > 0 ? [`${String(sixes)} six${sixes === 1 ? "" : "es"}`] : [])])}`;
      const fall = out === null ? undefined : story.falls.find(({ wicket }) => wicket.playerOut === name);
      const over = hasEnded({ story, ...one });
      if (fall !== undefined) parts.push(`${name} made ${batting(batter)}${boundary}. ${describeWicket(fall.wicket, fall.bowler)}.`);
      else parts.push(`${name} ${over ? "made" : "has"} ${batting(batter)}${boundary}, ${over ? "" : "and is "}not out.`);
    }
    if (bowler !== undefined) parts.push(`${name} has taken ${bowlingStory(bowler)}`);
  }
  return parts.length === 0 ? `${name} has not batted or bowled yet in this match.` : parts.join(" ");
}

/** Such as "2 wickets for 19 runs in 2.3 overs, 7.6 an over." */
export function bowlingStory({ wickets, runs, legalBalls }: BowlerFigures): string {
  // The rate of a bowler whose only balls were wides cannot be given.
  const rate = legalBalls === 0 ? "" : `, ${String(runRate(runs, legalBalls))} an over`;
  return `${wicketsOf(wickets)} for ${count(runs, "run")} in ${overs(legalBalls)}${rate}.`;
}

export function extrasOf({ batting: side, story: { state } }: PlayedInnings): string {
  const { wides, noBalls, byes, legByes } = state.extras;
  const kinds = [
    ...(wides > 0 ? [`${String(wides)} from wides`] : []),
    ...(noBalls > 0 ? [`${String(noBalls)} from no-balls`] : []),
    ...(byes > 0 ? [`${String(byes)} from byes`] : []),
    ...(legByes > 0 ? [`${String(legByes)} from leg byes`] : []),
  ];
  const total = totalExtras(state.extras);
  return `${side} were given ${count(total, "extra")}${total === 0 ? "" : `: ${list(kinds)}`}.`;
}

/** The overs that no more balls will be added to. An innings can end part way through one. */
export function finished(one: PlayedInnings): readonly OverBowled[] {
  return hasEnded(one) ? one.story.overs : one.story.overs.filter(({ complete }) => complete);
}

/** The balls an answer was worked out from, to be read after "From". */
export function partOf(innings: readonly PlayedInnings[]): string {
  const parts = innings.filter(hasBalls).map((one) => {
    if (hasEnded(one)) return { ...one, text: `the whole ${one.number === 1 ? "first" : "second"} innings` };
    return { ...one, text: `${inningsName(one.number)}, up to ${overs(one.story.state.legalBalls)}` };
  });
  const [first, second] = parts;
  if (first === undefined) return "this match";
  if (second === undefined) return first.text;
  return `${first.text} and ${hasEnded(second) ? "the second" : `${overs(second.story.state.legalBalls)} of the second`}`;
}

