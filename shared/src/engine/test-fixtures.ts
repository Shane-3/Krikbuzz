import { applyBall } from "./score.js";
import type { Delivery, InningsState } from "./types.js";

/** A dot ball from Kolhe to Vettath, with Pereira at the other end. Tests override only what they check. */
export function delivery(overrides: Partial<Delivery>): Delivery {
  return {
    batter: "Vettath",
    nonStriker: "Pereira",
    bowler: "Kolhe",
    runs: { bat: 0, extras: 0 },
    extraType: null,
    byeType: null,
    wicket: null,
    ...overrides,
  };
}

/** A dot ball to whoever is at the crease, opening with Vettath and Pereira. */
export function dot(state: InningsState, bowler: string): InningsState {
  return applyBall(
    state,
    delivery({
      batter: state.crease.striker ?? "Vettath",
      nonStriker: state.crease.nonStriker ?? "Pereira",
      bowler,
    }),
  );
}

/** Six dot balls by one bowler. */
export function dotOver(state: InningsState, bowler: string): InningsState {
  let s = state;
  for (let i = 0; i < 6; i++) s = dot(s, bowler);
  return s;
}
