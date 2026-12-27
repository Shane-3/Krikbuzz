import { describe, expect, it } from "vitest";
import { fromSnapshot } from "../live/match.js";
import { bowler, snapshotOf, type What } from "../live/test-balls.js";
import { offered } from "./offered.js";

/** The match after these balls. A opens with B, V bowls the first over and W the second. */
function after(...balls: What[]) {
  const bowl = bowler();
  return fromSnapshot(snapshotOf(balls.map((what) => bowl(what))));
}
const quiet: What[] = [0, 0, 0, 0, 0, 0];
const allOut: What[] = Array.from({ length: 10 }, () => "W" as const);

describe("the questions that are offered", () => {
  it("ask about the over that has just ended, so there is a new one after each over", () => {
    expect(offered(after(...quiet))[0]).toBe("What happened in over 1?");
    expect(offered(after(...quiet, ...quiet))[0]).toBe("What happened in over 2?");
  });

  it("ask how a batter got out, once the over of the wicket has ended", () => {
    expect(offered(after(0, "W", 0, 0, 0, 0))[0]).toBe("How did A get out?");
    // An over later it is no longer news.
    expect(offered(after(0, "W", 0, 0, 0, 0, ...quiet))[0]).toBe("What happened in over 2?");
  });

  it("name the over of this innings in a chase, because the first innings had one too", () => {
    expect(offered(after(1, ...allOut, ...quiet))[0]).toBe("What happened in over 1 of this innings?");
  });

  it("do not change during an over, so none moves under a finger", () => {
    const balls: What[] = [1, 4, 0, 6, 0, 1, 1, "W", 4, 3, 6];
    const all = [6, 7, 8, 9, 10, 11].map((n) => offered(after(...balls.slice(0, n))).join());
    expect(new Set(all).size).toBe(1);
  });

  it("only ask about what is there: a good innings, a bowler with wickets, a stand", () => {
    const seen = (balls: What[]) => new Set(Array.from({ length: 6 }, (_, i) => offered(after(...balls, ...Array.from({ length: i }, () => quiet).flat()))).flat());
    const slow = seen(quiet);
    expect([...slow].filter((text) => /figures|partnership|sixes|How is|extras|most wickets/.test(text))).toEqual([]);
    const lively = seen([6, 6, 6, 4, 4, 4, "W", "W", 0, 0, 0, 0, 4, 4, 4, 4, 4, 4]);
    expect([...lively]).toEqual(expect.arrayContaining(["What are W's figures?", "What is the partnership now?", "Who has hit the most sixes?"]));
    expect([...lively].some((text) => /^How is \w doing\?$/.test(text))).toBe(true);
  });

  it("are three different ones after every over of a match", () => {
    const bowl = bowler();
    const balls = [bowl(1)];
    for (let i = 0; i < 239; i++) {
      balls.push(bowl(([0, 1, 4, 0, "W", 6, 2, "wd", 1, 0, 0, 3, 1] as const)[i % 13]));
      const three = offered(fromSnapshot(snapshotOf(balls)));
      expect(new Set(three).size).toBe(3);
    }
  });

  it("leave out what a fan has asked in this match, while there is something else to ask", () => {
    const match = after(6, 6, 6, 0, 0, 0, ...quiet);
    const first = offered(match);
    const next = offered(match, first);
    expect(next.filter((text) => first.includes(text))).toEqual([]);
  });

  it("come back when all were asked, the one asked longest ago first", () => {
    const match = after(...quiet);
    const asked: string[] = [];
    while (!asked.includes(offered(match, asked)[0] ?? "")) asked.unshift(offered(match, asked)[0] ?? "");
    expect(asked.length).toBeGreaterThan(3);
    expect(offered(match, asked)).toEqual(asked.slice(-3).reverse());
  });

  it("fit the time before the first over has ended", () => {
    expect(offered(after(1))).toEqual(["Who is batting now?", "Who is bowling now?", "Which teams are playing?"]);
    expect(offered({ ...after(1), lastResult: "Falcons won by 3 wickets" })[2]).toBe("Who won the last match?");
    expect(offered(after(6, ...allOut, 1))).toEqual(["How many runs are needed to win?", "Who has the most runs?", "What is the best partnership?"]);
  });

  it("are there before the match has loaded", () => {
    expect(offered(null)).toEqual(["Who has the most runs?", "Who has the most wickets?", "What happened in the last over?"]);
  });
});
