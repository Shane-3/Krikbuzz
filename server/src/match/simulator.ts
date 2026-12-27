import {
  applyBall,
  BALLS_PER_OVER,
  canBowlNextOver,
  emptyInnings,
  inningsEnd,
  MAX_BALLS_PER_BOWLER,
  possibleWickets,
  type Delivery,
  type InningsState,
  totalRuns,
  type Random,
  type WicketKind,
} from "@krikbuzz/shared";
import type { OverEnd } from "./bowl.js";
import { ASKED, pickWeighted, SHOTS, type AskedOutcome, type Phase, OUTCOMES, WICKET_CHANCE, WICKET_KINDS } from "./odds.js";
import type { Team } from "./teams.js";

/**
 * The simulator chooses what happens; the engine decides what it means. Nothing here adds up
 * a score: every delivery goes through applyBall, which rejects anything impossible.
 */
export interface MatchState {
  innings: 1 | 2;
  batting: Team;
  bowling: Team;
  /** The finished first innings, once the second has started. */
  first: InningsState | null;
  current: InningsState;
  /** Deliveries bowled so far in the over in progress, wides and no-balls included. */
  deliveriesThisOver: number;
  ended: boolean;
}

/** A delivery with its place in the match, ready to store. */
export interface PlannedBall {
  innings: 1 | 2;
  /** From 0, so over 12 is the thirteenth over. */
  over: number;
  /** From 1, counting wides and no-balls. */
  delivery: number;
  d: Delivery;
  shot: string;
  zone: string;
}

export function newMatch(home: Team, away: Team): MatchState {
  return { innings: 1, batting: home, bowling: away, first: null, current: emptyInnings(), deliveriesThisOver: 0, ended: false };
}

/** `asked` sets what happens on the ball. Who bats, who bowls and how a batter gets out still follow the rules. */
export function nextDelivery(match: MatchState, rand: Random, asked?: AskedOutcome): PlannedBall {
  if (match.ended) throw new Error("the match has ended");
  const s = match.current;
  const batter = s.crease.striker ?? nextBatter(match, []);
  const nonStriker = s.crease.nonStriker ?? nextBatter(match, [batter]);
  const bowler = s.bowling.current ?? chooseBowler(match, rand);

  const phase = phaseOf(s.legalBalls);
  const outcome = asked === undefined ? pickWeighted(rand, OUTCOMES[phase]) : ASKED[asked];
  const isOut = asked === undefined ? rand() < WICKET_CHANCE[phase] * outcome.wicketChance : asked === "wicket";
  let d: Delivery = { batter, nonStriker, bowler, runs: outcome.runs, extraType: outcome.extraType, byeType: outcome.byeType, wicket: null };
  // The winning run ends the match (Law 16), so nobody can be out on that ball: "won by 0 wickets" is no result.
  const wins = s.target !== null && s.runs + totalRuns(d) >= s.target;
  if (isOut && !wins) d = withWicket(match, d, rand);

  const [shot, zone] = pickWeighted(rand, SHOTS[shotKey(d)]);
  return { innings: match.innings, over: Math.floor(s.legalBalls / BALLS_PER_OVER), delivery: match.deliveriesThisOver + 1, d, shot, zone };
}

/**
 * Moves the match on by one ball, through the engine, and starts the chase or ends the match.
 * Only the delivery is needed, so a ball read back from the database works as well as a planned one.
 */
export function applyToMatch(match: MatchState, ball: Pick<PlannedBall, "d">): MatchState {
  const current = applyBall(match.current, ball.d);
  const overEnded = current.bowling.current === null;
  if (inningsEnd(current) === null) {
    return { ...match, current, deliveriesThisOver: overEnded ? 0 : match.deliveriesThisOver + 1 };
  }
  if (match.innings === 2) return { ...match, current, ended: true };
  // No pause at the innings break: the next ball starts the chase.
  return {
    innings: 2,
    batting: match.bowling,
    bowling: match.batting,
    first: current,
    current: emptyInnings(current.runs + 1),
    deliveriesThisOver: 0,
    ended: false,
  };
}

/**
 * The state of the given innings. Once the last ball of the first innings is applied, the match has
 * already moved on to the chase, so that ball's own innings is `first`, not `current`.
 */
export function inningsOf(match: MatchState, innings: 1 | 2): InningsState {
  if (innings === match.innings) return match.current;
  if (innings === 1 && match.first !== null) return match.first;
  throw new Error(`innings ${String(innings)} has not started`);
}

/** Set if the ball just applied ended its over, or ended the innings part way through one. */
export function overEndOf(match: MatchState, innings: 1 | 2): OverEnd | null {
  const inningsEnded = match.ended || match.innings !== innings;
  const played = inningsOf(match, innings);
  if (!inningsEnded && played.bowling.current !== null) return null;
  return { runs: played.overRuns, inningsEnded };
}

function phaseOf(legalBalls: number): Phase {
  if (legalBalls < 36) return "powerplay";
  if (legalBalls < 96) return "middle";
  return "death";
}

function nextBatter(match: MatchState, taken: string[]): string {
  const next = match.batting.players.find((name) => !Object.hasOwn(match.current.batters, name) && !taken.includes(name));
  if (next === undefined) throw new Error("no batters left");
  return next;
}

/**
 * The allowed bowler with the most overs left. Six bowlers can never run out of options, but
 * five must bowl all 4 overs each: picking at random there can leave the last over to the
 * bowler who bowled the one before. Spreading the overs avoids that, and looks like real captaincy.
 */
function chooseBowler(match: MatchState, rand: Random): string {
  const s = match.current;
  const left = (name: string) => MAX_BALLS_PER_BOWLER - (s.bowlers[name]?.legalBalls ?? 0);
  const allowed = match.bowling.bowlers.filter((name) => canBowlNextOver(s, name));
  const most = Math.max(...allowed.map(left));
  const best = allowed.filter((name) => left(name) === most);
  if (best.length === 0) throw new Error("no bowler can bowl the next over");
  return pickWeighted(rand, best.map((name) => [name, 1] as const));
}

function withWicket(match: MatchState, d: Delivery, rand: Random): Delivery {
  const allowed = possibleWickets(match.current.freeHit, d);
  const kinds = WICKET_KINDS.filter(([kind]) => allowed.includes(kind));
  if (kinds.length === 0) return d;
  const kind: WicketKind = pickWeighted(rand, kinds);
  const playerOut = kind === "run_out" && rand() < 0.5 ? d.nonStriker : d.batter;
  return { ...d, wicket: { kind, playerOut, fielder: fielderFor(kind, match.bowling, rand) } };
}

function fielderFor(kind: WicketKind, side: Team, rand: Random): string | null {
  if (kind === "stumped") return side.keeper;
  if (kind === "caught" || kind === "run_out") return pickWeighted(rand, side.players.map((name) => [name, 1] as const));
  return null;
}

function shotKey(d: Delivery): keyof typeof SHOTS {
  if (d.wicket !== null) return d.wicket.kind;
  if (d.extraType === "wide" || d.extraType === "bye" || d.extraType === "leg_bye") return d.extraType;
  if (d.byeType !== null) return d.byeType;
  if (d.runs.bat >= 4) return "boundary";
  return d.runs.bat === 0 ? "dot" : "runs";
}
