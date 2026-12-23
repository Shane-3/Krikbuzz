import type pg from "pg";

export interface ElectionOptions {
  /** A connection of its own: the lock belongs to its session, not to a pooled connection. */
  newClient: () => pg.Client;
  lockName: string;
  everyMs: number;
  onGain: () => void;
  onLose: () => void;
  onError: (error: unknown) => void;
}

export interface Election {
  isLeader(): boolean;
  /** The PostgreSQL process holding the session, so a test can end it the way a crash would. */
  leaderPid(): number | null;
  /** Releases the lock by closing the session. Does not call onLose: the caller is stopping anyway. */
  stop(): Promise<void>;
}

/**
 * Every instance tries pg_try_advisory_lock every `everyMs`; the holder is the leader. If the leader's
 * process or network dies, PostgreSQL ends its session, the lock is freed, and another instance takes it.
 * Being leader is never decided by a clock.
 */
export function startElection(options: ElectionOptions): Election {
  let client: pg.Client | null = null;
  let pid: number | null = null;
  let leader = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;

  function lose(): void {
    const old = client;
    client = null;
    pid = null;
    if (leader) {
      leader = false;
      options.onLose();
    }
    old?.end().catch(() => undefined);
  }

  async function connect(): Promise<pg.Client> {
    const fresh = options.newClient();
    // Without a listener, a dropped connection would be an unhandled error and crash the process.
    fresh.on("error", (error) => {
      // Errors from a connection already given up, or closed by stop(), are expected and not reported.
      if (client !== fresh) return;
      options.onError(error);
      lose();
    });
    try {
      await fresh.connect();
      const result = await fresh.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
      client = fresh;
      pid = result.rows[0]?.pid ?? null;
      return fresh;
    } catch (error) {
      // Not yet current, so nothing else would close it.
      fresh.end().catch(() => undefined);
      throw error;
    }
  }

  async function attempt(): Promise<void> {
    try {
      const session = client ?? (await connect());
      if (leader) {
        // Proves the session, and so the lock, is still alive.
        await session.query("SELECT 1");
      } else {
        const result = await session.query<{ got: boolean }>("SELECT pg_try_advisory_lock(hashtext($1)) AS got", [
          options.lockName,
        ]);
        if (result.rows[0]?.got === true && !stopped) {
          leader = true;
          options.onGain();
        }
      }
    } catch (error) {
      // stop() closes the session under a query in flight; that failure is the stop, not a fault.
      if (stopped) return;
      options.onError(error);
      lose();
    } finally {
      if (!stopped) timer = setTimeout(() => void attempt(), options.everyMs);
    }
  }

  void attempt();

  return {
    isLeader: () => leader,
    leaderPid: () => (leader ? pid : null),
    async stop() {
      stopped = true;
      clearTimeout(timer);
      leader = false;
      const old = client;
      client = null;
      pid = null;
      // Ending the session frees the lock at once, so the standby can take over on its next try.
      await old?.end();
    },
  };
}
