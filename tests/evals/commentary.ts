import { describeBall } from "@krikbuzz/shared";
import { describe, instructionsFor, isAcceptable, turnsFor } from "../../server/src/ai/commentary.js";
import { createWriter, OPEN_WRITE_TIMEOUT_MS, OPEN_WRITING_MODEL, SECOND_WRITING_MODEL, WRITING_MODEL } from "../../server/src/ai/gemini.js";
import { simulatedBalls } from "../../server/src/ai/test-balls.js";

/** A minute of the live match: faster would meet Google's limit of 15 a minute for each model, which the match does not. */
const BALLS = 24;
const PACE_MS = 2_500;
/** Under this, a fan would mostly read prepared lines although the AI was asked. */
const TARGET = 0.8;

/** Asks the real models for a line for each ball, at the pace of the match, and shows which ones the check lets through. */
export async function evalCommentary({ apiKey }: { apiKey: string }): Promise<boolean> {
  const models = {
    main: { name: WRITING_MODEL, write: createWriter({ apiKey }) },
    second: { name: SECOND_WRITING_MODEL, write: createWriter({ apiKey, model: SECOND_WRITING_MODEL }) },
    open: { name: OPEN_WRITING_MODEL, write: createWriter({ apiKey, model: OPEN_WRITING_MODEL, timeoutMs: OPEN_WRITE_TIMEOUT_MS }) },
  };
  const times: number[] = [];
  let accepted = 0;
  await Promise.all(
    simulatedBalls(Date.now(), BALLS).map(async (ball, i) => {
      await new Promise((resolve) => setTimeout(resolve, i * PACE_MS));
      const started = performance.now();
      const tries: string[] = [];
      for (const { name, write } of turnsFor(ball, models)) {
        const text = await write(instructionsFor(ball), describe(ball)).catch((error: unknown) => `(${String(error)})`);
        const good = isAcceptable(text, ball);
        tries.push(`${good ? "ok     " : "REFUSED"}  ${name}: ${text}`);
        if (!good) continue;
        accepted++;
        break;
      }
      times.push(performance.now() - started);
      console.log(`  ${describeBall(ball)}\n    ${tries.join("\n    ")}`);
    }),
  );
  times.sort((a, b) => a - b);
  console.log(`lines accepted: ${String(accepted)} of ${String(BALLS)} (target ${String(TARGET * 100)}%); answered in ${String(Math.round(times[times.length >> 1] ?? 0))} ms (median), ${String(Math.round(times.at(-1) ?? 0))} ms (longest)`);
  return accepted / BALLS >= TARGET;
}
