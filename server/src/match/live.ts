import { ballMessage, mulberry32, type BallMessage, type Random } from "@krikbuzz/shared";
import type pg from "pg";
import { bowl, type StoredBall } from "./bowl.js";
import { startElection } from "./leader.js";
import { dropOldRounds } from "./retention.js";
import { finishRound, rebuildMatch, type LoadedMatch } from "./rounds.js";
import { applyToMatch, inningsOf, nextDelivery, overEndOf } from "./simulator.js";

/** One ball every 2.5 s: under the 3 s limit, with room for timer drift (ARCHITECTURE.md section 4). */
export const LIVE_TICK_MS = 2_500;
/** A crash costs at most one tick plus one try: about 2.75 s (ARCHITECTURE.md section 4). */
export const ELECTION_MS = 250;

export interface LiveOptions {
  pool: pg.Pool;
  newClient: () => pg.Client;
  matchId: string;
  lockName?: string;
  /** LIVE_TICK_MS in the app; tests go faster. */
  tickMs: number;
  electionMs: number;
  /** KEPT_ROUNDS unless a test asks for fewer. */
  keptRounds?: number;
  publish: (ball: BallMessage) => void | Promise<void>;
  /** Called with the last ball of each over, after it is published. The next ball does not wait for it. */
  onOverEnd?: (ball: StoredBall) => Promise<void>;
  onError: (error: unknown) => void;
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
  let rand: Random = Math.random;
  // The first ball goes at once: after a takeover, the last ball was already some time ago.
  let planned = Date.now();

  // A publish failure must not fail the tick: the ball is stored, and hubs repair a missed ball (M3.6).
  async function publish(ball: BallMessage): Promise<void> {
    try {
      await options.publish(ball);
    } catch (error) {
      options.onError(error);
    }
  }

  async function load(): Promise<LoadedMatch> {
    const fresh = await rebuildMatch(options.pool, options.matchId);
    // A new seed for each load, so a restart does not replay the balls it has just bowled.
    rand = mulberry32((fresh.round * 2_654_435_761) ^ fresh.lastSeq);
    return fresh;
  }

  async function tick(): Promise<void> {
    const current = loaded ?? (await load());
    const ball = nextDelivery(current.match, rand);
    // The engine accepts the ball before it is stored, so the database never holds a ball it would reject.
    const match = applyToMatch(current.match, ball);
    try {
      const placed = { matchId: options.matchId, round: current.round, ...ball, overEnd: overEndOf(match, ball.innings) };
      const stored = await bowl(options.pool, current.lastSeq, placed, (b) => publish(ballMessage(b, inningsOf(match, b.innings))));
      loaded = { ...current, match, lastSeq: stored.seq };
      if (stored.overEnd !== null) void options.onOverEnd?.(stored).catch(options.onError);
    } catch (error) {
      // A stale leader, or a commit whose outcome is unknown: the database is the truth, so reload from it.
      loaded = null;
      throw error;
    }
    if (match.ended) {
      // No pause: the next tick bowls the first ball of the next round.
      await finishRound(options.pool, options.matchId, current.round, match);
      loaded = await load();
      // Not awaited: the next ball must not wait for this, and a failure is made good at the next round's end.
      void dropOldRounds(options.pool, options.matchId, loaded.round, options.keptRounds).catch(options.onError);
    }
  }

  function run(): void {
    inFlight = tick()
      .catch((error: unknown) => {
        options.onError(error);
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
