import type { Exchange } from "@krikbuzz/shared";
import { addsOnly, otherSide, readDetails, type Details } from "./question.js";

export type { Exchange };

/** A question as it stands on its own: the text that says its kind, and what code reads. */
export interface InContext {
  text: string;
  details: Details;
}

/**
 * Reads a question together with the ones before it, newest first (M6.4). "And Falcons?" asks the last
 * question again for another side, and "he" is the player of the last answer. The earlier texts come
 * from the page, so only names of this match are taken from an answer, and no AI ever sees one.
 */
export function inContext(text: string, [last, ...before]: readonly Exchange[]): InContext {
  if (last === undefined) return { text, details: readDetails(text) };
  const full = withNames(text, last.answer);
  const details = readDetails(full);
  if (!addsOnly(full, details)) return { text: full, details };
  const asked = inContext(last.question, before);
  // Each side bats in one innings, so a new side and an old innings could contradict each other.
  const { side, role, innings } = details.side ?? details.role ?? details.innings ? details : asked.details;
  return { text: asked.text, details: { ...asked.details, side, role, innings } };
}

const OTHER = /\b(?:the )?(?:other|opposite) (?:team|side)\b/gi;
const PERSON = /\b(?:(he|she|him|that (?:player|batter|batsman|bowler))|his|her)\b/gi;
/** Whoever took the wicket is not the one that the sentence is about. */
const TAKERS = /\b(?:(?:bowled|caught|stumped|run out) by|lbw to|off) \w+/g;

function withNames(text: string, answer: string): string {
  const { players, side } = readDetails(answer.replace(TAKERS, ""));
  const [player] = players;
  const named = side === null ? text : text.replace(OTHER, otherSide(side));
  if (player === undefined || players.length > 1 || readDetails(text).players.length > 0) return named;
  return named.replace(PERSON, (_word, whole?: string) => (whole === undefined ? `${player}'s` : player));
}
