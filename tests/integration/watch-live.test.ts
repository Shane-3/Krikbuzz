import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { faultOf } from "../load/watch-live.js";

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
});

interface Site {
  health?: number;
  page?: number;
  /** The latest ball at each question. The last one stays. */
  seqs?: number[];
}

/** A site in place of the live one, with only what the watch asks for. */
async function site({ health = 200, page = 200, seqs = [5, 6] }: Site): Promise<string> {
  const left = [...seqs];
  server = createServer((req, res) => {
    const json = (status: number, body: unknown) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    if (req.url === "/api/health") json(health, { status: "ok" });
    else if (req.url === "/api/matches") json(200, { matches: [{ id: "demo", lastSeq: left.length > 1 ? left.shift() : left[0] }] });
    else res.writeHead(page).end("<!doctype html>");
  });
  await new Promise<void>((resolve) => server?.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
}

describe("the watch on the live link", () => {
  it("finds nothing wrong while balls are bowled", async () => {
    expect(await faultOf(await site({}), 10)).toBeNull();
  });

  it.each([
    ["the app says it is not well", { health: 503 }, "/api/health answered 503"],
    ["the page is missing", { page: 404 }, "/ answered 404"],
    ["the match stands still, although the app answers", { seqs: [5] }, "no ball in 10 ms: the match stands at ball 5"],
  ] satisfies [string, Site, string][])("reports it if %s", async (_what, wrong, fault) => {
    expect(await faultOf(await site(wrong), 10)).toBe(fault);
  });

  it("reports it if nothing answers at all", async () => {
    expect(await faultOf("http://127.0.0.1:1", 10)).toMatch(/^\/api\/health did not answer/);
  });
});
