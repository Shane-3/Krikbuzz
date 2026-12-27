/**
 * Is the live link well? .github/workflows/watch.yml runs this from time to time, and GitHub sends an email if it fails.
 * It uses nothing but Node, so nothing has to be installed first.
 *
 *   BASE_URL=https://... node tests/load/watch-live.ts
 */
import { setTimeout as sleep } from "node:timers/promises";

/** Two balls and a little more, so one late ball is no fault. */
const WAIT_FOR_BALL_MS = 8_000;
const TRIES = 3;
/** A restart of the server or a short break in the network is over by then, and is not worth an email. */
const BETWEEN_TRIES_MS = 45_000;

/** What is wrong with the site, or null. */
export async function faultOf(url: string, waitMs = WAIT_FOR_BALL_MS): Promise<string | null> {
  try {
    await get(url, "/api/health");
    await get(url, "/");
    // The app can answer although the match has stopped, so this looks for a new ball.
    const before = await lastSeq(url);
    await sleep(waitMs);
    const after = await lastSeq(url);
    return after > before ? null : `no ball in ${String(waitMs)} ms: the match stands at ball ${String(after)}`;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

async function get(url: string, path: string): Promise<Response> {
  const response = await fetch(url + path, { signal: AbortSignal.timeout(10_000) }).catch((error: unknown) => {
    throw new Error(`${path} did not answer: ${String(error)}`, { cause: error });
  });
  if (!response.ok) throw new Error(`${path} answered ${String(response.status)}`);
  return response;
}

async function lastSeq(url: string): Promise<number> {
  const { matches } = (await (await get(url, "/api/matches")).json()) as { matches: { id: string; lastSeq: number }[] };
  const demo = matches.find(({ id }) => id === "demo");
  if (demo === undefined) throw new Error("/api/matches has no demo match");
  return demo.lastSeq;
}

if (import.meta.main) {
  const url = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
  let fault: string | null = null;
  for (let i = 1; i <= TRIES; i++) {
    if (i > 1) await sleep(BETWEEN_TRIES_MS);
    fault = await faultOf(url);
    console.log(`try ${String(i)}: ${fault ?? `${url} is well and the match goes on`}`);
    if (fault === null) break;
  }
  if (fault !== null) process.exitCode = 1;
}
