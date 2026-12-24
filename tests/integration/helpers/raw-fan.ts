import { randomBytes } from "node:crypto";
import net from "node:net";

export interface RawFan {
  /** The HTTP status of the handshake: 101 if the connection was accepted. */
  status: number;
  /** Bytes received after the handshake. */
  received(): number;
  closed(): boolean;
  /** Stops and starts reading, as a phone with no signal does. The connection stays open. */
  pause(): void;
  resume(): void;
  close(): void;
}

/**
 * A client that does only the WebSocket handshake. It never answers a ping and can stop reading,
 * which a proper client library does not allow.
 */
export async function connectRaw(url: string, headers: Record<string, string> = {}): Promise<RawFan> {
  const { hostname, port } = new URL(url);
  const socket = net.connect(Number(port), hostname);
  let bytes = 0;
  let closed = false;
  socket.on("close", () => {
    closed = true;
  });
  socket.on("error", () => undefined);
  const lines = {
    Host: hostname,
    Connection: "Upgrade",
    Upgrade: "websocket",
    "Sec-WebSocket-Version": "13",
    "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
    ...headers,
  };
  socket.write(
    `GET /ws?matchId=demo&since=0 HTTP/1.1\r\n${Object.entries(lines)
      .map(([name, value]) => `${name}: ${value}\r\n`)
      .join("")}\r\n`,
  );
  const first = await new Promise<Buffer>((resolve) => socket.once("data", resolve));
  socket.on("data", (data) => {
    bytes += data.length;
  });
  return {
    status: Number(first.toString("latin1").split(" ")[1]),
    received: () => bytes,
    closed: () => closed,
    pause: () => {
      socket.pause();
    },
    resume: () => {
      socket.resume();
    },
    close: () => {
      socket.destroy();
    },
  };
}
