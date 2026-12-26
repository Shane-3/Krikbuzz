import type { BallMessage, HelloMessage, MatchEvent, ResetMessage } from "@krikbuzz/shared";
import type { WebSocket } from "ws";
import type { ReadReplay } from "./replay.js";

/** RFC 6455 codes, and our own from 4000 up. The client reconnects after any but 4400 and 4404. */
export const CLOSE = { goingAway: 1001, fault: 1011, badRequest: 4400, unknownMatch: 4404 } as const;

/** About 2,000 balls. A client this far behind is not reading, and what waits for it uses the memory of everyone. */
export const MAX_WAITING_BYTES = 1024 * 1024;

/** A message already turned into JSON, so that is done once and not once for each client. */
interface Line {
  /** Null for a message that is not a ball. */
  seq: number | null;
  text: string;
}

interface Client {
  socket: WebSocket;
  matchId: string;
  /** Messages published while the replay is being read. Null once the client is live. */
  queue: Line[] | null;
  /** The last ball sent, or the `since` it came with. */
  last: number;
}

export interface Hub {
  /** Sends one ball to everyone watching its match. The ball must already be stored. */
  publish(ball: BallMessage): void;
  /** Sends any other message to everyone watching its match. */
  tell(event: MatchEvent): void;
  join(socket: WebSocket, matchId: string, since: number): Promise<void>;
  /** How many clients are connected here, to any match. */
  size(): number;
}

export function createHub(read: ReadReplay, onError: (error: unknown) => void): Hub {
  const clients = new Set<Client>();

  /** Skips a ball the client already has, which is how the replay and the queue may overlap. */
  function sendLine(client: Client, line: Line): void {
    if (line.seq !== null && line.seq <= client.last) return;
    client.socket.send(line.text);
    client.last = line.seq ?? client.last;
  }

  function toAll(matchId: string, line: Line): void {
    for (const client of clients) {
      if (client.matchId !== matchId) continue;
      if (client.queue !== null) client.queue.push(line);
      // No goodbye, as it would wait behind the rest. The client can return and replay (M3.4).
      else if (client.socket.bufferedAmount > MAX_WAITING_BYTES) client.socket.terminate();
      else sendLine(client, line);
    }
  }

  return {
    size: () => clients.size,

    publish(ball) {
      toAll(ball.matchId, { seq: ball.seq, text: JSON.stringify(ball) });
    },

    tell(event) {
      toAll(event.matchId, { seq: null, text: JSON.stringify(event) });
    },

    /**
     * Queue, replay, send the queue, go live (M3.3). The client is added before the read starts, so a
     * ball stored too late for the read is published after that, and waits in the queue. Reading first
     * and adding the client second would lose a ball bowled between the two.
     */
    async join(socket, matchId, since) {
      const client: Client = { socket, matchId, queue: [], last: since };
      clients.add(client);
      socket.on("close", () => clients.delete(client));
      try {
        const replay = await read(matchId, since);
        // The client may have left during the read.
        if (!clients.has(client)) return;
        if (replay === null) {
          socket.close(CLOSE.unknownMatch, "unknown match");
          return;
        }
        socket.send(JSON.stringify({ type: "hello", matchId, ballSeq: replay.latest } satisfies HelloMessage));
        if (replay.reset) {
          socket.send(JSON.stringify({ type: "reset", matchId } satisfies ResetMessage));
          client.last = 0;
        }
        for (const ball of replay.balls) sendLine(client, { seq: ball.seq, text: JSON.stringify(ball) });
        // There is no await from here to the end, so no ball can arrive between the last queued one and going live.
        for (const line of client.queue ?? []) sendLine(client, line);
        client.queue = null;
      } catch (error) {
        onError(error);
        // The client returns with its last seq. Leaving it open would show a match that never moves.
        socket.close(CLOSE.fault, "try again");
      }
    },
  };
}
