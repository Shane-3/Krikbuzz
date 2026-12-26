import type { CommentaryMessage } from "@krikbuzz/shared";
import { expect, it, vi } from "vitest";
import { createCommentary } from "./commentary.js";

const line = (ballSeq: number, source: CommentaryMessage["source"] = "bank"): CommentaryMessage => ({ type: "commentary", matchId: "demo", ballSeq, text: `line ${String(ballSeq)}`, source });
const never = () => Promise.reject(new Error("no call expected"));

it("keeps the lines that come live and the ones that are loaded, by the seq of their ball", async () => {
  const call = vi.fn(() => Promise.resolve({ commentary: [line(1), line(2)] }));
  const commentary = createCommentary("demo", call);
  commentary.receive(line(3, "live"));
  await commentary.load();
  expect(call).toHaveBeenCalledWith("/matches/demo/commentary");
  expect([...commentary.get().keys()].sort()).toEqual([1, 2, 3]);
  expect(commentary.get().get(3)).toEqual({ text: "line 3", ai: true });
  expect(commentary.get().get(1)).toEqual({ text: "line 1", ai: false });
});

it("leaves out a template line, because the row already says the same", () => {
  const commentary = createCommentary("demo", never);
  commentary.receive(line(1, "template"));
  expect(commentary.get().size).toBe(0);
});

it("keeps what it has when loading fails", async () => {
  const commentary = createCommentary("demo", never);
  commentary.receive(line(1));
  await commentary.load();
  expect(commentary.get().size).toBe(1);
});

it("does not grow without end while a page stays open", () => {
  const commentary = createCommentary("demo", never);
  for (let seq = 1; seq <= 1_000; seq++) commentary.receive(line(seq));
  expect(commentary.get().size).toBe(400);
  expect(commentary.get().has(1_000)).toBe(true);
});
