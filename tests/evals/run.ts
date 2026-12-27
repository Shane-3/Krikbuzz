/**
 * Measures the AI parts against their test sets: `npm run eval`, or `npm run eval -- ask`, `-- moderation`, `-- summary` or `-- commentary` for one.
 * It fails if a target is missed, or if a part was not measured. EVAL_MODEL=... compares another Gemini Decision model.
 */
import { existsSync } from "node:fs";
import { DECISION_MODEL } from "../../server/src/ai/gemini.js";
import { evalAsk } from "./ask.js";
import { evalCommentary } from "./commentary.js";
import { evalModeration } from "./moderation.js";
import { evalSummary } from "./summary.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const { GEMINI_API_KEY: apiKey = "", EVAL_MODEL: model = DECISION_MODEL } = process.env;
const parts = { moderation: evalModeration, ask: evalAsk, summary: evalSummary, commentary: evalCommentary };
const [only] = process.argv.slice(2);

if (apiKey === "") {
  console.log("NOT MEASURED: GEMINI_API_KEY is not set in .env");
  process.exitCode = 1;
} else {
  // One after the other, because they share one limit of tokens a minute.
  for (const [name, measure] of Object.entries(parts)) {
    if (only !== undefined && only !== name) continue;
    console.log(`\n=== ${name}`);
    if (!(await measure({ apiKey, model }))) process.exitCode = 1;
  }
}
