import { deliveryOf, describeResult, matchResult, storyOf } from "@krikbuzz/shared";
import { createWriter } from "../../server/src/ai/gemini.js";
import { describeInnings, reworded } from "../../server/src/ai/highlights.js";
import { SUMMARY_INSTRUCTIONS, SUMMARY_WRITER, summaryInput, wordsOf } from "../../server/src/ai/summary.js";
import { simulatedBalls } from "../../server/src/ai/test-balls.js";
import { teamsForRound } from "../../server/src/match/rounds.js";

/** Two calls for each, and Google refuses more than about 15 a minute. */
const MATCHES = 7;
/** Under this, most fans would read the plain sentences, and the call would not be worth making. */
const TARGET = 0.7;

/** Asks the real AI to word the highlights of simulated innings, and shows what the check accepts and why it refuses the rest. */
export async function evalSummary({ apiKey }: { apiKey: string }): Promise<boolean> {
  const write = createWriter({ apiKey, ...SUMMARY_WRITER });
  const balls = simulatedBalls(2026, (MATCHES + 2) * 239);
  const all = Array.from({ length: MATCHES }, (_, i) => i + 1).flatMap((round) => {
    const of = (innings: 1 | 2) => balls.filter((ball) => ball.round === round && ball.innings === innings).map(deliveryOf);
    const [first, chase] = teamsForRound(round);
    const one = storyOf(of(1));
    const two = storyOf(of(2), one.state.runs + 1);
    return [describeInnings(one, first.name, { chaser: chase.name }), describeInnings(two, chase.name, { result: describeResult(matchResult(one.state, two.state), first.name, chase.name) })].map(({ highlights }) => highlights);
  });

  let accepted = 0;
  const times: number[] = [];
  for (let i = 0; i < all.length; i += 4) {
    await Promise.all(
      all.slice(i, i + 4).map(async (drafts) => {
        const started = performance.now();
        const answer = await write(SUMMARY_INSTRUCTIONS, summaryInput(drafts)).catch((error: unknown) => `(${String(error)})`);
        times.push(performance.now() - started);
        const words = wordsOf(answer, drafts);
        if (words !== null) {
          accepted++;
          console.log(`  ok       ${words.highlights.join(" | ")}`);
          return;
        }
        const lines = answer.split(/\n+/);
        const bad = drafts.flatMap((draft, n) => (reworded((lines[n] ?? "").trim(), draft) === null ? [lines[n] ?? "(no line)"] : []));
        console.log(`  REFUSED  ${bad.join(" | ") || `nothing reworded, or not three lines: ${answer}`}`);
      }),
    );
  }
  times.sort((a, b) => a - b);
  console.log(`summaries accepted: ${String(accepted)} of ${String(all.length)} (target ${String(TARGET * 100)}%); answered in ${String(Math.round(times[times.length >> 1] ?? 0))} ms (median), ${String(Math.round(times.at(-1) ?? 0))} ms (longest)`);
  return accepted / all.length >= TARGET;
}
