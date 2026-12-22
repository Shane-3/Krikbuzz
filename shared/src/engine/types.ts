export type ExtraType = "wide" | "no_ball" | "bye" | "leg_bye";

/** Set only on a no-ball whose runs were not hit. */
export type ByeType = "bye" | "leg_bye";

export type WicketKind = "bowled" | "caught" | "lbw" | "run_out" | "stumped";

export interface Wicket {
  kind: WicketKind;
  playerOut: string;
  fielder: string | null;
}

/** One delivery as bowled, before the engine has scored it. Field names follow the ball message. */
export interface Delivery {
  batter: string;
  nonStriker: string;
  bowler: string;
  runs: { bat: number; extras: number };
  extraType: ExtraType | null;
  byeType: ByeType | null;
  wicket: Wicket | null;
}

/** The team's position in an innings. Figures and strike arrive in pieces 2 and 3. */
export interface InningsState {
  runs: number;
  wickets: number;
  legalBalls: number;
}
