import { inningsEnd } from "./innings.js";
import { MAX_WICKETS } from "./rules.js";
import type { InningsState } from "./types.js";

/** `winner` is the innings the winning side batted in: 1 batted first, 2 chased. */
export type MatchResult =
  | { kind: "won_by_runs"; winner: 1; margin: number }
  | { kind: "won_by_wickets"; winner: 2; margin: number }
  | { kind: "tied" };

/** Decided from the two innings only, once the second is over. Super overs are out of scope (PRD). */
export function matchResult(first: InningsState, second: InningsState): MatchResult {
  if (inningsEnd(second) === null) throw new Error("the match is still going");
  if (second.runs > first.runs) {
    return { kind: "won_by_wickets", winner: 2, margin: MAX_WICKETS - second.wickets };
  }
  if (second.runs === first.runs) return { kind: "tied" };
  return { kind: "won_by_runs", winner: 1, margin: first.runs - second.runs };
}

export function describeResult(result: MatchResult, battedFirst: string, chased: string): string {
  const plural = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
  switch (result.kind) {
    case "tied":
      return "Match tied";
    case "won_by_runs":
      return `${battedFirst} won by ${plural(result.margin, "run")}`;
    case "won_by_wickets":
      return `${chased} won by ${plural(result.margin, "wicket")}`;
  }
}

/** The home side bats first in odd rounds, so the sides take turns. */
export function battingSide(round: number, innings: 1 | 2): "home" | "away" {
  return (round % 2 === 1) === (innings === 1) ? "home" : "away";
}
