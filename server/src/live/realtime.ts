import type { BallMessage } from "@krikbuzz/shared";
import type { Redis } from "ioredis";
import type { Server } from "node:http";
import type pg from "pg";
import { lastSeq } from "../match/bowl.js";
import { ballsSince } from "../match/feed.js";
import { subscribeToBalls } from "./bus.js";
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
  /** Sends the balls. Subscribing needs a connection of its own, which is made here. */
  publisher: Redis;
  matchId: string;
  channel?: string;
  onError: (error: unknown) => void;
}

export interface Realtime {
  /** Sends a stored ball to the fans of every instance, this one included. */
  publish(ball: BallMessage): Promise<void>;
  close(): void;
}

/** Redis to relay to hub to fans. The leader's own fans take the same path, so there is only one to get right. */
export async function startRealtime(options: RealtimeOptions): Promise<Realtime> {
  const { server, pool, redisUrl, publisher, matchId, channel = `balls:${matchId}`, onError } = options;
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
  const subscription = subscribeToBalls(redisUrl, channel, relay.receive, onError);
  // Last, so no fan can join before the relay knows where it starts.
  const sockets = serveSockets(server, hub);

  return {
    async publish(ball) {
      await publisher.publish(channel, JSON.stringify(ball));
    },
    close() {
      relay.stop();
      subscription.close();
      sockets.close();
    },
  };
}
