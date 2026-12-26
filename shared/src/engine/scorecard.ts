import { totalExtras } from "./figures.js";
import { inningsEnd } from "./innings.js";
import { battingSide, describeResult, matchResult } from "./result.js";
import { formatOvers, runRate } from "./score.js";
import { storyOf, type InningsStory } from "./story.js";
import type { BatterFigures, Delivery, Extras } from "./types.js";

export interface InningsCard {
  team: string;
  runs: number;
  wickets: number;
  /** Such as "12.3", as in the ball message. */
  overs: string;
  runRate: number;
  target: number | null;
  /** In the order they came in. Lists and not objects, because a database or a parser may not keep the order of keys. */
  batters: (BatterFigures & { name: string })[];
  extras: Extras & { total: number };
  /** The score just after each wicket. */
  fallOfWickets: { batter: string; runs: number; wickets: number; overs: string }[];
  bowlers: { name: string; overs: string; runs: number; wickets: number; economy: number }[];
}

export interface Scorecard {
  round: number;
  /** The first innings, and then the chase. */
  innings: InningsCard[];
  /** Null while the match goes on. */
  result: string | null;
}

/** The scorecard of a round from all its balls so far. The server and the page both use this. */
export function scorecardOf(round: number, teams: Record<"home" | "away", string>, balls: readonly { innings: 1 | 2; d: Delivery }[]): Scorecard {
  const of = (innings: 1 | 2) => balls.filter((ball) => ball.innings === innings).map(({ d }) => d);
  const [batsFirst, chases] = [teams[battingSide(round, 1)], teams[battingSide(round, 2)]];
  const first = storyOf(of(1));
  if (inningsEnd(first.state) === null) return { round, innings: [cardOf(batsFirst, first)], result: null };
  const chase = storyOf(of(2), first.state.runs + 1);
  return {
    round,
    innings: [cardOf(batsFirst, first), cardOf(chases, chase)],
    result: inningsEnd(chase.state) === null ? null : describeResult(matchResult(first.state, chase.state), batsFirst, chases),
  };
}

function cardOf(team: string, { state, falls }: InningsStory): InningsCard {
  const { runs, wickets, legalBalls, target, batters, bowlers, extras } = state;
  return {
    team,
    runs,
    wickets,
    overs: formatOvers(legalBalls),
    runRate: runRate(runs, legalBalls),
    target,
    batters: Object.entries(batters).map(([name, figures]) => ({ name, ...figures })),
    extras: { total: totalExtras(extras), ...extras },
    fallOfWickets: falls.map((fall) => ({ batter: fall.wicket.playerOut, runs: fall.runs, wickets: fall.wickets, overs: formatOvers(fall.legalBalls) })),
    bowlers: Object.entries(bowlers).map(([name, bowler]) => ({
      name,
      overs: formatOvers(bowler.legalBalls),
      runs: bowler.runs,
      wickets: bowler.wickets,
      // Runs an over, as the run rate is for a side.
      economy: runRate(bowler.runs, bowler.legalBalls),
    })),
  };
}
