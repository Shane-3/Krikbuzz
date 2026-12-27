import { boundaries, deliveryOf, OFFERED, storyOf, surname, totalExtras, type InningsStory } from "@krikbuzz/shared";
import type { LiveMatch } from "../live/match.js";

const SHOWN = 3;

/** From here on there is something to say about it. */
const WORTH = { overs: 3, stand: 20, batter: 15, wickets: 2, sixes: 2, extras: 4 } as const;

/**
 * Three questions to tap: about the over that has just ended, the match, and a player (DESIGN.md). They
 * change when an over ends and not with every ball, so that none changes under a finger. What a fan has
 * `asked` in this match, newest first, gives way to something new.
 */
export function offered(match: LiveMatch | null, asked: readonly string[] = []): string[] {
  if (match === null) return [OFFERED.topScorer, OFFERED.topBowler, OFFERED.lastOver];
  const story = upToLastOver(match);
  const kinds = story.overs.length === 0 ? beforeFirstOver(match) : [news(story, match.innings), situation(story, match.innings), players(story)];
  const all = [...kinds.flat(), OFFERED.atCrease, OFFERED.bowlingNow, OFFERED.teams, OFFERED.partnership];
  const isNew = (question: string) => !asked.includes(question);
  // Each kind takes turns, so two overs in a row do not offer the same three.
  const turns = kinds.map((kind) => kind.filter(isNew)).flatMap((kind) => kind[story.overs.length % kind.length] ?? []);
  return [...new Set([...turns, ...all.filter(isNew), ...asked.filter((question) => all.includes(question)).reverse()])].slice(0, SHOWN);
}

/** The innings in play, without the over in play. */
function upToLastOver({ balls, innings, current }: LiveMatch): InningsStory {
  const played = balls.filter((ball) => ball.innings === innings);
  const { target } = current.state;
  const ended = storyOf(played.map(deliveryOf), target).overs.filter(({ complete }) => complete).length;
  return storyOf(played.filter(({ over }) => over < ended).map(deliveryOf), target);
}

function beforeFirstOver({ innings, lastResult }: LiveMatch): string[][] {
  if (innings === 2) return [[OFFERED.needed], [OFFERED.topScorer], [OFFERED.bestPartnership], [OFFERED.topBowler]];
  return [[OFFERED.atCrease], [OFFERED.bowlingNow], [lastResult === null ? OFFERED.teams : OFFERED.lastMatch]];
}

function news({ overs, falls }: InningsStory, innings: 1 | 2): string[] {
  const wickets = overs.at(-1)?.wickets ?? 0;
  if (wickets === 0) return [OFFERED.over(overs.length, innings)];
  return falls.slice(-wickets).map(({ wicket }) => OFFERED.out(surname(wicket.playerOut)));
}

function situation({ state, overs, stands }: InningsStory, innings: 1 | 2): string[] {
  const stand = stands.at(-1);
  return [
    ...(innings === 2 ? [OFFERED.needed] : []),
    ...(stand?.open === true && stand.runs >= WORTH.stand ? [OFFERED.partnership] : []),
    ...(overs.length >= WORTH.overs ? [OFFERED.bestOver] : []),
    ...(totalExtras(state.extras) >= WORTH.extras ? [OFFERED.extras] : []),
    ...(stands.length > 2 ? [OFFERED.bestPartnership] : []),
  ];
}

function players({ state }: InningsStory): string[] {
  const { batters, bowlers, crease } = state;
  const set = Object.entries(batters).filter(([name, { runs }]) => runs >= WORTH.batter && (name === crease.striker || name === crease.nonStriker));
  const dangerous = Object.entries(bowlers).filter(([, { wickets }]) => wickets >= WORTH.wickets);
  return [
    ...set.map(([name]) => OFFERED.batter(surname(name))),
    ...dangerous.map(([name]) => OFFERED.figures(surname(name))),
    OFFERED.topScorer,
    ...(boundaries(state).sixes >= WORTH.sixes ? [OFFERED.mostSixes] : []),
    ...(state.wickets > 0 ? [OFFERED.topBowler] : []),
  ];
}
