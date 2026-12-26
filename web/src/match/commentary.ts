import type { CommentaryMessage } from "@krikbuzz/shared";
import { createStore, type Store } from "../store.js";

/** More than a match has balls. A page can stay open for days, so older lines are let go. */
const KEPT = 400;

export interface Line {
  text: string;
  /** If an AI wrote it for this very ball. */
  ai: boolean;
}

/** By the seq of the ball. */
export type Lines = ReadonlyMap<number, Line>;

export interface Commentary extends Store<Lines> {
  load: () => Promise<void>;
  receive: (message: CommentaryMessage) => void;
}

export function createCommentary(matchId: string, call: (path: string) => Promise<unknown>): Commentary {
  const store = createStore<Lines>(new Map());

  function add(more: readonly CommentaryMessage[]): void {
    const lines = new Map(store.get());
    for (const { ballSeq, text, source } of more) {
      // A template is the bare facts, which the row shows already.
      if (source !== "template" && !lines.has(ballSeq)) lines.set(ballSeq, { text, ai: source === "live" });
    }
    const oldest = [...lines.keys()].sort((a, b) => a - b).slice(0, Math.max(0, lines.size - KEPT));
    for (const seq of oldest) lines.delete(seq);
    store.set(lines);
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    async load() {
      try {
        const { commentary } = (await call(`/matches/${matchId}/commentary`)) as { commentary: CommentaryMessage[] };
        add(commentary);
      } catch {
        // Every row still says what happened, and the next reconnect loads the lines again.
      }
    },
    receive(message) {
      add([message]);
    },
  };
}
