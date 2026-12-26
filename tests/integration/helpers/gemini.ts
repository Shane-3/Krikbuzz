import { createServer, type IncomingHttpHeaders, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface GeminiCall {
  url: string;
  headers: IncomingHttpHeaders;
  body: { model: string; input: string; questions: Record<string, { type: string; instructions: string; criteria: Record<string, string> }>; system_instruction?: string; store?: boolean };
}

export interface FakeGemini {
  url: string;
  calls: GeminiCall[];
  /** How it answers from now on. */
  reply: (call: GeminiCall, res: ServerResponse) => void;
  close(): Promise<void>;
}

/** Answers like the Decisions API: each question gets its probability in `scores`, or 0.01. */
export function scoring(scores: Record<string, number> = {}): FakeGemini["reply"] {
  return ({ body }, res) => {
    const answers = Object.keys(body.questions).map((key) => [key, { type: "noul", noul: scores[key] ?? 0.01, confidence: 0.9 }]);
    res.setHeader("content-type", "application/json").end(JSON.stringify({ answers: Object.fromEntries(answers) as unknown, usage: {} }));
  };
}

/** Answers like the Decisions API when it has to choose: `picks` holds the choice for each question, and `sure` how sure it is. */
export function choosing(picks: Record<string, string>, sure = 0.97): FakeGemini["reply"] {
  return ({ body }, res) => {
    const answers = Object.keys(body.questions).map((key) => [key, { type: "choice", choice: picks[key] ?? "unsupported", probabilities: {}, confidence: sure }]);
    res.setHeader("content-type", "application/json").end(JSON.stringify({ answers: Object.fromEntries(answers) as unknown, usage: {} }));
  };
}

/** Answers like the Interactions API, with one written text. */
export function writing(text: string | ((input: string) => string), status = "completed"): FakeGemini["reply"] {
  return ({ body }, res) => {
    const written = typeof text === "string" ? text : text(body.input);
    const steps = [{ type: "thought", signature: "x" }, { type: "model_output", content: [{ type: "text", text: written }] }];
    res.setHeader("content-type", "application/json").end(JSON.stringify({ status, steps, usage: {} }));
  };
}

/** A server in place of Google, so tests cover real requests, slow answers and broken ones, and need no key. */
export async function startFakeGemini(): Promise<FakeGemini> {
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (chunk: Buffer) => (text += chunk.toString()));
    req.on("end", () => {
      const call = { url: req.url ?? "", headers: req.headers, body: JSON.parse(text) as GeminiCall["body"] };
      fake.calls.push(call);
      fake.reply(call, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const fake: FakeGemini = {
    url: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    calls: [],
    reply: scoring(),
    close: () =>
      new Promise((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
  return fake;
}
