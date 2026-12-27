import { describeBall } from "@krikbuzz/shared";
import { describe, instructionsFor, isAcceptable, isKeyBall } from "../../server/src/ai/commentary.js";
import { createWriter, SECOND_WRITING_MODEL } from "../../server/src/ai/gemini.js";
import { simulatedBalls } from "../../server/src/ai/test-balls.js";

/** A minute of the live match: faster would meet Google's limit of 15 a minute for each model, which the match does not. */
const BALLS = 24;
const PACE_MS = 2_500;
/** Under this, a fan would mostly read prepared lines although the AI was asked. */
const TARGET = 0.8;

/** Asks the real models for a line for each ball, at the pace of the match, and shows which ones the check lets through. */
export async function evalCommentary({ apiKey }: { apiKey: string }): Promise<boolean> {
  const first = createWriter({ apiKey });
  const second = createWriter({ apiKey, model: SECOND_WRITING_MODEL });
  const times: number[] = [];
  let accepted = 0;
  await Promise.all(
    simulatedBalls(Date.now(), BALLS).map(async (ball, i) => {
      await new Promise((resolve) => setTimeout(resolve, i * PACE_MS));
      const write = isKeyBall(ball) || ball.seq % 2 === 1 ? first : second;
      const started = performance.now();
      const text = await write(instructionsFor(ball), describe(ball)).catch((error: unknown) => `(${String(error)})`);
      times.push(performance.now() - started);
      const good = isAcceptable(text, ball);
      if (good) accepted++;
      console.log(`  ${good ? "ok     " : "REFUSED"}  ${write === first ? "first " : "second"}  ${describeBall(ball)}  =>  ${text}`);
    }),
  );
  times.sort((a, b) => a - b);
  console.log(`lines accepted: ${String(accepted)} of ${String(BALLS)} (target ${String(TARGET * 100)}%); answered in ${String(Math.round(times[times.length >> 1] ?? 0))} ms (median), ${String(Math.round(times.at(-1) ?? 0))} ms (longest)`);
  return accepted / BALLS >= TARGET;
}
