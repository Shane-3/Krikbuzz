import type { BallMessage } from "@krikbuzz/shared";

export interface RelayOptions {
  /** The latest stored seq. */
  latest: () => Promise<number>;
  /** Every stored ball after `since`, in order. */
  read: (since: number) => Promise<BallMessage[]>;
  deliver: (ball: BallMessage) => void;
  pollMs: number;
  onError: (error: unknown) => void;
}

export interface Relay {
  /** Takes a ball from Redis: perhaps late, perhaps twice, perhaps with others lost before it. */
  receive: (ball: BallMessage) => void;
  stop(): void;
}

/**
 * Turns Redis, which keeps nothing, into a stream with no gaps (M3.6). It delivers only the ball
 * after the last one. If a later ball arrives, the lost ones are read from PostgreSQL first. A lost
 * latest ball leaves no gap to see, so the latest seq is also checked every `pollMs`; with Redis
 * down, that check alone keeps the fans up to date.
 */
export async function startRelay({ latest, read, deliver, pollMs, onError }: RelayOptions): Promise<Relay> {
  // Fans join only after this, so their own replay covers every ball up to here.
  let last = await latest();
  /** The highest seq known to be stored. Anything between `last` and this is missing. */
  let known = last;
  let repairing = false;
  let stopped = false;

  function pass(ball: BallMessage): void {
    if (stopped || ball.seq <= last) return;
    last = ball.seq;
    deliver(ball);
  }

  async function repair(): Promise<void> {
    if (repairing) return;
    repairing = true;
    try {
      // `known` can rise during a read, when a ball too new for that read arrives.
      while (last < known) {
        const missing = await read(last);
        if (missing.length === 0) break;
        for (const ball of missing) pass(ball);
      }
    } catch (error) {
      // The next check finds the same gap and tries again.
      onError(error);
    } finally {
      repairing = false;
    }
  }

  async function check(): Promise<void> {
    try {
      known = Math.max(known, await latest());
      await repair();
    } catch (error) {
      onError(error);
    }
  }

  let timer = setTimeout(poll, pollMs);
  // The next check is planned after this one ends, so slow checks cannot pile up.
  function poll(): void {
    void check().finally(() => {
      if (!stopped) timer = setTimeout(poll, pollMs);
    });
  }

  return {
    receive(ball) {
      known = Math.max(known, ball.seq);
      if (ball.seq === last + 1) pass(ball);
      else void repair();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
