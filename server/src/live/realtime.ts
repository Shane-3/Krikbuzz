import type { BallMessage, MatchEvent } from "@krikbuzz/shared";
import type { Server } from "node:http";
import type pg from "pg";
import { lastSeq } from "../match/bowl.js";
import { ballsSince } from "../match/feed.js";
import { channelsOf, subscribe } from "./bus.js";
import { createHub } from "./hub.js";
import { startRelay } from "./relay.js";
import { readReplay } from "./replay.js";
import { serveSockets } from "./sockets.js";

/** Finds a lost latest ball well inside the 1 s target (M3.1). */
const POLL_MS = 500;

export interface RealtimeOptions {
  server: Server;
  pool: pg.Pool;
  redisUrl: string;
  matchId: string;
  /** The name given to createSender. */
  name?: string;
  onError: (error: unknown) => void;
}

export interface Realtime {
  /** The fans connected to this instance. */
  fans: () => number;
  close(): void;
}

/** Redis to relay to hub to fans. The leader's own fans take the same path, so there is only one to get right. */
export async function startRealtime(options: RealtimeOptions): Promise<Realtime> {
  const { server, pool, redisUrl, matchId, name = matchId, onError } = options;
  const hub = createHub((id, since) => readReplay(pool, id, since), onError);
  const relay = await startRelay({
    latest: () => lastSeq(pool, matchId),
    read: async (since) => (await ballsSince(pool, matchId, since))?.balls ?? [],
    deliver: (ball) => {
      hub.publish(ball);
    },
    pollMs: POLL_MS,
    onError,
  });
  const channels = channelsOf(name);
  // Only our own servers can publish here, so the types are trusted. The database corrects a wrong seq.
  const handlers = {
    [channels.balls]: (message: unknown) => {
      relay.receive(message as BallMessage);
    },
    [channels.events]: (message: unknown) => {
      hub.tell(message as MatchEvent);
    },
  };
  const subscription = subscribe(redisUrl, handlers, onError);
  // Last, so no fan can join before the relay knows where it starts.
  const sockets = serveSockets(server, hub);

  return {
    fans: () => hub.size(),
    close() {
      relay.stop();
      subscription.close();
      sockets.close();
    },
  };
}
