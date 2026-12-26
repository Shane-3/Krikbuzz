import type { BatterFigures, BowlerFigures, Delivery, Extras } from "./types.js";

const NEW_BATTER: BatterFigures = { runs: 0, balls: 0, fours: 0, sixes: 0, out: null };
const NEW_BOWLER: BowlerFigures = { legalBalls: 0, runs: 0, wickets: 0 };

/** Both batters at the crease get a row, so a non-striker run out before facing still appears. */
export function updateBatters(
  batters: Record<string, BatterFigures>,
  d: Delivery,
): Record<string, BatterFigures> {
  const next = { ...batters };
  // Striker first: object keys keep insertion order, and that order is the batting order.
  const striker = batters[d.batter] ?? NEW_BATTER;
  next[d.batter] = {
    ...striker,
    runs: striker.runs + d.runs.bat,
    balls: striker.balls + (d.extraType === "wide" ? 0 : 1),
    fours: striker.fours + (d.runs.bat === 4 ? 1 : 0),
    sixes: striker.sixes + (d.runs.bat === 6 ? 1 : 0),
  };
  next[d.nonStriker] ??= NEW_BATTER;

  if (d.wicket !== null) {
    const outName = d.wicket.playerOut;
    const out = next[outName] ?? NEW_BATTER;
    const bowler = d.wicket.kind === "run_out" ? null : d.bowler;
    next[outName] = { ...out, out: { kind: d.wicket.kind, bowler, fielder: d.wicket.fielder } };
  }
  return next;
}

export function updateBowlers(
  bowlers: Record<string, BowlerFigures>,
  d: Delivery,
  legal: boolean,
): Record<string, BowlerFigures> {
  const bowler = bowlers[d.bowler] ?? NEW_BOWLER;
  const creditedWicket = d.wicket !== null && d.wicket.kind !== "run_out";
  return {
    ...bowlers,
    [d.bowler]: {
      legalBalls: bowler.legalBalls + (legal ? 1 : 0),
      runs: bowler.runs + chargedToBowler(d),
      wickets: bowler.wickets + (creditedWicket ? 1 : 0),
    },
  };
}

/** Bat runs, every wide run and the 1 no-ball run. Byes and leg byes, even off a no-ball, are not the bowler's. */
export function chargedToBowler(d: Delivery): number {
  if (d.extraType === "wide") return d.runs.extras;
  if (d.extraType === "no_ball") return d.runs.bat + 1;
  if (d.extraType === "bye" || d.extraType === "leg_bye") return 0;
  return d.runs.bat;
}

export function updateExtras(extras: Extras, d: Delivery): Extras {
  const { extras: runs } = d.runs;
  switch (d.extraType) {
    case null:
      return extras;
    case "wide":
      return { ...extras, wides: extras.wides + runs };
    case "bye":
      return { ...extras, byes: extras.byes + runs };
    case "leg_bye":
      return { ...extras, legByes: extras.legByes + runs };
    case "no_ball": {
      // A no-ball's extras are its 1 penalty run, plus any byes or leg byes run off it.
      const ran = runs - 1;
      return {
        ...extras,
        noBalls: extras.noBalls + 1,
        byes: extras.byes + (d.byeType === "bye" ? ran : 0),
        legByes: extras.legByes + (d.byeType === "leg_bye" ? ran : 0),
      };
    }
  }
}

export function totalExtras({ wides, noBalls, byes, legByes }: Extras): number {
  return wides + noBalls + byes + legByes;
}

/** Fours and sixes of an innings, or of both. */
export function boundaries(...innings: readonly { batters: Record<string, BatterFigures> }[]): { fours: number; sixes: number } {
  const batters = innings.flatMap((state) => Object.values(state.batters));
  return batters.reduce((sum, { fours, sixes }) => ({ fours: sum.fours + fours, sixes: sum.sixes + sixes }), { fours: 0, sixes: 0 });
}
