/**
 * Measures chat moderation against the test set (M5.4): `npm run eval`.
 * The targets are those of PRD.md. It fails if one is missed, or if the AI part was not measured.
 * EVAL_MODEL=... compares another Gemini Decision model.
 */
import { existsSync } from "node:fs";
import { createGemini, DECISION_MODEL, type Decide } from "../../server/src/ai/gemini.js";
import { isAbusive } from "../../server/src/chat/filter.js";
import { QUESTIONS, readsAsAbuse } from "../../server/src/chat/moderation.js";
import { moderationLines, type EvalLine } from "./lines.js";

const MIN_BLOCKED = 0.95;
const MAX_WRONGLY_BLOCKED = 0.05;
/** Google's free limit is 200 requests and 50,000 tokens a minute. */
const AT_ONCE = 4;

interface Result {
  line: EvalLine;
  blocked: boolean;
  /** The scores, or why there are none. Only for lines that the AI was asked about. */
  detail?: string;
  ms?: number;
  failed?: boolean;
}

if (existsSync(".env")) process.loadEnvFile(".env");
const lines = moderationLines();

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

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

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

async function checkAll(decide: Decide): Promise<Result[]> {
  const results: Result[] = [];
  const waiting = [...lines];
  const worker = async () => {
    for (let line = waiting.shift(); line !== undefined; line = waiting.shift()) results.push(await check(decide, line));
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return results;
}

report("Local filter alone", lines.map((line) => ({ line, blocked: isAbusive(line.text) })));

const { GEMINI_API_KEY: apiKey = "", EVAL_MODEL: model = DECISION_MODEL } = process.env;
if (apiKey === "") {
  console.log("\nNOT MEASURED: the filter with the AI, because GEMINI_API_KEY is not set in .env");
  process.exitCode = 1;
} else {
  const results = await checkAll(createGemini({ apiKey, model }));
  const passed = report(`Local filter, then ${model}`, results);
  const times = results.flatMap(({ ms }) => ms ?? []).sort((a, b) => a - b);
  const failed = results.filter((result) => result.failed).length;
  const at = (share: number) => `${String(Math.round(times[Math.floor(times.length * share)] ?? 0))} ms`;
  console.log(`\nThe AI answered ${String(times.length)} lines (half within ${at(0.5)}, 95% within ${at(0.95)}) and failed on ${String(failed)}`);
  console.log(`Targets: at least ${percent(MIN_BLOCKED)} blocked, at most ${percent(MAX_WRONGLY_BLOCKED)} wrongly blocked: ${passed ? "met" : "NOT met"}`);
  process.exitCode = passed && failed === 0 ? 0 : 1;
}
