/**
 * Measures chat moderation against the test set (M5.4): `npm run eval`.
 * The targets are those of PRD.md, and it fails if one is missed.
 */
import { isAbusive } from "../../server/src/chat/filter.js";
import { moderationLines, type EvalLine } from "./lines.js";

const MIN_BLOCKED = 0.95;
const MAX_WRONGLY_BLOCKED = 0.05;

const lines = moderationLines();

function report(name: string, isBlocked: (line: EvalLine) => boolean): boolean {
  const abuse = lines.filter((line) => line.abuse);
  const clean = lines.filter((line) => !line.abuse);
  const missed = abuse.filter((line) => !isBlocked(line));
  const wrong = clean.filter(isBlocked);
  const blocked = 1 - missed.length / abuse.length;
  const wronglyBlocked = wrong.length / clean.length;
  console.log(`\n${name}: blocks ${percent(blocked)} of ${String(abuse.length)} abusive lines, and ${percent(wronglyBlocked)} of ${String(clean.length)} clean ones`);
  for (const line of missed) console.log(`  missed (${line.language}): ${line.text}`);
  for (const line of wrong) console.log(`  wrongly blocked (${line.language}): ${line.text}`);
  return blocked >= MIN_BLOCKED && wronglyBlocked <= MAX_WRONGLY_BLOCKED;
}

const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

const passed = report("Local filter alone", (line) => isAbusive(line.text));
console.log(`\nTargets: at least ${percent(MIN_BLOCKED)} blocked, at most ${percent(MAX_WRONGLY_BLOCKED)} wrongly blocked: ${passed ? "met" : "NOT met"}`);
process.exitCode = passed ? 0 : 1;
