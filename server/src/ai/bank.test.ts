import { describeBall } from "@krikbuzz/shared";
import { describe, expect, it } from "vitest";
import { BANK, bankLine, kindOf } from "./bank.js";
import { factsOf, isGrounded } from "./grounding.js";
import { simulatedBalls, testBall } from "./test-balls.js";

const balls = simulatedBalls(1, 20_000);

describe("the bank of lines", () => {
  it("has a line for every kind of ball, and no kind that never happens", () => {
    expect(new Set(balls.map(kindOf))).toEqual(new Set(Object.keys(BANK)));
    expect(new Set(balls.map((ball) => bankLine(ball).source))).toEqual(new Set(["bank"]));
  });

  it("fills every slot, and fits two lines on a phone", () => {
    for (const ball of balls) {
      const { text } = bankLine(ball);
      expect(text).toMatch(/^[A-Z][A-Za-z ,.!-]+\.$/);
      expect(text.length, text).toBeLessThanOrEqual(64);
    }
  });

  it("passes the check that a written line must pass (M6.3)", () => {
    const refused = balls.map((ball) => [bankLine(ball).text, factsOf(ball)] as const).filter(([text, facts]) => !isGrounded(text, facts));
    expect([...new Set(refused.map(([text]) => text))]).toEqual([]);
  });

  it("holds no line twice", () => {
    const lines = Object.values(BANK).flat();
    expect(lines).toEqual([...new Set(lines)]);
  });

  it("does not say the same about a dot ball within 20 balls", () => {
    const dots = balls.filter((ball) => kindOf(ball) === "defend").slice(0, 2_000);
    const last = new Map<string, number>();
    for (const ball of dots) {
      const { text } = bankLine({ ...ball, batter: "R. Vettath", bowler: "B. Jathar" });
      expect(ball.seq - (last.get(text) ?? -99)).toBeGreaterThanOrEqual(20);
      last.set(text, ball.seq);
    }
  });

  it("falls back to the bare facts, marked as a template, when a slot has nothing to fill it", () => {
    const ball = testBall({ wicket: { kind: "caught", playerOut: "R. Vettath", fielder: null }, shot: "loft", zone: "long on" });
    const lines = Array.from({ length: 40 }, (_, seq) => bankLine({ ...ball, seq }));
    expect(lines).toContainEqual({ text: describeBall(ball), source: "template" });
    for (const { text } of lines) expect(text).not.toMatch(/[{}]|null|undefined/);
  });
});
