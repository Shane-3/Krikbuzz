import type { Bucket } from "../messages/prediction.js";

export function bucketOf(runs: number): Bucket {
  if (runs <= 5) return "0-5";
  if (runs <= 10) return "6-10";
  return "11+";
}

/** 10 for the right bucket, 3 for the one directly beside it, otherwise 0 (M4.3). Only "6-10" has two beside it. */
export function pointsFor(pick: Bucket, actual: Bucket): number {
  if (pick === actual) return 10;
  return pick === "6-10" || actual === "6-10" ? 3 : 0;
}
