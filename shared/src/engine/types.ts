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

export interface Dismissal {
  kind: WicketKind;
  /** null for a run out, which is not the bowler's wicket. */
  bowler: string | null;
  fielder: string | null;
}

export interface BatterFigures {
  runs: number;
  /** Balls faced: every delivery except a wide. */
  balls: number;
  fours: number;
  sixes: number;
  out: Dismissal | null;
}

export interface BowlerFigures {
  legalBalls: number;
  /** Bat runs, all wide runs and the 1 no-ball run. Never byes or leg byes. */
  runs: number;
  wickets: number;
}

export interface Extras {
  wides: number;
  noBalls: number;
  byes: number;
  legByes: number;
}

/** Who is at each end. null is a gap left by a wicket, which only a new batter can fill. */
export interface Crease {
  striker: string | null;
  nonStriker: string | null;
}

export interface Bowling {
  /** The bowler of the over in progress; null between overs. */
  current: string | null;
  /** The bowler of the last completed over, who cannot bowl the next one. */
  previous: string | null;
}

/** The team's position in an innings. */
export interface InningsState {
  /** Runs needed to win in the second innings; null in the first. */
  target: number | null;
  /** The next delivery is a free hit, after a no-ball. */
  freeHit: boolean;
  crease: Crease;
  bowling: Bowling;
  runs: number;
  wickets: number;
  legalBalls: number;
  /** All runs of the over in progress. Between overs, those of the over that has just ended. */
  overRuns: number;
  /** Keyed by name, in the order the batters came in. */
  batters: Record<string, BatterFigures>;
  bowlers: Record<string, BowlerFigures>;
  extras: Extras;
}
