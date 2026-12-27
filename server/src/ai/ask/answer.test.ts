import { mulberry32, type Answer } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import { applyToMatch, newMatch, nextDelivery } from "../../match/simulator.js";
import { FALCONS, MARINERS } from "../../match/teams.js";
import { answerTo } from "./answer.js";
import { matchSoFar, type MatchSoFar } from "./match.js";
import { INTENTS, type Intent, type Question } from "./question.js";
import { bowlInnings, type What } from "./test-match.js";

// 14 for 2 after 1.3 overs. Pereira is bowled at 6 and Vettath caught at 14; Mundkur and Alvares are in.
const START: What[] = [4, 1, 0, "wd", "W", 6, 0, 2, "C", 0];
const first = bowlInnings(MARINERS, FALCONS, START);
const allOut = bowlInnings(MARINERS, FALCONS, [...START, ...Array<What>(8).fill("W")]);
const chase = bowlInnings(FALCONS, MARINERS, [1, 0, 2], 15);

const inFirst = matchSoFar(1, [first, []], "Falcons won by 3 wickets");
const inChase = matchSoFar(1, [allOut, chase], null);
const atBreak = matchSoFar(1, [allOut, []], null);
const notStarted = matchSoFar(2, [[], []], "Match tied");

const ask = (match: MatchSoFar, intent: Intent, details: Partial<Question> = {}): Answer => answerTo({ intent, players: [], side: null, role: null, innings: null, over: null, ...details }, match);
const says = (...args: Parameters<typeof ask>) => ask(...args).answer;

describe("the answer to each kind of question (M6.4)", () => {
  it("score", () => {
    expect(ask(inFirst, "score")).toEqual({ answer: "Mariners are 14 for 2 after 1.3 overs.", from: "the first innings, up to 1.3 overs" });
    expect(says(inChase, "score")).toBe("Falcons are 3 for 0 after 0.3 overs. Mariners made 14, all out, in 2.5 overs. Falcons need 12 more runs from 117 balls.");
    expect(says(atBreak, "score")).toBe("Mariners made 14, all out, in 2.5 overs. Falcons need 15 runs from 120 balls.");
    expect(ask(inChase, "score", { innings: 1 })).toEqual({ answer: "Mariners made 14, all out, in 2.5 overs.", from: "the whole first innings" });
    expect(says(inChase, "score", { side: "Mariners" })).toBe("Mariners made 14, all out, in 2.5 overs.");
    expect(says(inFirst, "score", { side: "Falcons" })).toBe("Falcons have not batted yet.");
    expect(says(inFirst, "score", { innings: 2 })).toBe("The second innings has not started yet.");
  });

  it("needed", () => {
    expect(says(inFirst, "needed")).toBe("Mariners are batting first, so there is no target yet.");
    expect(says(inChase, "needed")).toBe("Falcons need 12 runs from 117 balls, which is 0.62 an over. The target is 15.");
  });

  it("run_rate and overs_left", () => {
    expect(says(inFirst, "run_rate")).toBe("Mariners are scoring 9.33 an over: 14 runs in 1.3 overs.");
    expect(says(inChase, "run_rate", { innings: 1 })).toBe("Mariners scored 4.94 an over: 14 runs in 2.5 overs.");
    expect(says(inFirst, "overs_left")).toBe("Mariners have 18.3 overs left, which is 111 balls.");
  });

  it("top_scorer", () => {
    expect(ask(inChase, "top_scorer")).toEqual({ answer: "R. Vettath of Mariners has the most runs, 7 from 4 balls.", from: "the whole first innings and 0.3 overs of the second" });
    expect(says(inChase, "top_scorer", { side: "Falcons" })).toBe("G. Chitnis of Falcons has the most runs, 2 from 2 balls.");
    expect(says(inChase, "top_scorer", { innings: "this" })).toBe("G. Chitnis of Falcons has the most runs, 2 from 2 balls.");
    expect(says(matchSoFar(1, [bowlInnings(MARINERS, FALCONS, [1, 1]), []], null), "top_scorer")).toBe("R. Vettath and A. Pereira have the most runs, 1 each.");
    expect(says(matchSoFar(1, [bowlInnings(MARINERS, FALCONS, [0]), []], null), "top_scorer")).toBe("Nobody has scored a run yet.");
  });

  it("knows a team by what it does, and not only by its name", () => {
    expect(ask(inChase, "top_scorer", { role: "batting" })).toEqual({ answer: "G. Chitnis of Falcons has the most runs, 2 from 2 balls.", from: "the second innings, up to 0.3 overs" });
    expect(says(inChase, "top_scorer", { role: "bowling" })).toBe("R. Vettath of Mariners has the most runs, 7 from 4 balls.");
    expect(says(inChase, "score", { role: "first" })).toBe("Mariners made 14, all out, in 2.5 overs.");
    expect(says(inChase, "boundaries", { role: "second" })).toBe("Falcons have hit 0 fours and 0 sixes.");
    expect(says(inChase, "top_bowler", { role: "bowling" })).toBe("No bowler has a wicket yet.");
    expect(says(atBreak, "top_scorer", { role: "batting" })).toBe("Falcons have not batted yet.");
    // A name says more than a role.
    expect(says(inChase, "score", { role: "batting", side: "Mariners" })).toBe("Mariners made 14, all out, in 2.5 overs.");
  });

  it("player", () => {
    expect(says(inFirst, "player", { players: ["R. Vettath"] })).toBe("R. Vettath made 7 from 4 balls, with 1 four. Vettath caught by Ardhapure off Lele.");
    expect(says(inFirst, "player", { players: ["K. Mundkur"] })).toBe("K. Mundkur has 6 from 2 balls, with 1 six, and is not out.");
    expect(says(inFirst, "player", { players: ["B. Jathar"] })).toBe("B. Jathar has taken 1 wicket for 12 runs in 1 over, 12 an over.");
    expect(says(inChase, "player", { players: ["N. Kamat", "S. Kolhe"] })).toBe(
      "N. Kamat made 0 from 1 ball. Kamat bowled by Lele. N. Kamat has taken no wicket for 3 runs in 0.3 overs, 6 an over. S. Kolhe made 0 from 1 ball. Kolhe bowled by Mahajani.",
    );
    expect(says(inFirst, "player", { players: ["W. Thosar"] })).toBe("W. Thosar has not batted or bowled yet in this match.");
  });

  it("at_crease", () => {
    expect(says(inFirst, "at_crease")).toBe("K. Mundkur has 6 from 2 balls and T. Alvares has 0 from 1 ball for Mariners. Alvares is on strike.");
    const out = matchSoFar(1, [bowlInnings(MARINERS, FALCONS, [4, "W"]), []], null);
    expect(says(out, "at_crease")).toBe("A. Pereira has 0 from 0 balls for Mariners. A new batter is coming in.");
  });

  it("top_bowler", () => {
    expect(says(inFirst, "top_bowler")).toBe("B. Jathar and C. Lele have the most wickets, 1 each.");
    expect(says(inChase, "top_bowler")).toBe("E. Mahajani of Falcons has the most wickets, 5 for 0 in 0.5 overs.");
    expect(says(inChase, "top_bowler", { side: "Mariners" })).toBe("No bowler has a wicket yet.");
    expect(says(inFirst, "top_bowler", { side: "Mariners" })).toBe("Mariners have not bowled yet.");
  });

  it("bowling_now", () => {
    expect(says(inFirst, "bowling_now")).toBe("C. Lele is bowling, with 1 wicket for 2 runs in 0.3 overs, 4 an over.");
    const between = matchSoFar(1, [bowlInnings(MARINERS, FALCONS, [0, 0, 0, 0, 0, 0]), []], null);
    expect(says(between, "bowling_now")).toBe("B. Jathar has just finished an over. The next bowler is not known yet.");
  });

  it("partnership and best_partnership", () => {
    expect(says(inFirst, "partnership")).toBe("T. Alvares and K. Mundkur have put on 0 from 1 ball for wicket 3.");
    const out = matchSoFar(1, [bowlInnings(MARINERS, FALCONS, [4, "W"]), []], null);
    expect(says(out, "partnership")).toBe("A wicket has just fallen, so a new partnership is about to start. The last one made 4 from 2 balls.");
    expect(says(inChase, "best_partnership")).toBe("The best partnership is 8 from 4 balls, by K. Mundkur and R. Vettath of Mariners.");
  });

  it("over, this_over and last_over", () => {
    expect(ask(inChase, "over", { over: 1 })).toEqual({
      answer: "Over 1 of the first innings gave 12 runs and 1 wicket. B. Jathar bowled it. Over 1 of the second innings has given 3 runs and no wicket so far. N. Kamat is bowling it.",
      from: "over 1 of both innings",
    });
    expect(ask(inFirst, "this_over")).toEqual({ answer: "Over 2 of the first innings has given 2 runs and 1 wicket so far. C. Lele is bowling it.", from: "over 2 of the first innings" });
    expect(says(inFirst, "last_over")).toBe("Over 1 of the first innings gave 12 runs and 1 wicket. B. Jathar bowled it.");
    // The last over of an innings that ended early is over too.
    expect(says(atBreak, "last_over")).toBe("Over 3 of the first innings gave 0 runs and 5 wickets. E. Mahajani bowled it.");
    expect(says(inFirst, "over", { over: 9 })).toBe("Over 9 has not been bowled yet.");
    expect(says(inFirst, "over", { over: 45 })).toBe("There is no over 45. An innings has 20.");
    expect(says(inChase, "last_over", { innings: 2 })).toBe("No over of the second innings has ended yet.");
  });

  it("best_over", () => {
    expect(says(inFirst, "best_over")).toBe("The most runs in one over is 12, in over 1 of the first innings.");
  });

  it("most_sixes, most_fours and boundaries", () => {
    expect(says(inFirst, "most_sixes")).toBe("K. Mundkur of Mariners has hit the most sixes, 1.");
    expect(says(inFirst, "most_fours")).toBe("R. Vettath of Mariners has hit the most fours, 1.");
    expect(says(inChase, "most_sixes", { innings: 2 })).toBe("Nobody has hit a six yet.");
    expect(says(inFirst, "boundaries")).toBe("Mariners have hit 1 four and 1 six.");
    expect(says(inChase, "boundaries")).toBe("Mariners have hit 1 four and 1 six. Falcons have hit 0 fours and 0 sixes. Together, that is 1 four and 1 six.");
  });

  it("extras", () => {
    expect(says(inChase, "extras")).toBe("Mariners were given 1 extra: 1 from wides. Falcons were given 0 extras.");
  });

  it("last_wicket and wickets", () => {
    expect(says(inFirst, "last_wicket")).toBe("Vettath caught by Ardhapure off Lele, at 14 for 2 after 1.2 overs.");
    expect(says(inChase, "last_wicket")).toBe("Lotlikar bowled by Mahajani, at 14 for 10 after 2.5 overs.");
    expect(says(inChase, "last_wicket", { role: "batting" })).toBe("Falcons have not lost a wicket yet.");
    expect(says(inChase, "last_wicket", { innings: 1 })).toBe("Lotlikar bowled by Mahajani, at 14 for 10 after 2.5 overs.");
    expect(says(inFirst, "wickets")).toBe("Mariners have lost 2 wickets: A. Pereira at 6 for 1 and R. Vettath at 14 for 2.");
    expect(says(inChase, "wickets")).toBe("Falcons have not lost a wicket yet.");
  });

  it("result and teams", () => {
    expect(ask(inFirst, "result")).toEqual({ answer: "In the last match, Falcons won by 3 wickets. This match is still going on.", from: "the match before this one" });
    expect(says(notStarted, "result")).toBe("The last match was tied. This match is still going on.");
    expect(says(inChase, "result")).toBe("There is no result of an earlier match. This match is still going on.");
    expect(says(inFirst, "teams")).toBe("Mariners and Falcons are playing. Mariners batted first.");
  });
});

describe("an answer at any moment of a match", () => {
  it("before the first ball says so", () => {
    expect(ask(notStarted, "top_scorer")).toEqual({ answer: "No ball of this match has been bowled yet.", from: "this match" });
  });

  it("is a full sentence with no hole in it, for every kind of question", () => {
    const rand = mulberry32(7);
    let match = newMatch(MARINERS, FALCONS);
    const balls: [ReturnType<typeof bowlInnings>, ReturnType<typeof bowlInnings>] = [[], []];
    for (let n = 0; !match.ended; n++) {
      const planned = nextDelivery(match, rand);
      match = applyToMatch(match, planned);
      balls[planned.innings - 1]?.push(planned.d);
      if (n % 7 !== 0 && !match.ended) continue;
      const now = matchSoFar(1, balls, "Match tied");
      for (const intent of INTENTS) {
        const { answer, from } = ask(now, intent, { players: ["N. Kamat"], over: 3 });
        expect(answer, `${intent} after ball ${String(n)}`).toMatch(/^[A-Z].*\.$/);
        expect(`${answer} ${String(from)}`).not.toMatch(/undefined|null|NaN|(?<!\.)\b1 (balls|runs|wickets|fours|sixes|overs)\b| {2}/);
      }
    }
  });

  it("gives the result once the match has ended", () => {
    const won = matchSoFar(1, [allOut, bowlInnings(FALCONS, MARINERS, [6, 6, 4], 15)], null);
    expect(says(won, "needed")).toBe("Falcons won by 10 wickets.");
    expect(says(won, "score")).toBe("Falcons won by 10 wickets. Falcons made 16 for 0 in 0.3 overs. Mariners made 14, all out, in 2.5 overs.");
    expect(says(won, "result")).toBe("Falcons won by 10 wickets.");
  });
});
