import { FALCONS, MARINERS } from "../../match/teams.js";

/** Every kind of question that can be answered, described for the model that chooses one (ARCHITECTURE.md section 7). */
export const INTENT_MEANINGS = {
  score: "The total score of a team now or at the end of an innings, or who is ahead or winning at this moment.",
  needed: "What the chasing team still needs to win: runs, balls, the target or the required run rate.",
  run_rate: "The current scoring rate of a team, in runs an over.",
  overs_left: "How many overs or balls of the innings are left.",
  top_scorer: "Which batter has the most runs, or who is batting best.",
  player: "How one named player is doing, or their innings: runs, balls faced, wickets taken, runs given away, economy, whether or how they got out.",
  at_crease: "Who is batting right now, or who is on strike.",
  top_bowler: "Which bowler has the most wickets, or who is bowling best.",
  bowling_now: "Who is bowling, or has the ball, right now.",
  partnership: "The partnership, or stand, of the two batters who are in now.",
  best_partnership: "The biggest partnership of the match or of an innings.",
  over: "What happened in one over that is given by its number, or who bowled it.",
  this_over: "What happened in the over that is being bowled now.",
  last_over: "What happened in the last completed over.",
  best_over: "Which over had the most runs, or was the most expensive.",
  most_sixes: "Which batter has hit the most sixes.",
  most_fours: "Which batter has hit the most fours.",
  boundaries: "How many fours or sixes were hit in all.",
  extras: "How many extras, wides, no-balls, byes or leg byes were given.",
  last_wicket: "The latest wicket: who got out last, and how.",
  wickets: "How many wickets have fallen, or a list of who is out.",
  result: "Who won, or how the previous match between these two teams ended.",
  teams: "Which teams are playing, or which team batted first.",
} as const;

export type Intent = keyof typeof INTENT_MEANINGS;
export const INTENTS = Object.keys(INTENT_MEANINGS) as Intent[];

/** A side named by what it does: the one that bats or bowls now, or that bats first or second in this match. */
export type Role = "batting" | "bowling" | "first" | "second";

/** What code reads from the text. No name, number or side in an answer depends on the model alone. */
export interface Details {
  /** Full names. */
  players: string[];
  /** The side that a question is about: the one that bats or bowls, never the one it is against. */
  side: string | null;
  /** The same, for "the batting team" and the like. Which side that is depends on the match. */
  role: Role | null;
  innings: 1 | 2 | "this" | null;
  /** From 1, as a fan counts them. */
  over: number | null;
}

export interface Question extends Details {
  intent: Intent;
}

const SIDES = [MARINERS.name, FALCONS.name];
export const PLAYERS = [...MARINERS.players, ...FALCONS.players];
const ORDINALS = "first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" ");
const NUMBERS = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty".split(" ");

const INNINGS = /\b(?:(first|1st|second|2nd|this|current) innings|innings (1|2|one|two))\b/g;
const OVER = new RegExp(String.raw`\bover (?:number |no )?(\d+|${NUMBERS.join("|")})\b(?!\.\d)|\b(\d+)(?:st|nd|rd|th) over\b|\b(${ORDINALS.join("|")}) over\b`, "g");

export function readDetails(text: string): Details {
  const plain = simplify(text);
  const innings = new Set([...plain.matchAll(INNINGS)].map(([, word, number]) => inningsOf(word ?? number ?? "")));
  const overs = new Set([...plain.matchAll(OVER)].map(([, after, figure, word]) => numberOf(after ?? figure ?? word ?? "")));
  return {
    players: PLAYERS.filter((name) => playerIn(name).test(plain)),
    side: sideOf(plain),
    role: roleOf(plain),
    // Two of them cannot be answered as one.
    innings: innings.size === 1 ? ([...innings][0] ?? null) : null,
    over: overs.size === 1 ? ([...overs][0] ?? null) : null,
  };
}

/** Small letters, single spaces, and no signs except a point inside a number. */
function simplify(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]s\b/g, "")
    .replace(/[^\p{L}\p{M}\p{N}.]+/gu, " ")
    .replace(/\.(?!\d)/g, " ")
    .replace(/ +/g, " ")
    .trim();
}

function playerIn(name: string): RegExp {
  const [initial = "", surname = ""] = name.toLowerCase().split(". ");
  return new RegExp(`\\b(?:${initial} )?${surname}\\b`, "g");
}

/** The player whose surname a word of the text nearly spells, or null. One slip, or two in a long name. */
export function closestPlayer(text: string): string | null {
  const words = simplify(text).split(" ");
  const near = PLAYERS.filter((name) => {
    const surname = name.toLowerCase().replace(/^.* /, "");
    const allowed = surname.length < 5 ? 0 : surname.length < 8 ? 1 : 2;
    return words.some((word) => slips(word, surname) <= allowed);
  });
  return near.length === 1 ? (near[0] ?? null) : null;
}

/** How many letters were added, left out, changed or swapped with the next one (the Damerau-Levenshtein distance). */
function slips(a: string, b: string): number {
  let [twoBack, back] = [[] as number[], Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const at = (cells: number[], index: number) => cells[index] ?? Infinity;
      const changed = at(back, j - 1) + (a[i - 1] === b[j - 1] ? 0 : 1);
      const swapped = a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? at(twoBack, j - 2) + 1 : Infinity;
      row.push(Math.min(at(back, j) + 1, at(row, j - 1) + 1, changed, swapped));
    }
    [twoBack, back] = [back, row];
  }
  return back[b.length] ?? Infinity;
}

const sideIn = (name: string) => new RegExp(`\\b(against |versus |vs |v )?(?:the )?${name.toLowerCase().replace(/s$/, "s?")}\\b`, "g");

function sideOf(plain: string): string | null {
  const named = SIDES.filter((name) => sideIn(name).test(plain));
  const [only] = named;
  if (only === undefined || named.length > 1) return null;
  const against = [...plain.matchAll(sideIn(only))].some(([, word]) => word !== undefined);
  return against ? otherSide(only) : only;
}

export const otherSide = (side: string) => (side === MARINERS.name ? FALCONS.name : MARINERS.name);

const DOING = "(?:team|side) (?:(?:that|which|who) )?(?:is |are )?";
const ROLES: Record<Role, string> = {
  first: `defending (?:team|side)|${DOING}(?:defending|(?:batting|batted|bats) first|(?:bowling|bowled|bowls) second)`,
  second: `chasing (?:team|side)|${DOING}(?:chasing|(?:batting|batted|bats) second|(?:bowling|bowled|bowls) first)`,
  batting: `(?:current )?(?:batting|current) (?:team|side)|${DOING}batting(?! first| second)(?: right)?(?: now)?`,
  // "The other team" is the one that a fan is not watching bat.
  bowling: `(?:current )?(?:bowling|fielding|other|opposite) (?:team|side)|${DOING}(?:bowling|fielding)(?! first| second)(?: right)?(?: now)?`,
};
const OPPOSITE: Record<Role, Role> = { batting: "bowling", bowling: "batting", first: "second", second: "first" };
// "Which team is batting" asks for a side and does not name one.
const roleIn = (role: Role) => new RegExp(`(?<!\\b(?:which|what) )\\b(against |versus |vs |v )?(?:the )?(?:${ROLES[role]})\\b`, "g");

function roleOf(plain: string): Role | null {
  const named = (Object.keys(ROLES) as Role[]).filter((role) => roleIn(role).test(plain));
  const [only] = named;
  if (only === undefined || named.length > 1) return null;
  return [...plain.matchAll(roleIn(only))].some(([, word]) => word !== undefined) ? OPPOSITE[only] : only;
}

function inningsOf(word: string): 1 | 2 | "this" {
  if (word === "this" || word === "current") return "this";
  return ["first", "1st", "1", "one"].includes(word) ? 1 : 2;
}

function numberOf(word: string): number {
  if (/^\d+$/.test(word)) return Number(word);
  return Math.max(ORDINALS.indexOf(word), NUMBERS.indexOf(word)) + 1;
}

/** Common questions, answered without an AI: at once, free, and also while Google is down. */
const COMMON: Partial<Record<Intent, string[]>> = {
  score: ["score", "what is the score", "current score", "live score", "what is the current score", "who is winning", "who is ahead", "what is the score of Mariners"],
  needed: ["how many runs are needed", "how many runs are needed to win", "what is the target", "target", "what do Mariners need", "what do Mariners need to win", "how many runs do Mariners need", "how many runs do Mariners need to win", "what is the required run rate", "what is the required rate", "required run rate"],
  run_rate: ["what is the run rate", "run rate", "what is the current run rate"],
  overs_left: ["how many overs are left", "how many balls are left", "overs left", "how many overs are remaining"],
  top_scorer: ["who has the most runs", "who has scored the most runs", "who has made the most runs", "who is the top scorer", "top scorer", "who is the highest scorer", "who is the leading run scorer"],
  player: ["how is Vettath doing", "how is Vettath playing", "Vettath", "Vettath score", "what is Vettath score", "how many runs has Vettath made", "how many runs has Vettath scored", "how many runs has Vettath got", "how many wickets has Vettath taken", "how many wickets has Vettath got", "how did Vettath get out", "is Vettath out", "how was Vettath out", "what are Vettath figures"],
  at_crease: ["who is batting", "who is batting now", "who is at the crease", "who is on strike"],
  top_bowler: ["who has the most wickets", "who has taken the most wickets", "who is the top wicket taker", "top wicket taker", "who is the best bowler", "best bowler"],
  bowling_now: ["who is bowling", "who is bowling now"],
  partnership: ["what is the partnership", "partnership", "what is the partnership now", "what is the current partnership", "current partnership"],
  best_partnership: ["what is the best partnership", "best partnership", "what is the biggest partnership", "what is the highest partnership"],
  over: ["what happened in over 5", "over 5", "how many runs came in over 5", "how many runs were scored in over 5", "who bowled over 5"],
  this_over: ["this over", "what happened in this over", "how many runs in this over"],
  last_over: ["last over", "what happened in the last over", "how many runs came in the last over", "how many runs in the last over", "who bowled the last over"],
  best_over: ["which over had the most runs", "which was the most expensive over", "what was the most expensive over", "what was the best over"],
  most_sixes: ["who has hit the most sixes", "who has the most sixes", "most sixes"],
  most_fours: ["who has hit the most fours", "who has the most fours", "most fours"],
  boundaries: ["how many sixes", "how many fours", "how many boundaries", "how many sixes have been hit", "how many fours have been hit", "how many boundaries have been hit", "how many sixes have Mariners hit", "how many fours have Mariners hit"],
  extras: ["how many extras", "extras", "how many wides", "how many extras have been given", "how many wides have been bowled"],
  last_wicket: ["who got out last", "who was out last", "last wicket", "how did the last wicket fall", "what was the last wicket"],
  wickets: ["how many wickets have fallen", "who is out", "how many wickets are down", "how many wickets have Mariners lost"],
  result: ["who won", "who won the last match", "who won the previous match", "last match", "how did the last match end"],
  teams: ["who is playing", "which teams are playing", "who batted first", "which team batted first"],
};

/** They change nothing: "Can you tell me the score please" is "score". A word such as "not" or "powerplay" stays, so the question is not a common one. */
const FILLERS = new Set("a an the is are was were has have had been do does did for of by in to can could you tell me us please i want know so far now currently then hey hi ok".split(" "));

/** How a follow-up question starts. */
const LEAD = /^(?:(?:ok|okay|so|and|but|also|only|just|same|from|with|what about|how about) )+/;

function bare(text: string): string {
  let plain = simplify(text).replace(LEAD, "").replace(/\b(?:in|of) (?:this|the) (?:match|game)\b/g, " ").replace(INNINGS, " ").replace(OVER, " NUMBERED ");
  for (const name of PLAYERS) plain = plain.replace(playerIn(name), "PLAYER");
  for (const name of SIDES) plain = plain.replace(sideIn(name), " ");
  for (const role of Object.keys(ROLES) as Role[]) plain = plain.replace(roleIn(role), " ");
  return plain.split(" ").filter((word) => word !== "" && !FILLERS.has(word)).join(" ");
}

const RULES = new Map(Object.entries(COMMON).flatMap(([intent, texts]) => texts.map((text) => [bare(text), intent as Intent] as const)));

/** The kind of a common question, or null if the text says anything more, or less. */
export function matchRule(text: string): Intent | null {
  return RULES.get(bare(text)) ?? null;
}

/** Whether a text names a side or an innings, or says "now", and nothing else: "in the second innings?" */
export function addsOnly(text: string, { side, role, innings }: Details): boolean {
  return bare(text) === "" && (side !== null || role !== null || innings !== null || /\bnow\b/i.test(text));
}
