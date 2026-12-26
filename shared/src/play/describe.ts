import { BALLS_PER_OVER } from "../engine/rules.js";
import type { Delivery, Wicket } from "../engine/types.js";

const SHOTS: Record<string, (zone: string) => string> = {
  drive: (zone) => `drives through ${zone}`,
  pull: (zone) => `pulls to ${zone}`,
  cut: (zone) => `cuts to ${zone}`,
  sweep: (zone) => `sweeps to ${zone}`,
  loft: (zone) => `lofts it over ${zone}`,
  push: (zone) => `pushes to ${zone}`,
  nudge: (zone) => `nudges to ${zone}`,
  glance: (zone) => `glances to ${zone}`,
  dab: (zone) => `dabs to ${zone}`,
  defend: () => "defends",
  leave: () => "leaves it",
};

/**
 * One ball as plain sentences, made only from its own data: "Vettath drives through cover. Four."
 * It adds nothing that the ball does not say, so it can stand in wherever commentary is missing.
 */
export function describeBall(ball: Delivery & { shot: string | null; zone: string | null }): string {
  const { extraType, byeType, wicket } = ball;
  const parts: string[] = [];
  if (extraType === "wide") parts.push("Wide");
  if (extraType === "no_ball") parts.push("No-ball");
  if (wicket !== null) parts.push("Wicket", describeWicket(wicket, ball.bowler));
  else if (extraType === null || (extraType === "no_ball" && byeType === null)) {
    const shot = ball.shot === null ? undefined : SHOTS[ball.shot];
    if (shot !== undefined && ball.zone !== null) parts.push(`${surname(ball.batter)} ${shot(ball.zone)}`);
  }
  const runs = describeRuns(ball);
  if (runs !== null) parts.push(runs);
  return parts.map((part) => `${part}.`).join(" ");
}

export function surname(name: string): string {
  return name.replace(/^.* /, "");
}

export function describeWicket(wicket: Wicket, bowler: string): string {
  return `${surname(wicket.playerOut)} ${howOut(wicket, bowler)}`;
}

/** Such as "caught by Jathar off Lele". `bowler` can be null only for a run out, which is not the bowler's wicket. */
export function howOut({ kind, fielder }: Pick<Wicket, "kind" | "fielder">, bowler: string | null): string {
  const [by, field] = [surname(bowler ?? ""), fielder === null ? null : surname(fielder)];
  switch (kind) {
    case "bowled":
      return `bowled by ${by}`;
    case "lbw":
      return `lbw to ${by}`;
    case "caught":
      return fielder === bowler ? `caught and bowled by ${by}` : `caught by ${field ?? "a fielder"} off ${by}`;
    case "stumped":
      return `stumped by ${field ?? "the keeper"} off ${by}`;
    case "run_out":
      return `run out${field === null ? "" : ` by ${field}`}`;
  }
}

/** Null when there is nothing to add: a wicket with no run. */
function describeRuns({ runs, extraType, byeType, wicket }: Delivery): string | null {
  const count = (n: number, word: string) => `${String(n)} ${word}${n === 1 ? "" : "s"}`;
  if (extraType === "wide") return count(runs.extras, "run");
  // The 1 run of the no-ball itself is not a bye.
  if (extraType === "no_ball" && byeType !== null) return count(runs.extras - 1, byeType === "bye" ? "bye" : "leg bye");
  if (extraType === "bye") return count(runs.extras, "bye");
  if (extraType === "leg_bye") return count(runs.extras, "leg bye");
  if (runs.bat === 4) return "Four";
  if (runs.bat === 6) return "Six";
  if (runs.bat > 0) return count(runs.bat, "run");
  return wicket === null && extraType === null ? "No run" : null;
}

/**
 * The ball as scorers number it: "12.3" is the third ball of the over after 12. The last is 12.6,
 * although the score then says 13.0, and a wide takes the number of the ball that is bowled again.
 */
export function ballNumber(ball: { over: number; legal: boolean; score: { overs: string } }): string {
  const legalBalls = Number(ball.score.overs.split(".")[1]);
  return `${String(ball.over)}.${String(ball.legal ? legalBalls || BALLS_PER_OVER : legalBalls + 1)}`;
}
