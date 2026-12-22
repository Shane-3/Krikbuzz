import { describe, expect, it } from "vitest";
import { canBowlNextOver } from "./bowling.js";
import { applyBall, emptyInnings } from "./score.js";
import { delivery, dot, dotOver } from "./test-fixtures.js";

describe("one bowler per over", () => {
  it("records the bowler of the over, and clears it when the over ends", () => {
    let s = dot(emptyInnings(), "Kolhe");
    expect(s.bowling).toEqual({ current: "Kolhe", previous: null });
    for (let i = 0; i < 5; i++) s = dot(s, "Kolhe");
    expect(s.bowling).toEqual({ current: null, previous: "Kolhe" });
  });

  it("rejects a change of bowler in the middle of an over", () => {
    let s = emptyInnings();
    for (let i = 0; i < 3; i++) s = dot(s, "Kolhe");
    expect(() => dot(s, "Arora")).toThrow();
  });

  it("a wide does not end the over, so the bowler cannot change after it", () => {
    let s = emptyInnings();
    for (let i = 0; i < 5; i++) s = dot(s, "Kolhe");
    s = applyBall(s, delivery({ runs: { bat: 0, extras: 1 }, extraType: "wide" }));
    expect(() => dot(s, "Arora")).toThrow();
    expect(() => dot(s, "Kolhe")).not.toThrow();
  });
});

describe("no bowler bowls two overs in a row", () => {
  const afterKolhe = dotOver(emptyInnings(), "Kolhe");

  it("rejects the same bowler for the next over", () => {
    expect(() => dot(afterKolhe, "Kolhe")).toThrow();
    expect(canBowlNextOver(afterKolhe, "Kolhe")).toBe(false);
  });

  it("accepts a different bowler, and the first bowler again after that", () => {
    const afterArora = dotOver(afterKolhe, "Arora");
    expect(() => dot(afterArora, "Kolhe")).not.toThrow();
  });
});

describe("no bowler bowls more than 4 overs", () => {
  let s = emptyInnings();
  for (let over = 0; over < 8; over++) s = dotOver(s, over % 2 === 0 ? "Kolhe" : "Arora");

  it("rejects a fifth over", () => {
    expect(s.bowlers.Kolhe?.legalBalls).toBe(24);
    expect(canBowlNextOver(s, "Kolhe")).toBe(false);
    expect(() => dot(s, "Kolhe")).toThrow();
  });

  it("accepts a bowler with overs left", () => {
    expect(canBowlNextOver(s, "Bhat")).toBe(true);
    expect(() => dot(s, "Bhat")).not.toThrow();
  });
});
