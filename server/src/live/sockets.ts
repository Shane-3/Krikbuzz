import type { IncomingMessage, Server } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { z } from "zod";
import { MatchId, Since } from "../http/params.js";
import { CLOSE, type Hub } from "./hub.js";

const Query = z.object({ matchId: MatchId.optional(), since: Since.optional() });

export const PING_MS = 15_000;
/** At the third ping after its last answer a connection is closed, so a dead one is found within 45 s (M3.5). */
export const MISSED_PONGS = 2;
/** The official test opens 50 from one address, and a college or an office can share one. Each instance counts its own. */
const MAX_PER_ADDRESS = 300;

export interface SocketLimits {
  pingMs?: number;
  maxPerAddress?: number;
}

/** Caddy adds the real address last. Entries before it come from the client, which can write anything there. */
function addressOf(request: IncomingMessage): string {
  const forwarded = String(request.headers["x-forwarded-for"] ?? "");
  return forwarded.split(",").at(-1)?.trim() || (request.socket.remoteAddress ?? "unknown");
}

/** Accepts WS /ws?matchId=<id>&since=<seq> on the API's own server and hands each connection to the hub. */
export function serveSockets(server: Server, hub: Hub, limits: SocketLimits = {}): { close(): void } {
  const { pingMs = PING_MS, maxPerAddress = MAX_PER_ADDRESS } = limits;
  const open = new Map<string, number>();
  const unanswered = new Map<WebSocket, number>();

  // A client has nothing to say here, so anything over 1 KB closes its connection.
  const sockets = new WebSocketServer({
    server,
    path: "/ws",
    maxPayload: 1024,
    verifyClient: ({ req }, answer) => {
      if ((open.get(addressOf(req)) ?? 0) < maxPerAddress) answer(true);
      else answer(false, 429, "Too Many Requests");
    },
  });

  // A phone that loses its signal says nothing, so silence is the only sign.
  const heartbeat = setInterval(() => {
    for (const [socket, count] of unanswered) {
      if (count >= MISSED_PONGS) {
        socket.terminate();
        continue;
      }
      unanswered.set(socket, count + 1);
      socket.ping();
    }
  }, pingMs);

  sockets.on("connection", (socket, request) => {
    // Without a listener, one broken connection would be an unhandled error and end the process.
    socket.on("error", () => undefined);
    const address = addressOf(request);
    open.set(address, (open.get(address) ?? 0) + 1);
    unanswered.set(socket, 0);
    socket.on("pong", () => unanswered.set(socket, 0));
    socket.on("close", () => {
      unanswered.delete(socket);
      const left = (open.get(address) ?? 1) - 1;
      if (left > 0) open.set(address, left);
      else open.delete(address);
    });
    // Only the path and query are used. The host is there because URL needs one.
    const { searchParams } = new URL(request.url ?? "", "http://localhost");
    const query = Query.safeParse(Object.fromEntries(searchParams));
    if (!query.success) {
      socket.close(CLOSE.badRequest, "since must be a whole number of 0 or more");
      return;
    }
    const { matchId, since = 0 } = query.data;
    if (matchId === undefined) {
      socket.close(CLOSE.unknownMatch, "unknown match");
      return;
    }
    // join() handles its own errors.
    void hub.join(socket, matchId, since);
  });

  return {
    /** server.close() waits for every open connection, so these must be closed for it to finish. */
    close() {
      clearInterval(heartbeat);
      sockets.close();
      for (const socket of sockets.clients) socket.close(CLOSE.goingAway, "restarting");
      // A client that does not answer the close is cut off.
      setTimeout(() => {
        for (const socket of sockets.clients) socket.terminate();
      }, 1_000).unref();
    },
  };
}
