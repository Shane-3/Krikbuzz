import type { BallMessage, HelloMessage, MatchEvent, MatchSnapshot, ResetMessage } from "@krikbuzz/shared";
import { addBall, fromSnapshot, type LiveMatch } from "./match.js";

const MIN_WAIT_MS = 500;
const MAX_WAIT_MS = 8_000;
/** Four balls' time. A phone that loses its signal is not told, so silence is the only sign. */
const SILENCE_MS = 10_000;
const CAUGHT_UP_MS = 4_000;
/** The server's close code for an unknown match (REQUIREMENTS.md section 1). */
const NO_SUCH_MATCH = 4404;

export interface StreamState {
  /** "failed": the match has not loaded yet, and it is still trying. */
  status: "loading" | "live" | "reconnecting" | "offline" | "failed" | "not_found";
  match: LiveMatch | null;
  /** How many missed balls arrived with the last reconnect. 0 again after 4 s. */
  caughtUp: number;
}

export interface Connection {
  close(): void;
}

export interface StreamOptions {
  fetchSnapshot: () => Promise<MatchSnapshot>;
  connect: (since: number, handlers: { onMessage: (text: string) => void; onClose: (code: number) => void }) => Connection;
  /** Chat, results and the leaderboard. */
  onEvent: (event: MatchEvent) => void;
  /** The match kept on the phone. It is shown only while no other can be loaded. */
  loadSaved?: () => LiveMatch | null;
}

export interface Stream {
  get(): StreamState;
  subscribe(listener: () => void): () => void;
  setOnline(online: boolean): void;
  close(): void;
}

type Message = BallMessage | HelloMessage | ResetMessage | MatchEvent;

/**
 * Keeps one match up to date: loads it, joins the live balls after the last one it has, and comes
 * back after any break with exactly the balls it missed (M3.2). It has no React in it, so the tests
 * need no browser.
 */
export function createStream({ fetchSnapshot, connect, onEvent, loadSaved = () => null }: StreamOptions): Stream {
  let state: StreamState = { status: "loading", match: null, caughtUp: 0 };
  // Ahead of state.match while missed balls arrive, so the page is drawn once and not once for each.
  let match: LiveMatch | null = null;
  let catchUpTo = 0;
  let connection: Connection | null = null;
  let failures = 0;
  // Every load and connection takes a new number. An answer with an old one is too late and is ignored.
  let attempt = 0;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  let caughtUpTimer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  function set(change: Partial<StreamState>): void {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  }

  function stop(): number {
    clearTimeout(retryTimer);
    clearTimeout(silenceTimer);
    connection?.close();
    connection = null;
    return ++attempt;
  }

  function open(): void {
    const mine = stop();
    if (match === null) {
      fetchSnapshot().then(
        (snapshot) => {
          if (mine !== attempt) return;
          match = fromSnapshot(snapshot);
          set({ match });
          open();
        },
        () => {
          if (mine !== attempt) return;
          showSaved();
          retry(state.match === null ? "failed" : "reconnecting");
        },
      );
      return;
    }
    listenForSilence();
    connection = connect(match.lastSeq, {
      onMessage: (text) => {
        if (mine === attempt) receive(JSON.parse(text) as Message);
      },
      onClose: (code) => {
        if (mine !== attempt) return;
        if (code === NO_SUCH_MATCH) {
          stop();
          set({ status: "not_found" });
        } else retry("reconnecting");
      },
    });
  }

  /** Not into `match`: that must be whole and new, and this one is only for the eye. */
  function showSaved(): void {
    if (state.match === null) state = { ...state, match: loadSaved() };
  }

  function retry(status: "failed" | "reconnecting"): void {
    stop();
    set({ status });
    // A random wait, so that a phone tower coming back does not bring every fan at the same moment.
    const longest = Math.min(MAX_WAIT_MS, MIN_WAIT_MS * 2 ** (failures + 1));
    failures++;
    retryTimer = setTimeout(open, MIN_WAIT_MS + Math.random() * (longest - MIN_WAIT_MS));
  }

  function listenForSilence(): void {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => {
      retry("reconnecting");
    }, SILENCE_MS);
  }

  function receive(message: Message): void {
    listenForSilence();
    switch (message.type) {
      case "hello":
        catchUpTo = message.ballSeq;
        showIfCaughtUp();
        return;
      case "reset":
        // Up to an hour of old balls would follow. The snapshot has the round in play, which is all that is shown.
        match = null;
        set({ status: "reconnecting" });
        open();
        return;
      case "ball":
        receiveBall(message);
        return;
      default:
        onEvent(message);
    }
  }

  function receiveBall(ball: BallMessage): void {
    if (match === null) return;
    const next = addBall(match, ball);
    if (next === "gap") {
      retry("reconnecting");
      return;
    }
    if (next === match) return;
    match = next;
    showIfCaughtUp();
  }

  function showIfCaughtUp(): void {
    if (match === null || match.lastSeq < catchUpTo) return;
    failures = 0;
    if (state.status === "live") {
      set({ match });
      return;
    }
    // On the first visit nothing was missed: the fan has only just arrived.
    const missed = state.status === "loading" || state.status === "failed" ? 0 : match.lastSeq - (state.match?.lastSeq ?? 0);
    set({ status: "live", match, caughtUp: missed });
    clearTimeout(caughtUpTimer);
    if (missed > 0) {
      caughtUpTimer = setTimeout(() => {
        set({ caughtUp: 0 });
      }, CAUGHT_UP_MS);
    }
  }

  open();

  return {
    get: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setOnline(online) {
      if (online === (state.status !== "offline")) return;
      if (state.status === "not_found") return;
      if (!online) {
        stop();
        showSaved();
        set({ status: "offline" });
        return;
      }
      failures = 0;
      set({ status: state.match === null ? "loading" : "reconnecting" });
      open();
    },
    close() {
      stop();
      clearTimeout(caughtUpTimer);
      listeners.clear();
    },
  };
}
