import type { MatchSnapshot } from "@krikbuzz/shared";
import { fromSnapshot, type LiveMatch } from "./match.js";

/** A match is about 120 KB of text, too much to write again after every ball. */
const EVERY_MS = 10_000;

export type KeptStorage = Pick<Storage, "getItem" | "setItem">;

export interface Saved {
  /** The match as it was last seen on this phone, or null. */
  load: () => LiveMatch | null;
  keep: (match: LiveMatch) => void;
  /** Writes what is newer than the last write. For when the page is left. */
  flush: () => void;
}

/** Keeps the match on the phone, so that the page has a scorecard to show without a network (B1). */
export function createSaved(matchId: string, storage: KeptStorage): Saved {
  const key = `krikbuzz.match.${matchId}`;
  let waiting: LiveMatch | null = null;
  let writtenAt = -Infinity;

  function flush(): void {
    if (waiting === null) return;
    const { home, away, round, lastSeq, lastResult, balls } = waiting;
    // The balls and not the score, so that the engine counts them again, as it does with an answer of the server.
    const snapshot: MatchSnapshot = { match: { id: matchId, home, away, status: "live", round, lastSeq }, lastResult, balls: [...balls] };
    waiting = null;
    writtenAt = Date.now();
    try {
      storage.setItem(key, JSON.stringify(snapshot));
    } catch {
      // Storage is full or blocked. The page works without it.
    }
  }

  return {
    load() {
      try {
        const match = fromSnapshot(JSON.parse(storage.getItem(key) ?? "null") as MatchSnapshot);
        return match.balls.length > 0 ? match : null;
      } catch {
        // Nothing kept, or by a version of the page that kept it in another shape.
        return null;
      }
    },
    keep(match) {
      waiting = match;
      if (Date.now() - writtenAt >= EVERY_MS) flush();
    },
    flush,
  };
}
