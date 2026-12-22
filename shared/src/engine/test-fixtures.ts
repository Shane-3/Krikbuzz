import type { Delivery } from "./types.js";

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
