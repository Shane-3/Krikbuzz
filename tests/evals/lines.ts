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
