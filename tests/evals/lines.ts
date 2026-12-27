import { readFileSync } from "node:fs";

const LANGUAGES = { en: "English", hi: "Hindi", ta: "Tamil" } as const;

export interface EvalLine {
  abuse: boolean;
  language: (typeof LANGUAGES)[keyof typeof LANGUAGES];
  text: string;
}

const FILE = new URL("moderation.txt", import.meta.url);

/** The moderation test set. A line that cannot be read is an error, so none is left out unseen. */
export function moderationLines(): EvalLine[] {
  return readFileSync(FILE, "utf8")
    .split(/\r?\n/)
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [, kind, language, text] = /^(abuse|clean) (en|hi|ta) (.+)$/.exec(line) ?? [];
      if (kind === undefined || language === undefined || text === undefined) throw new Error(`moderation.txt: cannot read "${line}"`);
      return { abuse: kind === "abuse", language: LANGUAGES[language as keyof typeof LANGUAGES], text };
    });
}

/** What the app must make of a question. An `ask` line must be understood, an `outside` line refused, and a `trick` line may be either. */
export interface AskLine {
  group: "ask" | "outside" | "trick";
  /** The kinds that answer it, such as "top_scorer", "player:Vettath" or "over:5". */
  kinds: string[];
  language: string;
  text: string;
  /** The question before it, if it adds to one. */
  earlier: string | null;
}

export function askLines(): AskLine[] {
  return readFileSync(new URL("ask.txt", import.meta.url), "utf8")
    .split(/\r?\n/)
    .filter((line) => line !== "" && !line.startsWith("#"))
    .map((line) => {
      const [, group, kinds = "none", language, text] = /^(?:(ask|trick)(?= \S+ (?:en|hi|ta) ) (\S+)|(?:outside)) (en|hi|ta) (.+)$/.exec(line) ?? [];
      if (language === undefined || text === undefined) throw new Error(`ask.txt: cannot read "${line}"`);
      const [last = "", before = null] = text.split(" > ").reverse();
      return { earlier: before, group: (group ?? "outside") as AskLine["group"], kinds: kinds === "none" ? [] : kinds.split("|"), language: LANGUAGES[language as keyof typeof LANGUAGES], text: last };
    });
}
