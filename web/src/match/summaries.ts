import type { SummaryMessage } from "@krikbuzz/shared";
import { createStore, type Store } from "../store.js";

/** Two for this match and two for the one before it, as the server gives them. */
const KEPT = 4;

/** Oldest first. */
export interface Summaries extends Store<readonly SummaryMessage[]> {
  load: () => Promise<void>;
  receive: (message: SummaryMessage) => void;
}

export function createSummaries(matchId: string, call: (path: string) => Promise<unknown>): Summaries {
  const store = createStore<readonly SummaryMessage[]>([]);

  function add(more: readonly SummaryMessage[]): void {
    const byEnd = new Map([...store.get(), ...more].map((summary) => [summary.ballSeq, summary]));
    store.set([...byEnd.values()].sort((a, b) => a.ballSeq - b.ballSeq).slice(-KEPT));
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    async load() {
      try {
        const { summaries } = (await call(`/matches/${matchId}/summaries`)) as { summaries: SummaryMessage[] };
        add(summaries);
      } catch {
        // The balls and the scorecard say the same without it, and the next reconnect loads it again.
      }
    },
    receive(message) {
      add([message]);
    },
  };
}
