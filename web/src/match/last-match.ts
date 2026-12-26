import type { Scorecard, Scorecards } from "@krikbuzz/shared";
import { createStore, type Store } from "../store.js";

export interface LastMatchState {
  /** Null while loading, and in the very first match. */
  card: Scorecard | null;
  status: "loading" | "ready" | "failed";
}

export interface LastMatch extends Store<LastMatchState> {
  load: () => Promise<void>;
}

/** The scorecard of the match before this one. That of the match in play is made on the page, from the balls it has. */
export function createLastMatch(matchId: string, call: (path: string) => Promise<unknown>): LastMatch {
  const store = createStore<LastMatchState>({ card: null, status: "loading" });
  let loads = 0;
  return {
    get: store.get,
    subscribe: store.subscribe,
    async load() {
      const mine = ++loads;
      let next: LastMatchState;
      try {
        const { last } = (await call(`/matches/${matchId}/scorecard`)) as Scorecards;
        next = { card: last, status: "ready" };
      } catch {
        // An older scorecard is still a true one, and it says which match it is.
        if (store.get().status === "ready") return;
        next = { card: null, status: "failed" };
      }
      if (mine === loads) store.set(next);
    },
  };
}
