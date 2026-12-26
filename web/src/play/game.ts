import type { Bucket, LeaderboardEntry, LeaderboardMessage, Prediction } from "@krikbuzz/shared";
import { ApiError } from "../api.js";
import { createStore, type Store } from "../store.js";

export interface PickRequest {
  innings: 1 | 2;
  over: number;
  bucket: Bucket;
}

export interface GameState {
  /** This fan's picks. Those of an earlier round can still be among them. */
  picks: readonly Prediction[];
  /** The points table, or null until it has loaded. */
  table: readonly LeaderboardEntry[] | null;
  tableFailed: boolean;
  sending: boolean;
  /** Why the last pick was not taken, in words for the fan. */
  problem: string | null;
}

export interface Game extends Store<GameState> {
  loadTable: () => Promise<void>;
  loadPicks: () => Promise<void>;
  /** For signing out. */
  forgetPicks: () => void;
  place: (pick: PickRequest) => Promise<void>;
  receive: (message: LeaderboardMessage) => void;
}

type Call = (path: string, body?: unknown) => Promise<unknown>;

export function createGame(matchId: string, call: Call): Game {
  const store = createStore<GameState>({ picks: [], table: null, tableFailed: false, sending: false, problem: null });
  const change = (part: Partial<GameState>) => {
    store.set({ ...store.get(), ...part });
  };
  // Answers that belong to an earlier fan, or are older than a live message, are dropped.
  let fan = 0;
  let tables = 0;

  async function loadPicks(): Promise<void> {
    const mine = fan;
    const answer = (await call(`/matches/${matchId}/predictions/me`).catch(() => null)) as { predictions: Prediction[] } | null;
    // Without an answer the wall shows what it had. It is asked again after the next reconnect.
    if (answer === null || mine !== fan) return;
    const known = new Set(answer.predictions.map(({ id }) => id));
    // One stored while this was on its way may not be in the answer yet.
    change({ picks: [...answer.predictions, ...store.get().picks.filter(({ id }) => !known.has(id))].sort((a, b) => a.id - b.id) });
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    async loadTable() {
      const mine = tables;
      try {
        const { leaderboard } = (await call(`/matches/${matchId}/leaderboard`)) as { leaderboard: LeaderboardEntry[] };
        if (mine === tables) change({ table: leaderboard, tableFailed: false });
      } catch {
        if (mine === tables) change({ tableFailed: true });
      }
    },
    loadPicks,
    forgetPicks() {
      fan++;
      change({ picks: [], problem: null, sending: false });
    },
    async place(pick) {
      if (store.get().sending) return;
      const mine = fan;
      change({ sending: true, problem: null });
      try {
        const { prediction } = (await call(`/matches/${matchId}/predictions`, pick)) as { prediction: Prediction };
        if (mine === fan) change({ picks: [...store.get().picks, prediction], sending: false });
      } catch (error) {
        if (mine !== fan) return;
        change({ sending: false, problem: error instanceof ApiError ? error.message : "Your pick was not taken. Try again." });
        if (error instanceof ApiError && error.code === "already_predicted") await loadPicks();
      }
    },
    receive({ leaderboard }) {
      tables++;
      change({ table: leaderboard, tableFailed: false, problem: null });
    },
  };
}
