import { describe, expect, it } from "vitest";
import { bucketOf, pointsFor } from "./points.js";

describe("bucketOf", () => {
  it.each([
    [0, "0-5"],
    [5, "0-5"],
    [6, "6-10"],
    [10, "6-10"],
    [11, "11+"],
    [42, "11+"],
  ] as const)("puts an over of %i runs in %s", (runs, bucket) => {
    expect(bucketOf(runs)).toBe(bucket);
  });
});

describe("pointsFor (M4.3)", () => {
  it.each([
    ["0-5", "0-5", 10],
    ["0-5", "6-10", 3],
    ["0-5", "11+", 0],
    ["6-10", "0-5", 3],
    ["6-10", "6-10", 10],
    ["6-10", "11+", 3],
    ["11+", "0-5", 0],
    ["11+", "6-10", 3],
    ["11+", "11+", 10],
  ] as const)("a pick of %s when the over gave %s is worth %i", (pick, actual, points) => {
    expect(pointsFor(pick, actual)).toBe(points);
  });
});
