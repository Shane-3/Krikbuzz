// A small match for the unit tests in this folder.
import { applyBall, emptyInnings, type Delivery } from "@krikbuzz/shared";
import type { Team } from "../../match/teams.js";

/** Runs off the bat, "wd" (a wide), "W" (bowled) or "C" (caught by the first player of the side in the field). */
export type What = number | "wd" | "W" | "C";

/** The deliveries of an innings. The side bats in its order, and its six bowlers take turns. */
export function bowlInnings(batting: Team, bowling: Team, whats: readonly What[], target: number | null = null): Delivery[] {
  let state = emptyInnings(target);
  return whats.map((what) => {
    const next = batting.players.filter((name) => !Object.hasOwn(state.batters, name));
    const batter = state.crease.striker ?? next.shift() ?? "";
    const nonStriker = state.crease.nonStriker ?? next.shift() ?? "";
    const bowler = bowling.bowlers[Math.floor(state.legalBalls / 6) % 6] ?? "";
    const kinds = { W: { kind: "bowled", playerOut: batter, fielder: null }, C: { kind: "caught", playerOut: batter, fielder: bowling.players[0] ?? "" } } as const;
    const d: Delivery = {
      batter,
      nonStriker,
      bowler,
      runs: { bat: typeof what === "number" ? what : 0, extras: what === "wd" ? 1 : 0 },
      extraType: what === "wd" ? "wide" : null,
      byeType: null,
      wicket: what === "W" || what === "C" ? kinds[what] : null,
    };
    state = applyBall(state, d);
    return d;
  });
}
