import type { Server } from "node:http";
import { WebSocketServer } from "ws";
import { z } from "zod";
import { MatchId, Since } from "../http/params.js";
import { CLOSE, type Hub } from "./hub.js";

const Query = z.object({ matchId: MatchId.optional(), since: Since.optional() });

/** Accepts WS /ws?matchId=<id>&since=<seq> on the API's own server and hands each connection to the hub. */
export function serveSockets(server: Server, hub: Hub): { close(): void } {
  // A client has nothing to say here, so anything over 1 KB closes its connection.
  const sockets = new WebSocketServer({ server, path: "/ws", maxPayload: 1024 });

  sockets.on("connection", (socket, request) => {
    // Without a listener, one broken connection would be an unhandled error and end the process.
    socket.on("error", () => undefined);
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
      sockets.close();
      for (const socket of sockets.clients) socket.close(CLOSE.goingAway, "restarting");
      // A client that does not answer the close is cut off.
      setTimeout(() => {
        for (const socket of sockets.clients) socket.terminate();
      }, 1_000).unref();
    },
  };
}
