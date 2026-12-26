import type { BallMessage, HelloMessage, MatchEvent, ResetMessage } from "@krikbuzz/shared";
import { waitFor } from "./wait.js";

type Message = BallMessage | HelloMessage | ResetMessage | MatchEvent;

export interface Fan {
  messages: Message[];
  /** The balls received, in the order they arrived. */
  balls(): BallMessage[];
  /** For each ball, how long after its `ts` it arrived. */
  arrivals(): { seq: number; delayMs: number }[];
  /** The commentary received: the ball it is about, and when it arrived. */
  lines(): { ballSeq: number; at: number }[];
  /** Set once the connection has closed, by either side. */
  closeCode(): number | null;
  send(text: string): void;
  close(): Promise<void>;
}

/** A client on Node's built-in WebSocket, which follows the browser's, so nothing depends on the server's library. */
export function connectFan(url: string, query: string): Fan {
  const socket = new WebSocket(`${url.replace("http", "ws")}/ws${query}`);
  const messages: Message[] = [];
  const arrivals: { seq: number; delayMs: number }[] = [];
  const lines: { ballSeq: number; at: number }[] = [];
  let code: number | null = null;
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data)) as Message;
    messages.push(message);
    if (message.type === "ball") arrivals.push({ seq: message.seq, delayMs: Date.now() - Date.parse(message.ts) });
    if (message.type === "commentary") lines.push({ ballSeq: message.ballSeq, at: Date.now() });
  });
  socket.addEventListener("close", (event) => {
    code = event.code;
  });
  return {
    messages,
    balls: () => messages.filter((m) => m.type === "ball"),
    arrivals: () => arrivals,
    lines: () => lines,
    closeCode: () => code,
    send: (text) => {
      socket.send(text);
    },
    async close() {
      socket.close();
      await waitFor("the connection to close", () => code !== null);
    },
  };
}
