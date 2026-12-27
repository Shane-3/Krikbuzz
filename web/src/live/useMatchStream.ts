import type { MatchEvent, MatchSnapshot } from "@krikbuzz/shared";
import { useEffect, useState } from "react";
import { phoneStorage } from "../storage.js";
import { createSaved } from "./saved.js";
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
    const saved = createSaved(matchId, phoneStorage);
    const stream = createStream({
      fetchSnapshot: () => fetchSnapshot(matchId),
      connect: (since, handlers) => connect(matchId, since, handlers),
      onEvent,
      loadSaved: saved.load,
    });
    stream.subscribe(() => {
      const next = stream.get();
      setState(next);
      if (next.status === "live" && next.match !== null) saved.keep(next.match);
    });
    const followNetwork = () => {
      stream.setOnline(navigator.onLine);
    };
    followNetwork();
    addEventListener("online", followNetwork);
    addEventListener("offline", followNetwork);
    // A phone may end a hidden page without another word, so this is the last safe moment.
    document.addEventListener("visibilitychange", saved.flush);
    return () => {
      removeEventListener("online", followNetwork);
      removeEventListener("offline", followNetwork);
      document.removeEventListener("visibilitychange", saved.flush);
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
