import type { MatchEvent, MatchSnapshot } from "@krikbuzz/shared";
import { useEffect, useState } from "react";
import { createStream, type Connection, type StreamOptions, type StreamState } from "./stream.js";

const LOAD_LIMIT_MS = 10_000;
const FIRST: StreamState = { status: "loading", match: null, caughtUp: 0 };

/**
 * The live match for a component. The work is in stream.ts; this ties it to the browser and to React.
 * `onEvent` must stay the same function, because a new one starts the connection again.
 */
export function useMatchStream(matchId: string, onEvent: (event: MatchEvent) => void): StreamState {
  const [state, setState] = useState(FIRST);
  useEffect(() => {
    const stream = createStream({
      fetchSnapshot: () => fetchSnapshot(matchId),
      connect: (since, handlers) => connect(matchId, since, handlers),
      onEvent,
    });
    stream.subscribe(() => {
      setState(stream.get());
    });
    const followNetwork = () => {
      stream.setOnline(navigator.onLine);
    };
    followNetwork();
    addEventListener("online", followNetwork);
    addEventListener("offline", followNetwork);
    return () => {
      removeEventListener("online", followNetwork);
      removeEventListener("offline", followNetwork);
      stream.close();
    };
  }, [matchId, onEvent]);
  return state;
}

async function fetchSnapshot(matchId: string): Promise<MatchSnapshot> {
  const response = await fetch(`/api/matches/${encodeURIComponent(matchId)}`, { signal: AbortSignal.timeout(LOAD_LIMIT_MS) });
  if (!response.ok) throw new Error(`the match answered ${String(response.status)}`);
  return (await response.json()) as MatchSnapshot;
}

function connect(matchId: string, since: number, handlers: Parameters<StreamOptions["connect"]>[1]): Connection {
  const address = new URL("/ws", location.href);
  address.protocol = address.protocol === "https:" ? "wss:" : "ws:";
  address.search = new URLSearchParams({ matchId, since: String(since) }).toString();
  const socket = new WebSocket(address);
  socket.onmessage = (event: MessageEvent<string>) => {
    handlers.onMessage(event.data);
  };
  socket.onclose = (event) => {
    handlers.onClose(event.code);
  };
  return {
    close() {
      socket.close();
    },
  };
}
