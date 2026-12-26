// Balls for the unit tests in this folder.
import { ballMessage, mulberry32, type BallMessage } from "@krikbuzz/shared";
import { applyToMatch, inningsOf, newMatch, nextDelivery } from "../match/simulator.js";
import { teamsForRound } from "../match/rounds.js";

/** `count` balls of real matches, one match after another. The same seed gives the same balls. */
export function simulatedBalls(seed: number, count: number): BallMessage[] {
  const rand = mulberry32(seed);
  const balls: BallMessage[] = [];
  for (let round = 1; balls.length < count; round++) {
    let match = newMatch(...teamsForRound(round));
    while (!match.ended && balls.length < count) {
      const planned = nextDelivery(match, rand);
      match = applyToMatch(match, planned);
      balls.push(ballMessage({ seq: balls.length + 1, matchId: "demo", round, ts: "2026-12-26T10:00:00.000Z", ...planned }, inningsOf(match, planned.innings)));
    }
  }
  return balls;
}

/** One ball with only the parts a test is about. */
export function testBall(parts: Partial<BallMessage>): BallMessage {
  return {
    type: "ball", seq: 1, matchId: "demo", round: 1, innings: 1, over: 0, ball: 1, legal: true,
    batter: "R. Vettath", nonStriker: "A. Pereira", bowler: "B. Jathar",
    runs: { bat: 0, extras: 0, total: 0 }, extraType: null, byeType: null, wicket: null, shot: "defend", zone: "pitch",
    score: { runs: 0, wickets: 0, overs: "0.1", runRate: 0, target: null }, ts: "2026-12-26T10:00:00.000Z",
    ...parts,
  };
}
