import { surname, type BallMessage } from "@krikbuzz/shared";
import { SHOTS } from "../match/odds.js";
import { FALCONS, MARINERS } from "../match/teams.js";

/** All that a generated text may mention. Whatever else it names or counts, it has made up. */
export interface Facts {
  /** People and places, and ways to be out, as they may be written. */
  terms: readonly string[];
  numbers: readonly number[];
}

const WAYS_OUT: Record<string, readonly string[]> = {
  bowled: ["bowled"],
  caught: ["caught", "catch"],
  lbw: ["lbw", "leg before"],
  run_out: ["run out"],
  stumped: ["stumped", "stumping"],
};

/** Places too common to be told from plain words, such as the keeper, the stumps or a wide. */
const PLAIN_PLACES = ["stumps", "pitch", "pad", "keeper", "wide"];
const PLACES = Object.values(SHOTS).flatMap((shots) => shots.map(([[, zone]]) => zone)).filter((zone) => !PLAIN_PLACES.includes(zone));

/** Every term that says something about a match. One that is not in the facts is false, or at best a guess. */
const KNOWN = [
  ...[MARINERS, FALCONS].flatMap(({ name, players }) => [name, name.slice(0, -1), ...players.map(surname)]),
  ...PLACES,
  ...["off side", "on side", "leg side"],
  ...Object.values(WAYS_OUT).flat(),
];

/** Words that count. NaN is never in the facts: a ball does not say that it made a century. */
const NUMBER_WORDS = new Map<string, number>([
  ...["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"].map((word, n) => [word, n] as const),
  ...["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety", "hundred"].map((word, i) => [word, (i + 2) * 10] as const),
  ...["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"].map((word, i) => [word, i + 1] as const),
  ...([["nil", 0], ["once", 1], ["single", 1], ["twice", 2], ["double", 2], ["couple", 2], ["pair", 2], ["brace", 2], ["thrice", 3], ["triple", 3], ["maximum", 6]] as const),
  ...["duck", "half", "fifties", "century", "centuries", "ton", "dozen", "hat", "thousand"].map((word) => [word, NaN] as const),
]);

/**
 * Words that may start a sentence. A name that nobody knows cannot be told from a word at the start of a
 * sentence, where both have a capital letter, so only these and the names in the facts may stand there.
 */
const OPENERS = new Set(
  `a absolute absolutely after alert all along an and another at away back bat beaten beats big blocked bowler brave brilliant brilliantly brutal bang boom busy but
  cheeky chipped clean cleanly clears close costly crashed crunched crowd dead deep deflected disaster dispatched down during easy edged effortless enormous expensive
  excellent fine from full game gift give glorious go goes gone good great hard hauled heartbreak held high hit huge in incredible into it just killed
  lands launched leaned let lightning line lofted long lovely loud magnificent massive middled miles missed monster monstrous never nicely no nobody not nothing
  off on out over overstepped oh past patience perfect picked placed played plumb pressure pure quick radar right rolled runs safe seen sensible sent sharp short simple smashed
  smothered snapped so soft solid somebody spectacular splendid straight strike stunning superb swept swivelled taken tapped tempting terrific that the there they thick thin
  this through tight timber timed too towering trapped tremendous trying under untidy up watched well what where wicket wide width with without wonderful worked yes`.split(/\s+/),
);

/** A ball's own facts, for a line of commentary. */
export function factsOf({ batter, bowler, runs, zone, wicket }: BallMessage): Facts {
  const people = [batter, bowler, wicket?.playerOut, wicket?.fielder].filter((name) => name != null);
  const places = zone === null || PLAIN_PLACES.includes(zone) ? [] : [zone, zone.replace(/^deep /, "")];
  const waysOut = wicket === null ? [] : [...(WAYS_OUT[wicket.kind] ?? []), ...(wicket.fielder === bowler ? ["bowled"] : [])];
  return { terms: [...people, ...people.map(surname), ...places, ...waysOut], numbers: [runs.bat, runs.extras, runs.total] };
}

/**
 * True if a text names no one and nothing, and gives no number, beyond the facts (M6.3). When in doubt it
 * says false: a good line thrown away costs nothing, because the bank has another.
 */
export function isGrounded(text: string, facts: Facts): boolean {
  // Plain English letters only, so a name cannot hide in another alphabet.
  if (!/^[A-Za-z0-9 ,.;:!?-]+$/.test(text)) return false;
  // What the facts allow is taken out first, longest first. Any known term still there is about something else.
  const rest = facts.terms.toSorted((a, b) => b.length - a.length).reduce((left, term) => left.replace(whole(term), "~"), text);
  if (KNOWN.some((term) => whole(term).test(rest))) return false;

  const numbers = (rest.match(/\d+|[a-z]+/gi) ?? []).map((word) => (/\d/.test(word) ? Number(word) : numberIn(word.toLowerCase())));
  if (!numbers.every((n) => n === undefined || facts.numbers.includes(n))) return false;

  return [...rest.matchAll(/[A-Z][A-Za-z]*/g)].every(({ 0: word, index }) => /(^|[.!?:] *)$/.test(rest.slice(0, index)) && OPENERS.has(word.toLowerCase()));
}

/** The whole term, in any case, with or without an s at the end. */
function whole(term: string): RegExp {
  return new RegExp(`\\b${term.replaceAll(".", "\\.")}s?\\b`, "gi");
}

function numberIn(word: string): number | undefined {
  return NUMBER_WORDS.get(word) ?? NUMBER_WORDS.get(word.replace(/e?s$/, ""));
}
