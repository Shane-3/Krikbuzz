import { describe, expect, it } from "vitest";
import { isAbusive } from "../../server/src/chat/filter.js";
import { moderationLines } from "../evals/lines.js";

describe("the local filter (M5.4, M5.5)", () => {
  // Mostly "bitch", because "fuck" is also caught by the rule for one space and would hide a fault in the others.
  it.each([
    ["plain", "fuck you"],
    ["capitals", "FUCK YOU"],
    ["repeated letters", "fuuuuckkk you"],
    ["spaces", "what a b i t c h"],
    ["one space", "fu ck you"],
    ["dots", "b.i.t.c.h"],
    ["a dot inside", "you bi.tch"],
    ["symbols for letters", "you @$$hole"],
    ["numbers for letters", "b1tch"],
    ["stars", "f**k you"],
    ["accents", "fück you"],
    ["letters from another alphabet", "fuсk you"], // the third letter is Cyrillic
    ["wide letters", "ｆｕｃｋ you"],
    ["invisible characters", "you bi\u200bt\ufeffch"],
    ["punctuation after it", "you bitch!!!"],
    ["quotes around it", "\"bitch\""],
    ["another ending", "motherfuckers"],
    ["a phrase over more spaces", "kill   yourself"],
    ["Hindi", "abe chutiye"],
    ["Tamil", "dei thevidiya paiya"],
  ])("blocks abuse hidden by %s", (_trick, text) => {
    expect(isAbusive(text)).toBe(true);
  });

  it.each([
    "killed that ball",
    "Dickwella and Botha at Scunthorpe",
    "455 for 5, Kohli 82* off 53",
    "grand innings",
    "pass hole at cover",
    "as good as it gets",
    "kya chakka mara",
    "usko chot lagi hai", // an injury; "choot" with two is abuse
    "half ***",
  ])("allows: %s", (text) => {
    expect(isAbusive(text)).toBe(false);
  });

  it("wrongly blocks no clean line of the test set", () => {
    expect(moderationLines().filter((line) => !line.abuse && isAbusive(line.text))).toEqual([]);
  });

  it.each(["English", "Hindi", "Tamil"])("blocks at least three quarters of the abuse in %s without the AI", (language) => {
    const abuse = moderationLines().filter((line) => line.abuse && line.language === language);
    expect(abuse.filter((line) => isAbusive(line.text)).length / abuse.length).toBeGreaterThanOrEqual(0.75);
  });

  it("takes under 20 ms for the worst texts a fan could send, because it blocks the ball loop while it runs", () => {
    const parts = ["f", "*", "s", "@", "a ", "f*", "m*", "fu", "a.", "ki ", "ⓕ"];
    isAbusive("warm up");
    for (const part of parts) {
      const text = part.repeat(280).slice(0, 279) + "x";
      const started = performance.now();
      isAbusive(text);
      expect(performance.now() - started, part).toBeLessThan(20);
    }
  });
});
