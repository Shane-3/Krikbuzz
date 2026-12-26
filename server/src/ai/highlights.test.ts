import { deliveryOf, describeResult, inningsEnd, matchResult, storyOf, type Delivery } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import { teamsForRound } from "../match/rounds.js";
import { describeInnings, fill, reworded } from "./highlights.js";
import { simulatedBalls } from "./test-balls.js";

/** Both innings of 60 simulated matches, as the summary gets them. */
function innings() {
  const balls = simulatedBalls(11, 60 * 239);
  const rounds = [...new Set(balls.map(({ round }) => round))].slice(0, -1);
  return rounds.flatMap((round) => {
    const of = (n: 1 | 2) => balls.filter((ball) => ball.round === round && ball.innings === n).map(deliveryOf);
    const [first, chase] = teamsForRound(round);
    const one = storyOf(of(1));
    const two = storyOf(of(2), one.state.runs + 1);
    const result = describeResult(matchResult(one.state, two.state), first.name, chase.name);
    return [
      { story: one, text: describeInnings(one, first.name, { chaser: chase.name }) },
      { story: two, text: describeInnings(two, chase.name, { result }) },
    ];
  });
}

const ball = (parts: Partial<Delivery>): Delivery => ({ batter: "R. Vettath", nonStriker: "A. Pereira", bowler: "S. Kolhe", runs: { bat: 0, extras: 0 }, extraType: null, byeType: null, wicket: null, ...parts });
const texts = ({ summary, highlights }: ReturnType<typeof describeInnings>) => [summary, ...highlights.map(({ text, values }) => fill(text, values))];

describe("what is said about an innings (G2)", () => {
  it("is one summary and exactly three highlights, for every innings", () => {
    const all = innings();
    expect(all.length).toBeGreaterThan(100);
    for (const { story, text } of all) {
      expect(inningsEnd(story.state)).not.toBeNull();
      expect(text.highlights).toHaveLength(3);
      expect(new Set(texts(text)).size).toBe(4);
      for (const one of texts(text)) expect(one).toMatch(/^[A-Z][A-Za-z0-9 ,.]+\.$/);
    }
  });

  it("names the best batter, the best bowler and the biggest over or stand, with the figures of the engine", () => {
    for (const { story: { state, stands, overs }, text } of innings()) {
      const [, batter, ...others] = texts(text);
      expect(batter).toContain(` ${String(Math.max(...Object.values(state.batters).map(({ runs }) => runs)))} run`);
      const wickets = Math.max(...Object.values(state.bowlers).map((bowler) => bowler.wickets));
      if (wickets > 0) expect(others[0]).toContain(` took ${String(wickets)} wicket`);
      const stand = Math.max(...stands.map(({ runs }) => runs));
      expect(others.at(-1)).toContain(wickets > 0 && stand >= 50 ? ` put on ${String(stand)} runs` : wickets > 0 ? ` gave away ${String(Math.max(...overs.map(({ runs }) => runs)))} run` : " ");
    }
  });

  it("reads as a fan would say it", () => {
    const wicket = (playerOut: string) => ({ kind: "bowled" as const, playerOut, fielder: null });
    const story = storyOf([ball({ runs: { bat: 4, extras: 0 } }), ball({ runs: { bat: 1, extras: 0 } }), ball({ batter: "A. Pereira", nonStriker: "R. Vettath", wicket: wicket("A. Pereira") })]);
    expect(texts(describeInnings(story, "Mariners", { chaser: "Falcons" }))).toEqual([
      "Mariners made 5 for 1 in 0.3 overs. Falcons need 6 runs to win.",
      "Vettath made 5 runs from 2 balls.",
      "Kolhe took 1 wicket for 5 runs in 0.3 overs.",
      "Kolhe gave away 5 runs in over 1.",
    ]);
    expect(texts(describeInnings(story, "Falcons", { result: "Mariners won by 9 runs" }))[0]).toBe("Mariners won by 9 runs. Falcons made 5 for 1 in 0.3 overs.");
  });

  it("prefers the bowler who gave away less, if two took as many wickets", () => {
    const wicket = (playerOut: string) => ({ kind: "bowled" as const, playerOut, fielder: null });
    const over = (bowler: string, first: Partial<Delivery>, batter: string, nonStriker: string) => [ball({ bowler, batter, nonStriker, ...first }), ...Array.from({ length: 5 }, () => ball({ bowler, batter, nonStriker }))];
    // Kolhe gives away 4 runs and a wicket, and then Lele a wicket and nothing else.
    const balls = [
      ...over("S. Kolhe", { runs: { bat: 4, extras: 0 } }, "R. Vettath", "A. Pereira").slice(0, 5), ball({ wicket: wicket("R. Vettath") }),
      ...over("B. Lele", {}, "A. Pereira", "K. Mundkur").slice(0, 5), ball({ bowler: "B. Lele", batter: "A. Pereira", nonStriker: "K. Mundkur", wicket: wicket("A. Pereira") }),
    ];
    expect(texts(describeInnings(storyOf(balls), "Mariners", { chaser: "Falcons" }))[2]).toBe("Lele took 1 wicket for 0 runs in 1 over.");
  });

  it("still has three highlights if no wicket fell", () => {
    const story = storyOf([ball({ runs: { bat: 6, extras: 0 } })], 5);
    expect(texts(describeInnings(story, "Falcons", { result: "Falcons won by 10 wickets" })).slice(1)).toEqual([
      "Vettath made 6 runs from 1 ball.",
      "Kolhe gave away 6 runs in over 1.",
      "Vettath and Pereira put on 6 runs from 1 ball.",
    ]);
  });
});

describe("the wording of an AI", () => {
  const draft = { about: "the best bowler", text: "{bowler} took {wickets} for {runs} in {overs}.", values: { bowler: "Kolhe", wickets: "3 wickets", runs: "24 runs", overs: "4 overs" } };

  it("is used with the figures filled in by code, in any order", () => {
    expect(reworded("What a spell from {bowler}, with {wickets} for {runs} in {overs}!", draft)).toBe("What a spell from Kolhe, with 3 wickets for 24 runs in 4 overs!");
    expect(reworded("In {overs}, {bowler} took {wickets} for {runs}.", draft)).toBe("In 4 overs, Kolhe took 3 wickets for 24 runs.");
  });

  it.each([
    ["leaves out a figure", "{bowler} took {wickets} for {runs}."],
    ["uses a figure twice", "{bowler} took {wickets} for {runs} in {overs}, yes, {overs}."],
    ["has a slot that does not exist", "{bowler} took {wickets} for {runs} in {overs} at {ground}."],
    ["writes a number itself", "{bowler} took {wickets} for {runs} in {overs} with 12 dot balls."],
    ["writes a number in words", "{bowler} took {wickets} for {runs} in {overs}, a record two times."],
    ["names a player", "{bowler} took {wickets} for {runs} in {overs} to beat Vettath."],
    ["names a stranger", "{bowler} took {wickets} for {runs} in {overs} like Warne."],
    ["says how someone was out", "{bowler} took {wickets} for {runs} in {overs}, all caught."],
    ["puts two facts side by side with no word between", "{bowler} took {wickets} {runs} in {overs}."],
    ["has no end", "{bowler} took {wickets} for {runs} in {overs} and"],
    ["is too long for a phone", `{bowler} took {wickets} for {runs} in {overs}, ${"so good, ".repeat(12)}yes.`],
    ["is empty", ""],
  ])("is refused if it %s", (_what, text) => {
    expect(reworded(text, draft)).toBeNull();
  });

  it("would accept every sentence that code prepares, so a refusal is never about the figures", () => {
    for (const { text } of innings()) for (const one of text.highlights) expect(reworded(one.text, one)).toBe(fill(one.text, one.values));
  });
});
