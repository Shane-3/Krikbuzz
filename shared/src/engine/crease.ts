import type { Crease, Delivery, InningsState } from "./types.js";

/** Runs the batters actually ran. The 1 penalty run of a wide or no-ball is not run. */
export function runsRun(d: Delivery): number {
  const penalty = d.extraType === "wide" || d.extraType === "no_ball" ? 1 : 0;
  return d.runs.bat + d.runs.extras - penalty;
}

/** Each end must hold the batter already there, or, if the end is empty, someone who has not batted yet. */
export function assertCrease(state: InningsState, d: Delivery): void {
  assertEnd(state, state.crease.striker, d.batter, "on strike");
  assertEnd(state, state.crease.nonStriker, d.nonStriker, "at the non-striker's end");
}

function assertEnd(state: InningsState, expected: string | null, name: string, where: string): void {
  if (expected !== null) {
    if (name !== expected) throw new Error(`${expected} is ${where}, not ${name}`);
    return;
  }
  if (Object.hasOwn(state.batters, name)) throw new Error(`${name} has already batted`);
}

/** Who is at each end after this delivery. */
export function nextCrease(d: Delivery, overEnded: boolean): Crease {
  let striker: string | null = d.batter;
  let nonStriker: string | null = d.nonStriker;

  if (runsRun(d) % 2 === 1) [striker, nonStriker] = [nonStriker, striker];

  if (d.wicket !== null) {
    if (d.wicket.kind === "caught") {
      // Law 18.11: after a catch the new batter takes strike, whether or not the batters crossed.
      striker = null;
      nonStriker = d.nonStriker;
    } else if (striker === d.wicket.playerOut) {
      striker = null;
    } else {
      // Our delivery does not record which end a run out happened at, so the new batter takes the end of the one out.
      nonStriker = null;
    }
  }

  if (overEnded) [striker, nonStriker] = [nonStriker, striker];
  return { striker, nonStriker };
}
