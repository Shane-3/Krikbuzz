import type pg from "pg";
import { StaleLeaderError } from "./bowl.js";
import { startElection } from "./leader.js";
import { bowlNext, type BowlOptions } from "./next-ball.js";
import { dropOldRounds } from "./retention.js";
import type { LoadedMatch } from "./rounds.js";

/** One ball every 2.5 s: under the 3 s limit, with room for timer drift (ARCHITECTURE.md section 4). */
export const LIVE_TICK_MS = 2_500;
/** A crash costs at most one tick plus one try: about 2.75 s (ARCHITECTURE.md section 4). */
export const ELECTION_MS = 250;

export interface LiveOptions extends BowlOptions {
  newClient: () => pg.Client;
  lockName?: string;
  /** LIVE_TICK_MS in the app; tests go faster. */
  tickMs: number;
  electionMs: number;
  /** KEPT_ROUNDS unless a test asks for fewer. */
  keptRounds?: number;
}

export interface Live {
  isLeader(): boolean;
  leaderPid(): number | null;
  stop(): Promise<void>;
}

/** Runs on every instance. Only the one holding the lock bowls. */
export function startLive(options: LiveOptions): Live {
  let bowler: Bowler | null = null;
  const election = startElection({
    newClient: options.newClient,
    lockName: options.lockName ?? `simulator:${options.matchId}`,
    everyMs: options.electionMs,
    onGain: () => {
      bowler = startBowling(options);
    },
    onLose: () => {
      const old = bowler;
      bowler = null;
      void old?.halt();
    },
    onError: options.onError,
  });

  return {
    isLeader: () => election.isLeader(),
    leaderPid: () => election.leaderPid(),
    async stop() {
      // Finish the ball in flight before giving up the lock, so the next leader starts from it.
      const old = bowler;
      bowler = null;
      await old?.halt();
      await election.stop();
    },
  };
}

interface Bowler {
  halt(): Promise<void>;
}

function startBowling(options: LiveOptions): Bowler {
  let halted = false;
  let timer: NodeJS.Timeout | undefined;
  let inFlight: Promise<void> = Promise.resolve();
  let loaded: LoadedMatch | null = null;
  // The first ball goes at once: after a takeover, the last ball was already some time ago.
  let planned = Date.now();

  async function tick(): Promise<void> {
    const known = loaded;
    // After a failure, such as a commit whose outcome is unknown, the database is the truth: read it again.
    loaded = null;
    const { ball, after } = await bowlNext(options, known, Math.random);
    loaded = after;
    // Not awaited: the next ball must not wait for this, and a failure is made good at the next round's end.
    if (after.round !== ball.round) void dropOldRounds(options.pool, options.matchId, after.round, options.keptRounds).catch(options.onError);
  }

  function run(): void {
    inFlight = tick()
      .catch((error: unknown) => {
        // Someone else bowled until this gave up, so the last ball is only a moment old: no gap, and no fault.
        if (!(error instanceof StaleLeaderError)) options.onError(error);
      })
      .finally(schedule);
  }

  // Each tick is timed from when the last one was planned, not when it finished, so delays do not add up.
  function schedule(): void {
    if (halted) return;
    planned += options.tickMs;
    timer = setTimeout(run, Math.max(0, planned - Date.now()));
  }

  run();

  return {
    async halt() {
      halted = true;
      clearTimeout(timer);
      await inFlight;
    },
  };
}
