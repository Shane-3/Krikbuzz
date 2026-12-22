import { describe, expect, it } from "vitest";
import { mulberry32, randomInt, type Random } from "../util/random.js";
import { canBowlNextOver } from "./bowling.js";
import type { Delivery, InningsState, WicketKind } from "./types.js";
import { applyBall, emptyInnings } from "./score.js";

const BATTERS = ["Vettath", "Pereira", "Rao", "Kolhe", "Dsouza", "Iyer", "Menon", "Gill", "Nair", "Bose", "Sen"];
// Six bowlers: with five, random choices can leave only last over's bowler with overs left.
const BOWLERS = ["Arora", "Bhat", "Chari", "Desai", "Engineer", "Fernandes"];
const WICKETS: WicketKind[] = ["bowled", "caught", "lbw", "run_out", "stumped"];

function pick<T>(rand: Random, items: readonly T[]): T {
  const item = items[randomInt(rand, 0, items.length - 1)];
  if (item === undefined) throw new Error("pick from an empty list");
  return item;
}

/** Any delivery the engine accepts: the batters at the crease, new batters in any gap, and a bowler allowed to bowl. */
function randomDelivery(rand: Random, state: InningsState): Delivery {
  const newBatters = BATTERS.filter((name) => !Object.hasOwn(state.batters, name));
  const batter = state.crease.striker ?? newBatters.shift();
  const nonStriker = state.crease.nonStriker ?? newBatters.shift();
  if (batter === undefined || nonStriker === undefined) throw new Error("no batters left");
  const bowler = state.bowling.current ?? pick(rand, BOWLERS.filter((name) => canBowlNextOver(state, name)));
  const base = { batter, nonStriker, bowler, byeType: null, wicket: null };
  const wicket =
    rand() < 0.05
      ? (() => {
          const kind = pick(rand, WICKETS);
          return { kind, playerOut: kind === "run_out" ? pick(rand, [batter, nonStriker]) : batter, fielder: null };
        })()
      : null;

  switch (randomInt(rand, 0, 6)) {
    case 0:
      return { ...base, runs: { bat: 0, extras: randomInt(rand, 1, 4) }, extraType: "bye", wicket };
    case 1:
      return { ...base, runs: { bat: 0, extras: randomInt(rand, 1, 4) }, extraType: "leg_bye", wicket };
    case 2:
      return { ...base, runs: { bat: 0, extras: randomInt(rand, 1, 5) }, extraType: "wide", wicket };
    case 3:
      return { ...base, runs: { bat: randomInt(rand, 0, 6), extras: 1 }, extraType: "no_ball", wicket };
    case 4:
      return {
        ...base,
        runs: { bat: 0, extras: randomInt(rand, 2, 5) },
        extraType: "no_ball",
        byeType: pick(rand, ["bye", "leg_bye"] as const),
        wicket,
      };
    default:
      return { ...base, runs: { bat: randomInt(rand, 0, 6), extras: 0 }, extraType: null, wicket };
  }
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** The five identities that must hold after every ball (M2.6). Returns the first one that fails. */
function brokenIdentity(s: InningsState): string | null {
  const batters = Object.values(s.batters);
  const bowlers = Object.values(s.bowlers);
  const { wides, noBalls, byes, legByes } = s.extras;
  const runOuts = batters.filter((b) => b.out?.kind === "run_out").length;

  if (s.runs !== sum(batters.map((b) => b.runs)) + wides + noBalls + byes + legByes) return "batters + extras";
  if (s.runs !== sum(bowlers.map((b) => b.runs)) + byes + legByes) return "bowlers + byes + leg byes";
  if (s.wickets !== sum(bowlers.map((b) => b.wickets)) + runOuts) return "bowler wickets + run outs";
  if (s.legalBalls !== sum(bowlers.map((b) => b.legalBalls))) return "bowler legal balls";
  if (sum(batters.map((b) => b.balls)) !== s.legalBalls + noBalls) return "balls faced";
  return null;
}

describe("figures add up to the team total on every ball (M2.6)", () => {
  it("holds over 1,000 random innings", () => {
    for (let seed = 1; seed <= 1_000; seed++) {
      const rand = mulberry32(seed);
      let state = emptyInnings();
      let ball = 0;
      while (state.legalBalls < 120 && state.wickets < 10) {
        state = applyBall(state, randomDelivery(rand, state));
        ball++;
        const broken = brokenIdentity(state);
        // The seed and ball number let a failure be replayed exactly.
        if (broken !== null) expect.fail(`seed ${String(seed)}, ball ${String(ball)}: ${broken} does not add up`);
      }
    }
  });
});
