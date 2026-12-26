import { ballNumber, type BallMessage, type ChatMessage } from "@krikbuzz/shared";
import { ApiError } from "../api.js";
import { createStore, type Store } from "../store.js";

/** A page can stay open for days, so the oldest messages are let go. */
const KEPT = 200;

export interface ChatState {
  /** Newest first, like the balls. */
  messages: readonly ChatMessage[];
  status: "loading" | "ready" | "failed";
  sending: boolean;
  /** Why the last message was not sent, in words for the fan. */
  problem: string | null;
  /** Seconds until this fan can send again. */
  waitS: number;
}

export interface Chat extends Store<ChatState> {
  load: () => Promise<void>;
  receive: (message: ChatMessage) => void;
  /** True once the message is stored, so the box can be emptied. */
  send: (text: string) => Promise<boolean>;
}

export function createChat(matchId: string, call: (path: string, body?: unknown) => Promise<unknown>): Chat {
  const store = createStore<ChatState>({ messages: [], status: "loading", sending: false, problem: null, waitS: 0 });
  const path = `/matches/${matchId}/chat`;
  const change = (part: Partial<ChatState>) => {
    store.set({ ...store.get(), ...part });
  };

  /** A message can come twice, as the answer and live, and two sent together can arrive in the other order. */
  function withMore(more: readonly ChatMessage[]): ChatMessage[] {
    const byId = new Map([...store.get().messages, ...more].map((message) => [message.id, message]));
    return [...byId.values()].sort((a, b) => b.id - a.id).slice(0, KEPT);
  }

  function countDown(waitS: number): void {
    change({ waitS, problem: waitS === 0 ? null : `You can send again in ${String(waitS)} second${waitS === 1 ? "" : "s"}.` });
    if (waitS > 0) setTimeout(countDown, 1000, waitS - 1);
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    async load() {
      try {
        const { messages } = (await call(path)) as { messages: ChatMessage[] };
        change({ messages: withMore(messages), status: "ready" });
      } catch {
        if (store.get().status !== "ready") change({ status: "failed" });
      }
    },
    receive(message) {
      change({ messages: withMore([message]) });
    },
    async send(text) {
      const { sending, waitS } = store.get();
      if (sending || waitS > 0) return false;
      change({ sending: true, problem: null });
      try {
        const { message } = (await call(path, { text })) as { message: ChatMessage };
        change({ messages: withMore([message]), sending: false });
        return true;
      } catch (error) {
        change({ sending: false, problem: error instanceof ApiError ? error.message : "This was not sent. Try again." });
        if (error instanceof ApiError && error.retryAfterS !== null) countDown(error.retryAfterS);
        return false;
      }
    },
  };
}

export interface WhenSent {
  part: "now" | "First innings" | "Before this match";
  /** As scorers number it, such as "12.3". */
  ball: string | null;
}

/** Where the match was when a message was sent. Both times come from the server, so no two clocks are compared. */
export function whenSent({ ts }: ChatMessage, balls: readonly BallMessage[]): WhenSent {
  // Both are ISO times in UTC of the same length, so they sort as text.
  const ball = balls.findLast((one) => one.ts <= ts);
  if (ball === undefined) return { part: "Before this match", ball: null };
  return { part: ball.innings === balls.at(-1)?.innings ? "now" : "First innings", ball: ballNumber(ball) };
}
