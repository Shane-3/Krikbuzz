import type { Scorecard, Scorecards } from "@krikbuzz/shared";
import type { KeptStorage } from "../live/saved.js";
import { createStore, type Store } from "../store.js";

export interface LastMatchState {
  /** Null while loading, and in the very first match. */
  card: Scorecard | null;
  status: "loading" | "ready" | "failed";
}

export interface LastMatch extends Store<LastMatchState> {
  load: () => Promise<void>;
}

/** The scorecard of the match before this one, also kept on the phone (B1). That of the match in play is made on the page, from the balls it has. */
export function createLastMatch(matchId: string, call: (path: string) => Promise<unknown>, storage?: KeptStorage): LastMatch {
  const key = `krikbuzz.last.${matchId}`;
  const store = createStore<LastMatchState>({ card: null, status: "loading" });
  let loads = 0;

  function keep(card: Scorecard | null): void {
    try {
      storage?.setItem(key, JSON.stringify(card));
    } catch {
      // Storage is full or blocked. The page works without it.
    }
  }
  function kept(): Scorecard | null {
    try {
      return JSON.parse(storage?.getItem(key) ?? "null") as Scorecard | null;
    } catch {
      return null;
    }
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    async load() {
      const mine = ++loads;
      let next: LastMatchState;
      try {
        const { last } = (await call(`/matches/${matchId}/scorecard`)) as Scorecards;
        next = { card: last, status: "ready" };
        keep(last);
      } catch {
        // An older scorecard is still a true one, and it says which match it is.
        if (store.get().status === "ready") return;
        const card = kept();
        next = { card, status: card === null ? "failed" : "ready" };
      }
      if (mine === loads) store.set(next);
    },
  };
}
