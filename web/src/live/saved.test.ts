import { beforeEach, describe, expect, it, vi } from "vitest";
import { fromSnapshot } from "./match.js";
import { createSaved } from "./saved.js";
import { bowler, snapshotOf } from "./test-balls.js";

let kept: Map<string, string>;
let writes: number;
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => {
    writes++;
    kept.set(key, value);
  },
};
const bowl = bowler();
const balls = [bowl(4), bowl("W"), bowl("wd"), bowl(1)];
const match = (count: number) => fromSnapshot({ ...snapshotOf(balls.slice(0, count)), lastResult: "Match tied" });

beforeEach(() => {
  [kept, writes] = [new Map<string, string>(), 0];
  vi.useFakeTimers();
  return () => vi.useRealTimers();
});

describe("the match kept on the phone (B1)", () => {
  it("comes back exactly as it was", () => {
    createSaved("demo", storage).keep(match(4));
    expect(createSaved("demo", storage).load()).toEqual(match(4));
  });

  it("is written at most every 10 s, and at once when the page is left", () => {
    const saved = createSaved("demo", storage);
    saved.keep(match(1));
    saved.keep(match(2));
    expect(writes).toBe(1);
    saved.flush();
    expect([writes, saved.load()?.lastSeq]).toEqual([2, 2]);
    saved.flush();
    expect(writes).toBe(2);
    vi.advanceTimersByTime(10_000);
    saved.keep(match(3));
    expect([writes, saved.load()?.lastSeq]).toEqual([3, 3]);
  });

  it("is not there if nothing was kept, if it cannot be read, or if storage is blocked", () => {
    expect(createSaved("demo", storage).load()).toBeNull();
    for (const text of ["{", "{}", "null", '{"match":{},"balls":[{"seq":1}]}']) {
      kept.set("krikbuzz.match.demo", text);
      expect(createSaved("demo", storage).load()).toBeNull();
    }
    const blocked = () => {
      throw new Error("blocked");
    };
    const saved = createSaved("demo", { getItem: blocked, setItem: blocked });
    saved.keep(match(1));
    expect(saved.load()).toBeNull();
  });
});
