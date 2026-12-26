import type { SummaryMessage } from "@krikbuzz/shared";
import { expect, it, vi } from "vitest";
import { createSummaries } from "./summaries.js";

const summary = (round: number, innings: 1 | 2): SummaryMessage => ({ type: "summary", matchId: "demo", ballSeq: round * 200 + innings, round, innings, summary: "s", highlights: ["a", "b", "c"], source: "template" });
const never = () => Promise.reject(new Error("no call expected"));

it("keeps each innings once, whether it was loaded or came live", async () => {
  const call = vi.fn(() => Promise.resolve({ summaries: [summary(6, 1), summary(6, 2), summary(7, 1)] }));
  const summaries = createSummaries("demo", call);
  summaries.receive(summary(7, 1));
  await summaries.load();
  expect(call).toHaveBeenCalledWith("/matches/demo/summaries");
  expect(summaries.get()).toEqual([summary(6, 1), summary(6, 2), summary(7, 1)]);
});

it("keeps what it has when loading fails", async () => {
  const summaries = createSummaries("demo", never);
  summaries.receive(summary(7, 1));
  await summaries.load();
  expect(summaries.get()).toHaveLength(1);
});

it("lets go of older matches while a page stays open", () => {
  const summaries = createSummaries("demo", never);
  for (let round = 1; round <= 50; round++) for (const innings of [1, 2] as const) summaries.receive(summary(round, innings));
  expect(summaries.get()).toEqual([summary(49, 1), summary(49, 2), summary(50, 1), summary(50, 2)]);
});
