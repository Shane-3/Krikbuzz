import type { BallMessage, HelloMessage, ResetMessage } from "@krikbuzz/shared";
import { waitFor } from "./wait.js";

type Message = BallMessage | HelloMessage | ResetMessage;

export interface Fan {
  messages: Message[];
  /** The balls received, in the order they arrived. */
  balls(): BallMessage[];
  /** Set once the connection has closed, by either side. */
  closeCode(): number | null;
  send(text: string): void;
  close(): Promise<void>;
}

/** A client on Node's built-in WebSocket, which follows the browser's, so nothing depends on the server's library. */
export function connectFan(url: string, query: string): Fan {
  const socket = new WebSocket(`${url.replace("http", "ws")}/ws${query}`);
  const messages: Message[] = [];
  let code: number | null = null;
  socket.addEventListener("message", (event) => messages.push(JSON.parse(String(event.data)) as Message));
  socket.addEventListener("close", (event) => {
    code = event.code;
  });
  return {
    messages,
    balls: () => messages.filter((m) => m.type === "ball"),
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
