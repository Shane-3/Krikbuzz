import { ballMark } from "./BallMark.js";
import type { BallMessage } from "@krikbuzz/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fromSnapshot } from "../live/match.js";
import type { StreamState } from "../live/stream.js";
import { bowler, snapshotOf, type What } from "../live/test-balls.js";
import { announcement } from "./announce.js";
import { MatchScreen } from "./MatchScreen.js";

const matchOf = (balls: BallMessage[]) => fromSnapshot(snapshotOf(balls));
const played = (...what: What[]) => matchOf(what.map(bowler()));

/** The page as a fan reads it: text only, one space between pieces. */
function read(state: Partial<StreamState>): string {
  const html = renderToStaticMarkup(<MatchScreen state={{ status: "live", match: null, caughtUp: 0, ...state }} />);
  return html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
}

describe("what the match screen says", () => {
  it("in the first innings: score, overs, run rate, both batters and the bowler", () => {
    const text = read({ match: played(4, 1, "wd", 0) });
    for (const part of ["Mariners batting, first innings", "6/0", "0.3 overs", "12 an over", "A 5 (2)", "B 0 (1)", "V 0/6 (0.3)"]) expect(text).toContain(part);
  });

  it("in a chase: what is needed", () => {
    const bowl = bowler();
    const first = [bowl(6), bowl(4), ...Array.from({ length: 10 }, () => bowl("W"))];
    const text = read({ match: matchOf([...first, bowl(1)]) });
    expect(text).toContain("Falcons batting, second innings");
    expect(text).toContain("Need 10 from 119 balls");
    expect(text).not.toContain("an over");
  });

  it("when a match ends: who won, and in the next one: how the last one ended", () => {
    const bowl = bowler();
    const balls = [...Array.from({ length: 10 }, () => bowl("W")), bowl(1)];
    expect(read({ match: matchOf(balls) })).toContain("Falcons won by 10 wickets");
    const next = fromSnapshot({ ...snapshotOf([bowl(0)]), lastResult: "Falcons won by 10 wickets" });
    expect(read({ match: next })).toContain("Last match: Falcons won by 10 wickets");
  });

  it("names a batter who has just been out", () => {
    expect(read({ match: played(4, "W") })).toMatch(/A 4 \(2\) out/);
  });

  it("gives the overs as a table too, for those who cannot see the wall", () => {
    const html = renderToStaticMarkup(<MatchScreen state={{ status: "live", match: played(4, 0, 0, 0, "W", 0, 6), caughtUp: 0 }} />);
    expect(html).toContain("<td>4</td><td>1</td>");
    expect(html).toContain("<td>6</td><td>0</td>");
  });

  it("lists the latest ball first, numbered as a scorer does", () => {
    expect(read({ match: played(1, "wd", 0, 0, 0, 0, 0) })).toMatch(/0\.6 .*0\.5 .*0\.2 .*0\.2 .*0\.1 /);
  });
});

describe("the colour of a side", () => {
  it("stays with the balls it batted after the innings changes", () => {
    const bowl = bowler();
    const match = matchOf([bowl(4), ...Array.from({ length: 10 }, () => bowl("W")), bowl(0)]);
    const html = renderToStaticMarkup(<MatchScreen state={{ status: "live", match, caughtUp: 0 }} />);
    expect(html).toMatch(/^<div data-batting="away"/);
    expect(html.match(/<li data-batting="(home|away)"/g)).toEqual(['<li data-batting="away"', ...Array.from({ length: 11 }, () => '<li data-batting="home"')]);
  });
});

describe("the states of the match screen (M7.2)", () => {
  const match = played(4, 1);
  it.each([
    ["loading", { status: "loading" }, "Loading the match"],
    ["a match that did not load", { status: "failed" }, "The match did not load. Trying again."],
    ["an unknown match", { status: "not_found" }, "There is no match here."],
    ["offline with nothing loaded", { status: "offline" }, "You are offline. The match will load when you are back."],
    ["reconnecting", { status: "reconnecting", match }, "Reconnecting. Score as of 0.2"],
    ["offline", { status: "offline", match }, "You are offline. Score from "],
    ["caught up", { match, caughtUp: 7 }, "Caught up: 7 balls"],
    ["caught up by one", { match, caughtUp: 1 }, "Caught up: 1 ball "],
  ] as const)("%s", (_name, state, words) => {
    expect(read(state)).toContain(words);
  });

  it("keeps the score on the screen while there is no connection", () => {
    expect(read({ status: "reconnecting", match })).toContain("5/0");
    expect(read({ status: "offline", match })).toContain("5/0");
  });
});

describe("the mark of a ball, in a scorer's notation", () => {
  const ball = (over: Partial<BallMessage>): BallMessage => ({ ...bowler()(0), ...over });
  it.each([
    ["0", {}],
    ["3", { runs: { bat: 3, extras: 0, total: 3 } }],
    ["W", { wicket: { kind: "bowled", playerOut: "A", fielder: null } }],
    ["wd", { extraType: "wide", runs: { bat: 0, extras: 1, total: 1 } }],
    ["3wd", { extraType: "wide", runs: { bat: 0, extras: 3, total: 3 } }],
    ["nb", { extraType: "no_ball", runs: { bat: 0, extras: 1, total: 1 } }],
    ["4nb", { extraType: "no_ball", runs: { bat: 4, extras: 1, total: 5 } }],
    ["nb 2lb", { extraType: "no_ball", byeType: "leg_bye", runs: { bat: 0, extras: 3, total: 3 } }],
    ["1b", { extraType: "bye", runs: { bat: 0, extras: 1, total: 1 } }],
    ["2lb", { extraType: "leg_bye", runs: { bat: 0, extras: 2, total: 2 } }],
  ] as const)("%s", (mark, over) => {
    const { text, below } = ballMark(ball(over));
    expect(below === null ? text : `${text} ${below}`).toBe(mark);
  });
});

describe("what a screen reader hears (M7.4)", () => {
  it.each([
    ["nothing for an ordinary ball", [4, 1], null],
    ["a four", [0, 4], "Four. A has 4. Mariners 4 for 0."],
    ["a six", [6], "Six. A has 6. Mariners 6 for 0."],
    ["a wicket", [4, "W"], "Wicket. A bowled for 4. Mariners 4 for 1."],
    ["the end of an over", [1, 0, 0, 0, 0, 2], "End of over 1, 3 runs. Mariners 3 for 0."],
    ["a four that ends an over", [0, 0, 0, 0, 0, 4], "Four. A has 4. End of over 1, 4 runs. Mariners 4 for 0."],
  ] as const)("%s", (_name, what, words) => {
    expect(announcement(played(...what))).toBe(words);
  });
});
