import {
  boundaries,
  describeResult,
  describeWicket,
  matchResult,
  MAX_LEGAL_BALLS,
  OVERS_PER_INNINGS,
  runRate,
  surname,
  toWin,
  type Answer,
} from "@krikbuzz/shared";
import type { MatchSoFar, PlayedInnings } from "./match.js";
import { batting, bowlingStory, count, extrasOf, finished, hasBalls, hasEnded, hits, inningsName, list, need, overs, partOf, playerStory, scoreOf, wicketsOf } from "./phrases.js";
import type { Intent, Question, Role } from "./question.js";

/**
 * Every sentence says whose number it is and for what part of the match. If the model chose the wrong
 * kind of question, the fan then reads a true answer to another question, never a false one to this.
 */
interface Asked {
  question: Question;
  match: MatchSoFar;
  /** The innings in play, or the chase that is about to start. */
  now: PlayedInnings;
}

/** An answer worked out from a part of the match. A plain text means: from the innings in play. */
type Reply = string | { text: string; from: readonly PlayedInnings[] | string };

export function answerTo(asked: Question, match: MatchSoFar): Answer {
  const now = match.innings.at(-1);
  const question = { ...asked, side: asked.side ?? sideWith(asked.role, match, now) };
  if (question.intent !== "result" && question.intent !== "teams" && now === undefined) return { answer: "No ball of this match has been bowled yet.", from: "this match" };
  const reply = now === undefined ? withoutBalls(question.intent, match) : ANSWERS[question.intent]({ question, match, now });
  const { text, from } = typeof reply === "string" ? { text: reply, from: now === undefined ? "this match" : [now] } : reply;
  return { answer: text, from: typeof from === "string" ? from : partOf(from) };
}

function sideWith(role: Role | null, { sides }: MatchSoFar, now: PlayedInnings | undefined): string | null {
  if (role === null) return null;
  if (role === "first" || role === "second") return sides[role === "first" ? 0 : 1];
  return now?.[role] ?? null;
}

const ANSWERS: Record<Intent, (asked: Asked) => Reply> = {
  score: (asked) => {
    const { question, match, now } = asked;
    if (question.side === null && question.innings === null) {
      const all = [...match.innings].reverse().filter(hasBalls);
      const parts = [finalResult(match), ...all.map(scoreOf), now.number === 2 && !hasEnded(now) ? need(now) : null];
      return { text: parts.filter((part) => part !== null).join(" "), from: match.innings };
    }
    return inBatting(asked, [now], (innings) => innings.map(scoreOf).join(" "));
  },
  needed: ({ match, now }) => {
    const { state } = now.story;
    const left = toWin(state);
    if (left === null || state.target === null) return `${now.batting} are batting first, so there is no target yet.`;
    return finalResult(match) ?? `${now.batting} need ${count(left.runs, "run")} from ${count(left.balls, "ball")}, which is ${String(runRate(left.runs, left.balls))} an over. The target is ${String(state.target)}.`;
  },
  run_rate: (asked) =>
    inBatting(asked, [asked.now], (innings) =>
      innings.map((one) => {
        const { runs, legalBalls } = one.story.state;
        return `${one.batting} ${hasEnded(one) ? "scored" : "are scoring"} ${String(runRate(runs, legalBalls))} an over: ${count(runs, "run")} in ${overs(legalBalls)}.`;
      }).join(" "),
    ),
  overs_left: ({ match, now }) => {
    const left = MAX_LEGAL_BALLS - now.story.state.legalBalls;
    return finalResult(match) ?? `${now.batting} have ${overs(left)} left, which is ${count(left, "ball")}.`;
  },
  top_scorer: (asked) =>
    inBatting(asked, asked.match.innings, (innings) => {
      const best = highest(battersOf(innings), ({ figures }) => figures.runs);
      const [only] = best;
      if (only === undefined) return "Nobody has scored a run yet.";
      if (best.length === 1) return `${only.name} of ${only.side} has the most runs, ${batting(only.figures)}.`;
      return `${list(best.map(({ name }) => name))} have the most runs, ${String(only.figures.runs)} each.`;
    }),
  player: ({ question, match }) => ({ text: question.players.map((name) => playerStory(name, match.innings)).join(" "), from: match.innings }),
  at_crease: ({ match, now }) => {
    const { batters, crease } = now.story.state;
    const ended = finalResult(match);
    if (ended !== null) return ended;
    const names = Object.keys(batters).filter((name) => name === crease.striker || name === crease.nonStriker);
    if (names.length === 0) return `${now.batting} have not faced a ball yet.`;
    const strike = names.length < 2 || crease.striker === null ? "A new batter is coming in." : `${surname(crease.striker)} is on strike.`;
    return `${list(names.map((name) => `${name} has ${batting(batters[name])}`))} for ${now.batting}. ${strike}`;
  },
  top_bowler: (asked) =>
    inBowling(asked, asked.match.innings, (innings) => {
      const best = highest(bowlersOf(innings), ({ figures }) => figures.wickets);
      const [only] = best;
      if (only === undefined) return "No bowler has a wicket yet.";
      const { wickets, runs, legalBalls } = only.figures;
      if (best.length === 1) return `${only.name} of ${only.side} has the most wickets, ${String(wickets)} for ${String(runs)} in ${overs(legalBalls)}.`;
      return `${list(best.map(({ name }) => name))} have the most wickets, ${String(wickets)} each.`;
    }),
  bowling_now: ({ match, now }) => {
    const { bowling, bowlers } = now.story.state;
    const ended = finalResult(match);
    if (ended !== null) return ended;
    const figures = bowling.current === null ? undefined : bowlers[bowling.current];
    if (bowling.current !== null && figures !== undefined) return `${bowling.current} is bowling, with ${bowlingStory(figures)}`;
    if (bowling.previous !== null) return `${bowling.previous} has just finished an over. The next bowler is not known yet.`;
    return `${now.bowling} have not bowled yet.`;
  },
  partnership: ({ match, now }) => {
    const { stands } = now.story;
    const last = stands.at(-1);
    if (last === undefined) return `${now.batting} have not faced a ball yet.`;
    if (last.open) return `${list(last.batters)} have put on ${String(last.runs)} from ${count(last.balls, "ball")} for wicket ${String(stands.length)}.`;
    return finalResult(match) ?? `A wicket has just fallen, so a new partnership is about to start. The last one made ${String(last.runs)} from ${count(last.balls, "ball")}.`;
  },
  best_partnership: (asked) =>
    inBatting(asked, asked.match.innings, (innings) => {
      const best = highest(innings.flatMap(({ batting: side, story }) => story.stands.map((stand) => ({ side, stand }))), ({ stand }) => stand.runs);
      if (best.length === 0) return "No partnership has made a run yet.";
      const text = best.map(({ side, stand }) => `${String(stand.runs)} from ${count(stand.balls, "ball")}, by ${list(stand.batters)} of ${side}`);
      return `The best partnership is ${text.join(", and also ")}.`;
    }),
  over: ({ question, match }) => {
    const number = question.over ?? 0;
    if (number < 1 || number > OVERS_PER_INNINGS) return `There is no over ${String(number)}. An innings has ${String(OVERS_PER_INNINGS)}.`;
    const wanted = match.innings.filter((one) => question.innings === null || question.innings === one.number || (question.innings === "this" && one === match.innings.at(-1)));
    const bowled = wanted.filter(({ story }) => story.overs[number - 1] !== undefined);
    return bowled.length === 0 ? `Over ${String(number)} has not been bowled yet.` : oversReply(number, bowled);
  },
  this_over: ({ now }) => (hasBalls(now) ? oversReply(now.story.overs.length, [now]) : `${now.batting} have not faced a ball yet.`),
  last_over: (asked) => {
    const { question, match } = asked;
    const wanted = match.innings.filter(({ number }) => typeof question.innings !== "number" || question.innings === number);
    const done = wanted.findLast((one) => finished(one).length > 0);
    if (done !== undefined) return oversReply(finished(done).length, [done]);
    return `No over of ${inningsName(question.innings === 2 ? 2 : 1)} has ended yet.`;
  },
  best_over: (asked) =>
    inBatting(asked, asked.match.innings, (innings) => {
      const best = highest(innings.flatMap(({ number, story }) => story.overs.map((over, i) => ({ number, over, i }))), ({ over }) => over.runs);
      const [one] = best;
      if (one === undefined) return "No over has given a run yet.";
      return `The most runs in one over is ${String(one.over.runs)}, in ${list(best.map(({ number, i }) => `over ${String(i + 1)} of ${inningsName(number)}`))}.`;
    }),
  most_sixes: (asked) => mostHits(asked, "sixes", "six"),
  most_fours: (asked) => mostHits(asked, "fours", "four"),
  boundaries: (asked) =>
    inBatting(asked, asked.match.innings, (innings) => {
      const text = innings.map(({ batting: side, story }) => `${side} have hit ${hits(boundaries(story.state))}.`);
      return [...text, ...(innings.length > 1 ? [`Together, that is ${hits(boundaries(...innings.map(({ story }) => story.state)))}.`] : [])].join(" ");
    }),
  extras: (asked) => inBatting(asked, asked.match.innings, (innings) => innings.map(extrasOf).join(" ")),
  last_wicket: (asked) => {
    const last = asked.match.innings.findLast(({ story }) => story.falls.length > 0);
    if (last === undefined) return "No wicket has fallen yet.";
    return inBatting(asked, [last], (innings) => {
      const one = innings.at(-1) ?? last;
      const fall = one.story.falls.at(-1);
      if (fall === undefined) return `${one.batting} have not lost a wicket yet.`;
      return `${describeWicket(fall.wicket, fall.bowler)}, at ${String(fall.runs)} for ${String(fall.wickets)} after ${overs(fall.legalBalls)}.`;
    });
  },
  wickets: (asked) =>
    inBatting(asked, [asked.now], (innings) =>
      innings.map(({ batting: side, story: { falls } }) => {
        if (falls.length === 0) return `${side} have not lost a wicket yet.`;
        const each = falls.map(({ wicket, runs, wickets }) => `${wicket.playerOut} at ${String(runs)} for ${String(wickets)}`);
        return `${side} have lost ${count(falls.length, "wicket")}: ${list(each)}.`;
      }).join(" "),
    ),
  result: ({ match }) => {
    const ended = finalResult(match);
    return ended === null ? withoutBalls("result", match) : { text: ended, from: match.innings };
  },
  teams: ({ match }) => withoutBalls("teams", match),
};

/** What can be said before the first ball too. */
function withoutBalls(intent: Intent, { sides, innings, lastResult }: MatchSoFar): Reply {
  if (intent === "teams") return { text: `${list(sides)} are playing. ${sides[0]} ${innings.length === 0 ? "will bat" : "batted"} first.`, from: "this match" };
  const going = "This match is still going on.";
  if (lastResult === null) return { text: `There is no result of an earlier match. ${going}`, from: "this match" };
  const ended = lastResult === "Match tied" ? "The last match was tied." : `In the last match, ${lastResult}.`;
  return { text: `${ended} ${going}`, from: "the match before this one" };
}

/** Null while the match goes on. */
function finalResult({ innings: [first, second] }: MatchSoFar): string | null {
  if (first === undefined || second === undefined || !hasEnded(second)) return null;
  return `${describeResult(matchResult(first.story.state, second.story.state), first.batting, second.batting)}.`;
}

/** The innings a question is about: those it names, or `usual`. */
function inBatting(asked: Asked, usual: readonly PlayedInnings[], say: (innings: readonly PlayedInnings[]) => string): Reply {
  return within(asked, usual, "batting", say);
}

function inBowling(asked: Asked, usual: readonly PlayedInnings[], say: (innings: readonly PlayedInnings[]) => string): Reply {
  return within(asked, usual, "bowling", say);
}

function within({ question: { side, innings }, match, now }: Asked, usual: readonly PlayedInnings[], role: "batting" | "bowling", say: (innings: readonly PlayedInnings[]) => string): Reply {
  if (innings === 2 && !match.innings.some(({ number }) => number === 2)) return "The second innings has not started yet.";
  const named = side !== null || innings !== null;
  const chosen = named ? match.innings.filter((one) => (side === null || one[role] === side) && (innings === null || one.number === innings || (innings === "this" && one === now))) : usual;
  const started = chosen.filter(hasBalls);
  if (started.length > 0) return { text: say(started), from: started };
  if (side === null) return `${now[role]} have not ${role === "batting" ? "faced a ball" : "bowled"} yet.`;
  return `${side} have not ${role === "batting" ? "batted" : "bowled"} ${innings === null ? "yet" : "in that innings"}.`;
}

function battersOf(innings: readonly PlayedInnings[]) {
  return innings.flatMap(({ batting: side, story }) => Object.entries(story.state.batters).map(([name, figures]) => ({ side, name, figures })));
}

function bowlersOf(innings: readonly PlayedInnings[]) {
  return innings.flatMap(({ bowling: side, story }) => Object.entries(story.state.bowlers).map(([name, figures]) => ({ side, name, figures })));
}

/** Everyone who shares the highest value, or nobody if it is 0. */
function highest<T>(items: readonly T[], value: (item: T) => number): T[] {
  const top = Math.max(0, ...items.map(value));
  return top === 0 ? [] : items.filter((item) => value(item) === top);
}

function mostHits(asked: Asked, kind: "sixes" | "fours", word: string): Reply {
  return inBatting(asked, asked.match.innings, (innings) => {
    const best = highest(battersOf(innings), ({ figures }) => figures[kind]);
    const [only] = best;
    if (only === undefined) return `Nobody has hit a ${word} yet.`;
    if (best.length === 1) return `${only.name} of ${only.side} has hit the most ${kind}, ${String(only.figures[kind])}.`;
    return `${list(best.map(({ name }) => name))} have hit the most ${kind}, ${String(only.figures[kind])} each.`;
  });
}

function oversReply(number: number, innings: readonly PlayedInnings[]): Reply {
  const text = innings.map((one) => {
    const over = one.story.overs[number - 1];
    if (over === undefined) return "";
    const done = finished(one).includes(over);
    const gave = `${count(over.runs, "run")} and ${wicketsOf(over.wickets)}`;
    return `Over ${String(number)} of ${inningsName(one.number)} ${done ? `gave ${gave}. ${over.bowler} bowled it.` : `has given ${gave} so far. ${over.bowler} is bowling it.`}`;
  });
  const [only] = innings;
  return { text: text.join(" "), from: `over ${String(number)} of ${innings.length > 1 || only === undefined ? "both innings" : inningsName(only.number)}` };
}
