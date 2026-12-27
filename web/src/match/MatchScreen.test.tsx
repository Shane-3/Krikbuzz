import { deliveryOf, scorecardOf, type BallMessage, type Bucket, type ChatMessage, type LeaderboardEntry, type Prediction, type SummaryMessage } from "@krikbuzz/shared";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { fromSnapshot } from "../live/match.js";
import type { AskState } from "../ask/ask.js";
import type { ChatState } from "../chat/chat.js";
import type { Commentary } from "./commentary.js";
import type { LastMatchState } from "./last-match.js";
import type { StreamState } from "../live/stream.js";
import { bowler, snapshotOf, type What } from "../live/test-balls.js";
import type { GameState } from "../play/game.js";
import { announcement } from "./announce.js";
import { ballMark } from "./BallMark.js";
import { MatchScreen, type FanActions } from "./MatchScreen.js";

const matchOf = (balls: BallMessage[]) => fromSnapshot(snapshotOf(balls));
const played = (...what: What[]) => matchOf(what.map(bowler()));

const nothing = () => undefined;
const actions: FanActions = { signIn: nothing, signOut: nothing, pick: nothing, reload: nothing, reloadChat: nothing, reloadLast: nothing, send: () => Promise.resolve(true), writeQuestion: nothing, ask: nothing, say: nothing };
const meera = { id: "u1", name: "Meera" };

interface Shown {
  user?: { id: string; name: string };
  game?: Partial<GameState>;
  chat?: Partial<ChatState>;
  lines?: ReturnType<Commentary["get"]>;
  ask?: Partial<AskState>;
  last?: Partial<LastMatchState>;
  summaries?: SummaryMessage[];
}

function draw(state: Partial<StreamState>, { user, game, chat, lines, ask, last, summaries }: Shown = {}): string {
  return renderToStaticMarkup(
    <MatchScreen
      state={{ status: "live", match: null, caughtUp: 0, ...state }}
      user={user ?? null}
      game={{ picks: [], table: [], tableFailed: false, sending: false, problem: null, ...game }}
      chat={{ messages: [], status: "ready", sending: false, problem: null, waitS: 0, ...chat }}
      lines={lines ?? new Map()}
      ask={{ answers: [], draft: "", asking: null, problem: null, waitS: 0, ...ask }}
      last={{ card: null, status: "ready", ...last }}
      summaries={summaries ?? []}
      alerts={null}
      actions={actions}
    />,
  );
}

/** The page as a fan reads it: text only, one space between pieces. */
function read(state: Partial<StreamState>, shown?: Shown): string {
  return draw(state, shown).replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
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
    const html = draw({ match: played(4, 0, 0, 0, "W", 0, 6) });
    expect(html).toContain("<td>4</td><td>1</td>");
    expect(html).toContain("<td>6</td><td>0</td>");
  });

  it("lists the latest ball first, numbered as a scorer does", () => {
    expect(read({ match: played(1, "wd", 0, 0, 0, 0, 0) })).toMatch(/0\.6 .*0\.5 .*0\.2 .*0\.2 .*0\.1 /);
  });
});

describe("the scorecard", () => {
  const panel = (state: Partial<StreamState>, shown?: Shown) => /id="[^"]*-Scorecard-panel".*?(?=<div role="tabpanel"|$)/.exec(draw(state, shown))?.[0].replace(/^[^>]*>|<[^>]+>/g, " ").replace(/\s+/g, " ") ?? "";

  it("has every batter with how they were out, the extras, the wickets as they fell and the bowlers", () => {
    const text = panel({ match: played(4, "wd", "W", 6) });
    for (const part of ["Mariners 11/1", "0.3 overs", "A bowled by V 4 2 1 0", "B not out 0 0 0 0", "C not out 6 1 0 1", "Extras 1 1 wide", "5/1 A, 0.2 overs", "V 0.3 11 1 22.0"]) expect(text).toContain(part);
  });

  it("shows the chase first and the first innings below it", () => {
    const bowl = bowler();
    const balls = [bowl(4), ...Array.from({ length: 10 }, () => bowl("W")), bowl(1)];
    expect(panel({ match: matchOf(balls) })).toMatch(/Falcons 1\/0.*Mariners 4\/10/);
  });

  it("has the last match behind its result", () => {
    const bowl = bowler();
    const balls = [bowl(4), ...Array.from({ length: 10 }, () => bowl("W")), bowl(6)];
    const card = scorecardOf(1, { home: "Mariners", away: "Falcons" }, balls.map((ball) => ({ innings: ball.innings, d: deliveryOf(ball) })));
    expect(panel({ match: played(0) }, { last: { card } })).toMatch(/Last match: Falcons won by 10 wickets.*Falcons 6\/0.*Mariners 4\/10/);
  });

  it.each([
    ["while the match loads", { status: "loading" } as const, {}, "Loading the scorecard."],
    ["before the first ball", { match: matchOf([]) }, {}, "The first ball is on its way."],
    ["while the last match loads", { match: played(1) }, { last: { status: "loading" } } as const, "Loading the last match."],
    ["if the last match did not load", { match: played(1) }, { last: { status: "failed" } } as const, "The last match did not load. Try again"],
  ])("%s: it says so", (_, state, shown, says) => {
    expect(panel(state, shown)).toContain(says);
  });
});

describe("Ask", () => {
  it("offers three questions, and says where the numbers come from", () => {
    const text = read({ match: played(4) });
    for (const part of ["Or tap one of these", "Who has the most runs?", "What is the partnership now?", "How is A doing?", "An AI reads it. The answer is counted from the balls."]) expect(text).toContain(part);
  });

  it("shows an answer with the overs it was worked out from, and a refusal without", () => {
    const match = played(4);
    const answers = [
      { id: 2, round: match.round, question: "Will it rain?", answer: "I can only answer from this match.", from: null },
      { id: 1, round: match.round, question: "Top scorer?", answer: "A has the most runs, 4 from 1 ball.", from: "the first innings, up to 0.1 overs" },
    ];
    const text = read({ match }, { ask: { answers } });
    expect(text).toContain("Will it rain? I can only answer from this match. Top scorer? A has the most runs, 4 from 1 ball. From the first innings, up to 0.1 overs .".replace(" .", "."));
  });

  it("does not show an answer about an earlier match", () => {
    const match = played(4);
    const answers = [{ id: 1, round: match.round - 1, question: "Top scorer?", answer: "Someone else.", from: "both innings" }];
    expect(read({ match }, { ask: { answers } })).not.toContain("Someone else.");
  });

  it("shows a question as text, never as HTML", () => {
    expect(draw({ match: played(4) }, { ask: { asking: "<img src=x onerror=alert(1)>" } })).not.toContain("<img");
  });
});

describe("the commentary", () => {
  it("stands under its own ball, and says when an AI wrote it", () => {
    const match = played(4, 6);
    const [four, six] = match.balls.map(({ seq }) => seq);
    const lines = new Map([
      [four ?? 0, { text: "Timed, not hit.", ai: false }],
      [six ?? 0, { text: "Out of here!", ai: true }],
    ]);
    expect(read({ match }, { lines })).toMatch(/0\.2 .*Six\. Out of here! AI .*0\.1 .*Four\. Timed, not hit\. AI marks/);
  });

  it("keeps its place free until it comes: two lines on the newest ball, because an AI may write it, else one", () => {
    const places = (...what: What[]) => draw({ match: played(...what) }).match(/min-h-(12|6) text-muted/g);
    expect(places(1, 6, "W")).toEqual(["min-h-12 text-muted", "min-h-6 text-muted", "min-h-6 text-muted"]);
    expect(places(6, 1)).toEqual(["min-h-12 text-muted", "min-h-6 text-muted"]);
  });

  it("is text and never HTML", () => {
    const match = played(4);
    expect(draw({ match }, { lines: new Map([[match.lastSeq, { text: "<b>x</b>", ai: true }]]) })).toContain("&lt;b&gt;x&lt;/b&gt;");
  });
});

describe("the summary of an innings (G2)", () => {
  const summaryOf = (parts: Partial<SummaryMessage>): SummaryMessage => ({ type: "summary", matchId: "demo", ballSeq: 11, round: 1, innings: 1, summary: "Mariners were all out for 4 runs.", highlights: ["First point.", "Second point.", "Third point."], source: "template", ...parts });
  const bowl = bowler();
  const chase = matchOf([bowl(4), ...Array.from({ length: 10 }, () => bowl("W")), bowl(1), bowl(2)]);
  const feed = (shown: Shown, match = chase) => /id="[^"]*-Balls-panel".*?(?=<div role="tabpanel"|$)/.exec(draw({ match }, shown))?.[0].replace(/^[^>]*>|<[^>]+>/g, " ").replace(/\s+/g, " ") ?? "";

  it("stands between the balls of the two innings, with its three highlights", () => {
    const text = feed({ summaries: [summaryOf({ ballSeq: chase.balls[10]?.seq ?? 0 })] });
    expect(text).toMatch(/0\.2 .*0\.1 .*End of the first innings Mariners were all out for 4 runs\. First point\. Second point\. Third point\. 1\.5 /);
    expect(text.match(/End of/g)).toHaveLength(1);
  });

  it("of the last match stands below the first ball of this one", () => {
    const start = matchOf([bowler()(1)]);
    const first = start.balls[0]?.seq ?? 0;
    const text = feed({ summaries: [summaryOf({ round: start.round - 1, innings: 1, ballSeq: first - 100 }), summaryOf({ round: start.round - 1, innings: 2, ballSeq: first - 1 })] }, start);
    expect(text).toMatch(/0\.1 .*End of the last match Mariners were all out/);
    expect(text.match(/End of/g)).toHaveLength(1);
    // Until the summary of its chase comes, that of its first innings must not stand in for it.
    expect(feed({ summaries: [summaryOf({ round: start.round - 1, innings: 1, ballSeq: first - 100 })] }, start)).not.toContain("End of");
  });

  it("says when an AI worded it, and is text and never HTML", () => {
    const ballSeq = chase.balls[10]?.seq ?? 0;
    expect(feed({ summaries: [summaryOf({ ballSeq })] })).not.toMatch(/Worded by an AI/);
    const html = draw({ match: chase }, { summaries: [summaryOf({ ballSeq, source: "live", summary: "<img src=x>" })] });
    expect(html).toContain("&lt;img src=x&gt;");
    expect(html).toContain("Worded by an AI. The numbers are counted from the balls.");
  });

  it("leaves its highlights in the scorecard, with their own innings", () => {
    const html = draw({ match: chase }, { summaries: [summaryOf({ round: chase.round })] });
    const mariners = /<section[^>]*aria-label="Mariners, first innings".*?<\/section>/.exec(html)?.[0];
    const falcons = /<section[^>]*aria-label="Falcons, second innings".*?<\/section>/.exec(html)?.[0];
    expect(mariners).toContain("Second point.");
    expect(falcons).not.toContain("Second point.");
  });
});

describe("the colour of a side", () => {
  it("stays with the balls it batted after the innings changes", () => {
    const bowl = bowler();
    const match = matchOf([bowl(4), ...Array.from({ length: 10 }, () => bowl("W")), bowl(0)]);
    const html = draw({ match });
    expect(html).toMatch(/^<div data-batting="away"/);
    expect(html.match(/<li data-batting="(home|away)"/g)).toEqual(['<li data-batting="away"', ...Array.from({ length: 11 }, () => '<li data-batting="home"')]);
  });
});

describe("the states of the match screen (M7.2)", () => {
  const old = played(4, 1);
  const match = { ...old, balls: old.balls.map((ball) => ({ ...ball, ts: new Date().toISOString() })) };
  it.each([
    ["loading", { status: "loading" }, "Loading the match"],
    ["a match that did not load", { status: "failed" }, "The match did not load. Trying again."],
    ["an unknown match", { status: "not_found" }, "There is no match here."],
    ["offline with nothing loaded", { status: "offline" }, "You are offline. The match will load when you are back."],
    ["reconnecting", { status: "reconnecting", match }, "Reconnecting. Score as of 0.2"],
    ["reconnecting, with the match kept on the phone", { status: "reconnecting", match: old }, "Reconnecting. Score from "],
    ["offline", { status: "offline", match }, "You are offline. Score from "],
    ["offline, with a match of another day", { status: "offline", match: old }, `You are offline. Score from ${new Date(old.balls[0]?.ts ?? "").toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}`],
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

const pick = (over: number, bucket: Bucket): Prediction => ({ id: over + 1, matchId: "demo", round: 1, innings: 1, over, bucket, status: "open", points: 0 });

describe("the bands on the wall (M4)", () => {
  it("are one radio group for the next over, with what each button does", () => {
    const html = draw({ match: played(4, 1) });
    expect(html).toContain('role="radiogroup" aria-label="Runs in over 2"');
    expect(html.match(/aria-label="Predict [^"]+"/g)).toEqual(['aria-label="Predict 11+"', 'aria-label="Predict 6-10"', 'aria-label="Predict 0-5"']);
    expect(read({ match: played(4, 1) })).toContain("Over 2 Locks in 4 balls");
  });

  it("show the pick in words and to a screen reader, and take no second one", () => {
    const shown = { user: meera, game: { picks: [pick(1, "6-10")] } };
    const html = draw({ match: played(4, 1) }, shown);
    expect(html.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(html.match(/role="radio"[^>]+aria-disabled="true"/g)).toHaveLength(3);
    expect(read({ match: played(4, 1) }, shown)).toContain("6-10 Your pick");
  });

  it("do not carry a pick over from the round before", () => {
    const old = { ...pick(1, "6-10"), round: 0 };
    expect(read({ match: played(4, 1) }, { user: meera, game: { picks: [old] } })).not.toContain("Your pick");
  });

  it("put the points below the over, and in the table for a screen reader", () => {
    const text = read({ match: played(4, 4, 0, 0, 0, 0, 1) }, { user: meera, game: { picks: [pick(0, "6-10")] } });
    expect(text).toContain("+10");
    expect(text).toContain("6-10, 10 points");
    expect(text).toContain("Over 1 gave 8. You picked 6-10: 10 points.");
  });

  it("cannot be used while there is no connection", () => {
    expect(draw({ status: "offline", match: played(4, 1) }).match(/role="radio"[^>]+aria-disabled="true"/g)).toHaveLength(3);
  });

  it("say why a pick was not taken", () => {
    expect(read({ match: played(4) }, { user: meera, game: { problem: "Over 2 has started. Predict over 3." } })).toContain("Over 2 has started. Predict over 3.");
  });
});

describe("the points table (M4.5, M7.2)", () => {
  const row = (rank: number, id: string, points: number): LeaderboardEntry => ({ rank, userId: id, name: `Fan ${id}`, points, predictions: 2 });
  const many = Array.from({ length: 30 }, (_, i) => row(i + 1, `u${String(i + 1)}`, 300 - i));
  const match = played(4);

  it("lists the best fans, and this fan even from far below", () => {
    const text = read({ match }, { user: { id: "u25", name: "Fan u25" }, game: { table: many } });
    expect(text).toContain("1 Fan u1 2 300");
    expect(text).toContain("25 Fan u25 (you) 2 276");
    expect(text).not.toContain("Fan u24");
  });

  it.each([
    ["empty", { table: [] }, "Nobody has scored yet. Pick a band for over 2."],
    ["loading", { table: null }, "Loading the points table."],
    ["not loaded", { table: null, tableFailed: true }, "The points table did not load. Try again"],
  ] as const)("%s", (_name, game, words) => {
    expect(read({ match }, { game })).toContain(words);
  });

  it("stays as it was when a later load fails", () => {
    expect(read({ match }, { game: { table: many, tableFailed: true } })).toContain("Fan u1");
  });
});

describe("chat (M5, M7.2)", () => {
  const says = (id: number, text: string, ts = "2026-12-26T10:00:00.000Z"): ChatMessage => ({ type: "chat", id, matchId: "demo", userId: "u1", name: "Meera", text, ts });
  const match = played(4, 1);

  it("shows text as text, never as HTML (M5.6)", () => {
    const evil = '<img src=x onerror="alert(1)"><script>alert(1)</script>';
    const html = draw({ match }, { chat: { messages: [{ ...says(1, evil), name: "<b>Meera</b>" }] } });
    expect(html).not.toMatch(/<img|<script|<b>Meera/);
    expect(html).toContain("&lt;img src=x onerror=");
    expect(html).toContain("&lt;b&gt;Meera&lt;/b&gt;");
  });

  it("gives each message the ball it was sent after", () => {
    const messages = [says(2, "What a start"), says(1, "Hello all", "2026-12-26T09:00:00.000Z")];
    expect(read({ match }, { chat: { messages } })).toMatch(/0\.2 Meera What a start Before this match Meera Hello all/);
  });

  it("says that an AI checks the messages", () => {
    expect(read({ match })).toContain("An AI checks messages before they are sent.");
  });

  it.each([
    ["empty", {}, "No messages in this match yet. Say who you are backing."],
    ["loading", { status: "loading" }, "Loading the chat."],
    ["not loaded", { status: "failed" }, "The chat did not load. Try again"],
    ["refused", { problem: "This was not sent because it reads as abuse. Edit it and try again." }, "This was not sent because it reads as abuse."],
  ] as const)("%s", (_name, chat, words) => {
    expect(read({ match }, { chat })).toContain(words);
  });
});

describe("the account", () => {
  it("offers sign in, or shows who is signed in", () => {
    expect(read({ match: played(4) })).toContain("Sign in");
    const text = read({ match: played(4) }, { user: meera });
    expect(text).toContain("Meera Sign out");
    expect(text).not.toContain("Sign in");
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
  it("is every ball if the fan asks for it, and still the whole sentence for a wicket", () => {
    expect(announcement(played(1), [], true)).toBe("1 run. Mariners 1 for 0.");
    expect(announcement(played(1), [], false)).toBeNull();
    expect(announcement(played(4), [], true)).toBe(announcement(played(4), []));
  });

  it.each([
    ["nothing for an ordinary ball", [4, 1], null],
    ["a four", [0, 4], "Four. A has 4. Mariners 4 for 0."],
    ["a six", [6], "Six. A has 6. Mariners 6 for 0."],
    ["a wicket", [4, "W"], "Wicket. A bowled for 4. Mariners 4 for 1."],
    ["the end of an over", [1, 0, 0, 0, 0, 2], "End of over 1, 3 runs. Mariners 3 for 0."],
    ["a four that ends an over", [0, 0, 0, 0, 0, 4], "Four. A has 4. End of over 1, 4 runs. Mariners 4 for 0."],
  ] as const)("%s", (_name, what, words) => {
    expect(announcement(played(...what), [])).toBe(words);
  });

  it("the result of a pick, when its over ends", () => {
    expect(announcement(played(1, 0, 0, 0, 0, 2), [pick(0, "0-5")])).toBe("End of over 1, 3 runs. Mariners 3 for 0. Over 1 gave 3. You picked 0-5: 10 points.");
    expect(announcement(played(1, 0, 0, 0, 0, 2, 4), [pick(0, "0-5")])).toBe("Four. A has 5. Mariners 7 for 0.");
  });
});
