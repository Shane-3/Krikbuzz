/** Chat moderation against its test set (M5.4). The targets are those of PRD.md. */
import { createGemini, type Decide } from "../../server/src/ai/gemini.js";
import { isAbusive } from "../../server/src/chat/filter.js";
import { QUESTIONS, readsAsAbuse } from "../../server/src/chat/moderation.js";
import { moderationLines, type EvalLine } from "./lines.js";
import { eachOf, percent, times, type Setup } from "./tools.js";

const MIN_BLOCKED = 0.95;
const MAX_WRONGLY_BLOCKED = 0.05;

interface Result {
  line: EvalLine;
  blocked: boolean;
  /** The scores, or why there are none. Only for lines that the AI was asked about. */
  detail?: string;
  ms?: number;
  failed?: boolean;
}

function report(name: string, results: Result[]): boolean {
  const abuse = results.filter(({ line }) => line.abuse);
  const clean = results.filter(({ line }) => !line.abuse);
  const missed = abuse.filter(({ blocked }) => !blocked);
  const wrong = clean.filter(({ blocked }) => blocked);
  const blocked = 1 - missed.length / abuse.length;
  const wronglyBlocked = wrong.length / clean.length;
  console.log(`\n${name}: blocks ${percent(blocked)} of ${String(abuse.length)} abusive lines, and ${percent(wronglyBlocked)} of ${String(clean.length)} clean ones`);
  for (const { line, detail = "" } of missed) console.log(`  missed (${line.language}): ${line.text}  ${detail}`);
  for (const { line, detail = "" } of wrong) console.log(`  wrongly blocked (${line.language}): ${line.text}  ${detail}`);
  return blocked >= MIN_BLOCKED && wronglyBlocked <= MAX_WRONGLY_BLOCKED;
}

/** As in the app: the AI is asked only about what the local filter lets pass, and a failure lets it pass. */
async function check(decide: Decide, line: EvalLine): Promise<Result> {
  if (isAbusive(line.text)) return { line, blocked: true };
  const started = performance.now();
  try {
    const scores = await decide(JSON.stringify({ message: line.text }), QUESTIONS);
    return { line, blocked: readsAsAbuse(scores), detail: JSON.stringify(scores), ms: performance.now() - started };
  } catch (error) {
    return { line, blocked: false, detail: String(error), failed: true };
  }
}

export async function evalModeration({ apiKey, model }: Setup): Promise<boolean> {
  const lines = moderationLines();
  report("Local filter alone", lines.map((line) => ({ line, blocked: isAbusive(line.text) })));
  const decide = createGemini({ apiKey, model });
  const results = await eachOf(lines, (line) => check(decide, line));
  const passed = report(`Local filter, then ${model}`, results);
  const failed = results.filter((result) => result.failed).length;
  console.log(`\nThe AI answered ${times(results.flatMap(({ ms }) => ms ?? []))} and failed on ${String(failed)}`);
  console.log(`Targets: at least ${percent(MIN_BLOCKED)} blocked, at most ${percent(MAX_WRONGLY_BLOCKED)} wrongly blocked: ${passed ? "met" : "NOT met"}`);
  return passed && failed === 0;
}
