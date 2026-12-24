/** The runs an over can be predicted to give, extras included. */
export const BUCKETS = ["0-5", "6-10", "11+"] as const;
export type Bucket = (typeof BUCKETS)[number];

export interface Prediction {
  id: number;
  matchId: string;
  round: number;
  innings: 1 | 2;
  /** From 0, as in the ball message. */
  over: number;
  bucket: Bucket;
  /** `void` if the innings ended before the over began. */
  status: "open" | "scored" | "void";
  points: number;
}
