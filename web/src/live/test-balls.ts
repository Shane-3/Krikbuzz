import { applyBall, ballMessage, emptyInnings, inningsEnd, type BallMessage, type Delivery, type InningsState, type MatchSnapshot } from "@krikbuzz/shared";

const BATTERS = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K"];
const BOWLERS = ["V", "W", "X", "Y", "Z"];

export type What = number | "W" | "wd";

/** Bowls rounds for tests, from a list of what each ball gives, and makes the messages as the server does. */
export function bowler(firstSeq = 1, firstRound = 1) {
  let [seq, round, innings, delivery] = [firstSeq, firstRound, 1 as 1 | 2, 0];
  let state: InningsState = emptyInnings();
  /** One ball. The names are chosen by the rules, so a test only says what happens. */
  return function bowl(what: What = 0): BallMessage {
    const end = inningsEnd(state);
    if (end !== null) {
      if (innings === 1) [innings, state] = [2, emptyInnings(state.runs + 1)];
      else [round, innings, state] = [round + 1, 1, emptyInnings()];
      delivery = 0;
    } else if (state.bowling.current === null) delivery = 0;
    const waiting = BATTERS.filter((name) => !Object.hasOwn(state.batters, name) && name !== state.crease.striker && name !== state.crease.nonStriker);
    const batter = state.crease.striker ?? waiting.shift() ?? "";
    const d: Delivery = {
      batter,
      nonStriker: state.crease.nonStriker ?? waiting.shift() ?? "",
      bowler: BOWLERS[Math.floor(state.legalBalls / 6) % BOWLERS.length] ?? "",
      runs: { bat: typeof what === "number" ? what : 0, extras: what === "wd" ? 1 : 0 },
      extraType: what === "wd" ? "wide" : null,
      byeType: null,
      wicket: what === "W" ? { kind: "bowled", playerOut: batter, fielder: null } : null,
    };
    const over = Math.floor(state.legalBalls / 6);
    state = applyBall(state, d);
    delivery++;
    return ballMessage({ seq: seq++, matchId: "demo", round, innings, over, delivery, d, shot: null, zone: null, ts: "2026-12-26T10:00:00.000Z" }, state);
  };
}

export function snapshotOf(balls: BallMessage[], overrides: Partial<MatchSnapshot["match"]> = {}): MatchSnapshot {
  const last = balls.at(-1);
  return {
    match: { id: "demo", home: "Mariners", away: "Falcons", status: "live", round: last?.round ?? 1, lastSeq: last?.seq ?? 0, ...overrides },
    lastResult: null,
    balls: balls.filter((ball) => ball.round === last?.round),
  };
}
