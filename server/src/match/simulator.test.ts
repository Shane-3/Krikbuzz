import { inningsEnd, mulberry32, totalRuns, type Delivery, type WicketKind } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import { applyToMatch, newMatch, nextDelivery, type MatchState, type PlannedBall } from "./simulator.js";
import { FALCONS, MARINERS } from "./teams.js";

const MATCHES = 2_000;

interface PlayedMatch {
  balls: PlannedBall[];
  final: MatchState;
}

/** Plays one whole match from a seed, as the simulator loop will, but without a database. */
function playMatch(seed: number): PlayedMatch {
  const rand = mulberry32(seed);
  let match = newMatch(MARINERS, FALCONS);
  const balls: PlannedBall[] = [];
  while (!match.ended) {
    if (balls.length > 400) throw new Error(`seed ${String(seed)}: match did not end`);
    const ball = nextDelivery(match, rand);
    balls.push(ball);
    match = applyToMatch(match, ball);
  }
  return { balls, final: match };
}

const played = Array.from({ length: MATCHES }, (_, i) => playMatch(i + 1));

/** Runs in each complete over (6 legal balls), extras included. */
function completeOverRuns(balls: PlannedBall[]): number[] {
  const overs = new Map<string, { runs: number; legal: number }>();
  for (const b of balls) {
    const key = `${String(b.innings)}-${String(b.over)}`;
    const over = overs.get(key) ?? { runs: 0, legal: 0 };
    over.runs += totalRuns(b.d);
    if (b.d.extraType !== "wide" && b.d.extraType !== "no_ball") over.legal++;
    overs.set(key, over);
  }
  return [...overs.values()].filter((o) => o.legal === 6).map((o) => o.runs);
}

function kindOf(d: Delivery): string {
  if (d.byeType !== null) return `no_ball+${d.byeType}`;
  return d.extraType ?? "normal";
}

describe(`the simulator over ${String(MATCHES)} seeded matches`, () => {
  it("finishes every match, both innings, without the engine rejecting a ball", () => {
    for (const { final } of played) {
      expect(final.innings).toBe(2);
      expect(inningsEnd(final.current)).not.toBeNull();
    }
  });

  it("lets no wicket fall on the ball that wins the match, because the match is then over (Law 16)", () => {
    const won = played.filter(({ final }) => inningsEnd(final.current) === "target");
    expect(won.length).toBeGreaterThan(500);
    expect(won.filter(({ balls }) => balls.at(-1)?.d.wicket !== null)).toEqual([]);
  });

  it("gives the same match, ball for ball, for the same seed", () => {
    expect(playMatch(7).balls).toEqual(playMatch(7).balls);
    expect(playMatch(7).balls).not.toEqual(playMatch(8).balls);
  });

  it("averages about 239 deliveries a match (ARCHITECTURE.md §4)", () => {
    const mean = played.reduce((sum, m) => sum + m.balls.length, 0) / MATCHES;
    expect(mean).toBeGreaterThan(220);
    expect(mean).toBeLessThan(260);
  });

  it("lands overs near 32% 0-5, 44% 6-10, 24% 11+, so no bucket always wins (§12)", () => {
    const runs = played.flatMap((m) => completeOverRuns(m.balls));
    const share = (test: (r: number) => boolean) => (100 * runs.filter(test).length) / runs.length;
    expect(Math.abs(share((r) => r <= 5) - 32)).toBeLessThan(5);
    expect(Math.abs(share((r) => r >= 6 && r <= 10) - 44)).toBeLessThan(5);
    expect(Math.abs(share((r) => r >= 11) - 24)).toBeLessThan(5);
  });

  it("produces every kind of delivery and every kind of wicket", () => {
    const all = played.flatMap((m) => m.balls.map((b) => b.d));
    const kinds = new Set(all.map(kindOf));
    expect([...kinds].sort()).toEqual(
      ["bye", "leg_bye", "no_ball", "no_ball+bye", "no_ball+leg_bye", "normal", "wide"].sort(),
    );
    const wickets = new Set(all.flatMap((d) => (d.wicket === null ? [] : [d.wicket.kind])));
    const every: WicketKind[] = ["bowled", "caught", "lbw", "run_out", "stumped"];
    expect([...wickets].sort()).toEqual(every.sort());
  });
});

describe("choosing bowlers", () => {
  it("shares 20 overs among only five bowlers, which needs all 4 overs from each, in every match", () => {
    // With five bowlers, picking at random can leave the last over to the bowler who bowled the one before.
    const fiveBowlers = { ...FALCONS, bowlers: FALCONS.bowlers.slice(0, 5) };
    for (let seed = 1; seed <= 500; seed++) {
      const rand = mulberry32(seed);
      let match = newMatch(MARINERS, fiveBowlers);
      while (match.innings === 1) match = applyToMatch(match, nextDelivery(match, rand));
    }
  });
});

describe("one match in detail", () => {
  const { balls, final } = playMatch(42);

  it("sets the second innings target to first-innings runs + 1", () => {
    const first = final.first;
    expect(first).not.toBeNull();
    expect(final.current.target).toBe((first?.runs ?? 0) + 1);
  });

  it("swaps the batting side at the innings break", () => {
    const firstBatter = balls.find((b) => b.innings === 1)?.d.batter;
    const secondBatter = balls.find((b) => b.innings === 2)?.d.batter;
    expect(MARINERS.players).toContain(firstBatter);
    expect(FALCONS.players).toContain(secondBatter);
  });

  it("numbers overs from 0 and deliveries in an over from 1, counting wides and no-balls", () => {
    for (const innings of [1, 2] as const) {
      const ofInnings = balls.filter((b) => b.innings === innings);
      const overs = [...new Set(ofInnings.map((b) => b.over))];
      expect(overs).toEqual(overs.map((_, i) => i));
      for (const over of overs) {
        const deliveries = ofInnings.filter((b) => b.over === over).map((b) => b.delivery);
        expect(deliveries).toEqual(deliveries.map((_, i) => i + 1));
      }
    }
  });
});
