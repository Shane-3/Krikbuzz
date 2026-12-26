import { mulberry32, type BallMessage } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import { FALCONS, MARINERS } from "../match/teams.js";
import { bankLine } from "./bank.js";
import { factsOf, isGrounded } from "./grounding.js";
import { simulatedBalls, testBall } from "./test-balls.js";

const four = testBall({ batter: "R. Vettath", bowler: "B. Jathar", runs: { bat: 4, extras: 0, total: 4 }, shot: "drive", zone: "cover" });
const caught = testBall({
  batter: "R. Vettath",
  bowler: "B. Jathar",
  wicket: { kind: "caught", playerOut: "R. Vettath", fielder: "Y. Gadre" },
  shot: "pull",
  zone: "deep midwicket",
});
const says = (ball: BallMessage, text: string) => isGrounded(text, factsOf(ball));

describe("a line that keeps to its ball (M6.3)", () => {
  it.each([
    "Vettath drives Jathar through cover for four.",
    "R. Vettath leans on it, and that is 4.",
    "What a shot from Vettath! Through the covers.",
  ])("is kept: %s", (text) => {
    expect(says(four, text)).toBe(true);
  });

  it("may name the fielder, and the part of the ground in its short form", () => {
    expect(says(caught, "Gadre takes the catch at midwicket and Vettath is gone.")).toBe(true);
  });

  it("may name a place that holds a number word, if the ball went there", () => {
    const dab = testBall({ runs: { bat: 1, extras: 0, total: 1 }, shot: "dab", zone: "third man" });
    expect(says(dab, "Down to third man for a single.")).toBe(true);
    expect(says(four, "Down to third man for four.")).toBe(false);
  });
});

describe("a line that adds something is thrown away (M6.3)", () => {
  it.each([
    ["a player of the match who is not in the ball", "Vettath finds the gap past Gadre."],
    ["the same in small letters", "Vettath finds the gap past gadre."],
    ["a real player", "Vettath drives like Kohli for four."],
    ["a real player at the start", "Kohli drives through cover for four."],
    ["a real player at the start of a later sentence", "Four through cover. Kohli would be proud."],
    ["a team", "Vettath finds the gap for the Mariners."],
    ["a wrong initial", "K. Vettath drives through cover."],
    ["a number in digits", "Vettath moves to 54 with a drive through cover."],
    ["a number in words", "Vettath moves to fifty with a drive through cover."],
    ["a number in two words", "That is twenty-four for Vettath."],
    ["a rank", "The third boundary of the over for Vettath."],
    ["a milestone", "Vettath brings up a century through cover."],
    ["other runs than the ball gave", "Vettath drives through cover for six."],
    ["another part of the ground", "Vettath drives through midwicket for four."],
    ["a wicket that did not fall", "Vettath is caught at cover."],
    ["letters of another alphabet", "Vettath drives through cover. शानदार"],
  ])("%s", (_what, text) => {
    expect(says(four, text)).toBe(false);
  });

  it("another way of getting out", () => {
    expect(says(caught, "Jathar has bowled Vettath.")).toBe(false);
    expect(says({ ...caught, wicket: { kind: "caught", playerOut: "R. Vettath", fielder: "B. Jathar" } }, "Vettath is caught and bowled by Jathar.")).toBe(true);
  });
});

it("500 lines: each is kept as it is, and thrown away with a wrong name or number put in (M6.3)", () => {
  const rand = mulberry32(11);
  const names = [...MARINERS.players, ...FALCONS.players, "V. Kohli", "J. Bumrah"].map((name) => name.replace(/^.* /, ""));
  const balls = simulatedBalls(3, 500);
  expect(balls).toHaveLength(500);
  for (const ball of balls) {
    const { text } = bankLine(ball);
    expect(says(ball, text), text).toBe(true);
    const inBall = JSON.stringify([ball.batter, ball.bowler, ball.wicket]);
    const others = names.filter((name) => !inBall.includes(name));
    const name = others[Math.floor(rand() * others.length)] ?? "";
    for (const added of [` ${name} looks on.`, ` It beats ${name}.`, " That is 57 now.", " That is eleven now."]) expect(says(ball, text + added), text + added).toBe(false);
  }
});
