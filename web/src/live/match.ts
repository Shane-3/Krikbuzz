import { applyBall, battingSide, deliveryOf, describeResult, emptyInnings, inningsEnd, matchResult, type BallMessage, type InningsState, type MatchSnapshot } from "@krikbuzz/shared";

export interface OverSummary {
  runs: number;
  wickets: number;
}

export interface InningsView {
  /** From the engine that the server uses. Nothing on the page works out a score of its own. */
  state: InningsState;
  /** From over 0, up to the one in play. */
  overs: readonly OverSummary[];
}

export interface LiveMatch {
  home: string;
  away: string;
  round: number;
  innings: 1 | 2;
  /** The first innings, once the second has begun. */
  first: InningsView | null;
  current: InningsView;
  /** Every ball of the round, in order. */
  balls: readonly BallMessage[];
  lastSeq: number;
  /** How the round before this one ended. */
  lastResult: string | null;
}

export function fromSnapshot({ match, lastResult, balls }: MatchSnapshot): LiveMatch {
  const empty: LiveMatch = {
    home: match.home,
    away: match.away,
    round: match.round,
    innings: 1,
    first: null,
    current: newInnings(null),
    balls: [],
    lastSeq: match.lastSeq,
    lastResult,
  };
  return balls.reduce(withBall, empty);
}

/**
 * The match after one more live ball. A ball it already has changes nothing and gives back the same
 * object, so nothing is drawn again. "gap" means that balls are missing in between.
 */
export function addBall(match: LiveMatch, ball: BallMessage): LiveMatch | "gap" {
  if (ball.seq <= match.lastSeq) return match;
  if (ball.seq !== match.lastSeq + 1) return "gap";
  return withBall(match, ball);
}

function withBall(match: LiveMatch, ball: BallMessage): LiveMatch {
  const start = ball.round === match.round ? match : nextRound(match, ball.round);
  const chaseBegins = ball.innings === 2 && start.innings === 1;
  const before = chaseBegins ? newInnings(ball.score.target) : start.current;
  const state = applyBall(before.state, deliveryOf(ball));
  const wickets = (before.overs[ball.over]?.wickets ?? 0) + (ball.wicket === null ? 0 : 1);
  return {
    ...start,
    innings: ball.innings,
    first: chaseBegins ? start.current : start.first,
    current: { state, overs: [...before.overs.slice(0, ball.over), { runs: state.overRuns, wickets }] },
    balls: [...start.balls, ball],
    lastSeq: ball.seq,
  };
}

function nextRound(match: LiveMatch, round: number): LiveMatch {
  return { ...match, round, innings: 1, first: null, current: newInnings(null), balls: [], lastResult: resultOf(match) ?? match.lastResult };
}

function newInnings(target: number | null): InningsView {
  return { state: emptyInnings(target), overs: [] };
}

/** Who won, once the chase is over. Null while the match goes on. */
export function resultOf({ first, current, home, away, round }: LiveMatch): string | null {
  if (first === null || inningsEnd(current.state) === null) return null;
  const names = battingSide(round, 1) === "home" ? ([home, away] as const) : ([away, home] as const);
  return describeResult(matchResult(first.state, current.state), ...names);
}

export function sideBatting(match: LiveMatch): "home" | "away" {
  return battingSide(match.round, match.innings);
}

/** The balls of the over in play, or of the one that has just ended. */
export function thisOver({ balls }: LiveMatch): BallMessage[] {
  const last = balls.at(-1);
  return last === undefined ? [] : balls.filter((ball) => ball.innings === last.innings && ball.over === last.over);
}
