import { ABUSE, ABUSE_ANYWHERE } from "./words.js";

/** Letters of other alphabets that look like ours: Cyrillic, then Greek. */
const LOOKALIKES = pairs("аa еe оo рp сc хx уy іi кk нh тt мm вb ѕs αa εe οo ρp ιi κk υu νv τt");
const SYMBOLS = pairs("0o 1i 3e 4a 5s 7t @a $s !i |i");

const LETTER = String.raw`[\p{L}\p{M}]`;
const ALONE = [`(?<!${LETTER})`, `(?!${LETTER})`] as const;

const WORDS = new RegExp(ALONE.join(`(?:${ABUSE.map(toPattern).join("|")})`), "u");
const LETTERS_APART = new RegExp(ABUSE.map(toPattern).join("|"), "u");
const ANYWHERE = new RegExp(ABUSE_ANYWHERE.map(toPattern).join("|"), "u");

/**
 * The local part of moderation (M5.4): it undoes the usual ways to hide a word, then checks a list.
 * It works with the AI down, and it answers at once.
 */
export function isAbusive(text: string): boolean {
  const plain = simplify(text);
  const spaced = plain.replace(/[^\p{L}\p{M}*]+/gu, " ");
  // "fu.ck" is one word with a dot in it, and "bitch.leave" is two words, so both readings are checked.
  const undotted = plain.replace(/(?<=\p{L})[^\p{L}\p{M}*\s]+(?=\p{L})/gu, "");
  // Letters written one by one: "f u c k", "f.u.c.k".
  const spelled = spaced.match(/(?<![\p{L}\p{M}*])\p{L}(?: \p{L}(?![\p{L}\p{M}*]))+/gu) ?? [];
  return (
    WORDS.test(spaced) ||
    WORDS.test(undotted) ||
    spelled.some((letters) => LETTERS_APART.test(letters.replaceAll(" ", ""))) ||
    ANYWHERE.test(spaced.replace(/[ *]/g, ""))
  );
}

/** Lower case, no accents or invisible characters, and letters in place of the symbols that stand for them. */
function simplify(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\p{Cf}]/gu, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[\u0370-\u04ff]/g, (letter) => LOOKALIKES.get(letter) ?? letter)
    .replace(/[013457@$]|[!|](?=\p{L})/gu, (symbol) => SYMBOLS.get(symbol) ?? symbol);
}

/**
 * "ass" becomes a+s{2,}: a letter may be repeated, and one * may stand for it, except at the start.
 * Each part begins with a different character from the one before, so a long text cannot make this slow.
 */
function toPattern(entry: string): string {
  const { word, ending } = entry.endsWith("~") ? { word: entry.slice(0, -1), ending: `${LETTER}*` } : { word: entry, ending: "" };
  const runs = simplify(word).replace(/[^\p{L}\p{M} ]/gu, " ").match(/(.)\1*/gu) ?? [];
  const parts = runs.map((run, i) => {
    const letter = run.charAt(0);
    if (letter === " ") return " ";
    const repeated = `${letter}{${String(run.length)},}`;
    return i === 0 ? repeated : `(?:${repeated}|\\*{${String(run.length)}})`;
  });
  return parts.join("") + ending;
}

function pairs(list: string): Map<string, string> {
  return new Map(list.split(" ").map((pair) => [pair.charAt(0), pair.slice(1)]));
}
