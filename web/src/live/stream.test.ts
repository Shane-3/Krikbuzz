import type { BallMessage, MatchEvent, MatchSnapshot } from "@krikbuzz/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createStream, type Connection, type Stream } from "./stream.js";
import { fromSnapshot, type LiveMatch } from "./match.js";
import { bowler, snapshotOf } from "./test-balls.js";

/** One connection the stream opened, with the server's side of it in the test's hands. */
interface Line {
  since: number;
  open: boolean;
  send(message: unknown): void;
  drop(code?: number): void;
}

let lines: Line[];
let snapshots: (() => Promise<MatchSnapshot>)[];
let asked: number;
let events: MatchEvent[];
let drawn: number;
let stream: Stream;
/** The match kept on the phone, if any. */
let saved: LiveMatch | null;

const line = () => {
  const last = lines.at(-1);
  if (last === undefined) throw new Error("nothing is connected");
  return last;
};
const hello = (ballSeq: number) => ({ type: "hello", matchId: "demo", ballSeq });
const settle = () => vi.advanceTimersByTimeAsync(0);

function start(...answers: (MatchSnapshot | Error)[]): void {
  snapshots = answers.map((answer) => () => (answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer)));
  stream = createStream({
    fetchSnapshot: () => {
      const next = snapshots[Math.min(asked++, snapshots.length - 1)];
      return next === undefined ? Promise.reject(new Error("no answer")) : next();
    },
    connect: (since, handlers): Connection => {
      const mine: Line = {
        since,
        open: true,
        send: (message) => {
          if (mine.open) handlers.onMessage(JSON.stringify(message));
        },
        drop: (code = 1006) => {
          mine.open = false;
          handlers.onClose(code);
        },
      };
      lines.push(mine);
      return { close: () => (mine.open = false) };
    },
    onEvent: (event) => events.push(event),
    loadSaved: () => saved,
  });
  stream.subscribe(() => drawn++);
}

let bowl: ReturnType<typeof bowler>;
let opening: BallMessage[];

beforeEach(() => {
  vi.useFakeTimers();
  [lines, events, asked, drawn] = [[], [], 0, 0];
  saved = null;
  bowl = bowler();
  opening = [bowl(1), bowl(0), bowl(4)];
});
afterEach(() => {
  stream.close();
  vi.useRealTimers();
});

/** Loaded, connected and up to date at ball 3. */
async function goLive(): Promise<void> {
  start(snapshotOf(opening));
  await settle();
  line().send(hello(3));
}

describe("the live stream", () => {
  it("loads the match, then joins after its last ball", async () => {
    start(snapshotOf(opening));
    expect(stream.get()).toMatchObject({ status: "loading", match: null });
    await settle();
    expect([lines.length, line().since, stream.get().status, stream.get().match?.current.state.runs]).toEqual([1, 3, "loading", 5]);
    line().send(hello(3));
    expect(stream.get()).toMatchObject({ status: "live", caughtUp: 0 });
  });

  it("adds each ball, and hands on what is not a ball", async () => {
    await goLive();
    line().send(bowl(6));
    line().send({ type: "leaderboard", matchId: "demo", ballSeq: 4, leaderboard: [] });
    expect(stream.get().match?.current.state.runs).toBe(11);
    expect(events).toMatchObject([{ type: "leaderboard" }]);
  });

  it("keeps the score while it reconnects, asks only for what it missed, and draws that once (M3.2)", async () => {
    await goLive();
    line().drop();
    expect(stream.get()).toMatchObject({ status: "reconnecting", match: { lastSeq: 3 } });
    await vi.advanceTimersByTimeAsync(8000);
    expect([lines.length, line().since]).toEqual([2, 3]);

    drawn = 0;
    line().send(hello(5));
    line().send(bowl(1));
    expect(drawn).toBe(0);
    line().send(bowl(1));
    expect(drawn).toBe(1);
    expect(stream.get()).toMatchObject({ status: "live", caughtUp: 2, match: { lastSeq: 5 } });
    await vi.advanceTimersByTimeAsync(4000);
    expect(stream.get().caughtUp).toBe(0);
  });

  it("waits longer after each failure, up to 8 s, and starts again after a success", async () => {
    await goLive();
    vi.spyOn(Math, "random").mockReturnValue(1);
    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      line().drop();
      const [count, from] = [lines.length, Date.now()];
      while (lines.length === count) await vi.advanceTimersByTimeAsync(10);
      waits.push(Date.now() - from);
    }
    expect(waits).toEqual([1000, 2000, 4000, 8000, 8000, 8000]);
    line().send(hello(3));
    line().drop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(lines).toHaveLength(8);
    vi.mocked(Math.random).mockRestore();
  });

  it("spreads the waits, so that fans who dropped together do not all come back together", async () => {
    await goLive();
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    line().drop();
    await vi.advanceTimersByTimeAsync(499);
    expect(lines).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(lines).toHaveLength(2);
    random.mockRestore();
  });

  it("connects again from the last good ball at a gap", async () => {
    await goLive();
    bowl(1); // never arrives
    const first = line();
    first.send(bowl(2));
    await vi.advanceTimersByTimeAsync(1000);
    expect([first.open, lines.length, line().since, stream.get().match?.lastSeq]).toEqual([false, 2, 3, 3]);
  });

  it("loads the match again when the server says that its balls do not carry on", async () => {
    await goLive();
    const later = bowler(900, 9);
    snapshots = [() => Promise.resolve(snapshotOf([later(2)]))];
    line().send({ type: "reset", matchId: "demo" });
    await settle();
    expect([line().since, stream.get().match?.round]).toEqual([900, 9]);
  });

  it("does not trust a connection that is silent for 10 s, because a phone is not told when it dies", async () => {
    await goLive();
    await vi.advanceTimersByTimeAsync(9000);
    line().send(bowl(0));
    await vi.advanceTimersByTimeAsync(9900);
    expect(lines).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1100);
    expect([lines[0]?.open, lines.length]).toEqual([false, 2]);
  });

  it("says that the phone is offline, tries nothing then, and connects at once when it is back", async () => {
    await goLive();
    stream.setOnline(false);
    expect(stream.get()).toMatchObject({ status: "offline", match: { lastSeq: 3 } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lines).toHaveLength(1);
    stream.setOnline(true);
    expect([lines.length, line().since, stream.get().status]).toEqual([2, 3, "reconnecting"]);
  });

  it("forgets a planned attempt when the phone goes offline", async () => {
    await goLive();
    line().drop();
    stream.setOnline(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect([lines.length, stream.get().status]).toEqual([1, "offline"]);
  });

  it("shows the match kept on the phone if it is opened offline, and the live one when it is back (B1)", async () => {
    saved = fromSnapshot(snapshotOf(opening.slice(0, 2)));
    start(snapshotOf(opening));
    stream.setOnline(false);
    expect(stream.get()).toMatchObject({ status: "offline", match: { lastSeq: 2 } });
    stream.setOnline(true);
    expect(stream.get()).toMatchObject({ status: "reconnecting", match: { lastSeq: 2 } });
    await settle();
    line().send(hello(3));
    // Loaded again in full, so nothing was caught up ball by ball.
    expect([line().since, stream.get().status, stream.get().match?.lastSeq, stream.get().caughtUp]).toEqual([3, "live", 3, 0]);
  });

  it("shows the match kept on the phone while the server does not answer, but never before it was asked (B1)", async () => {
    saved = fromSnapshot(snapshotOf(opening.slice(0, 2)));
    start(new Error("down"), snapshotOf(opening));
    expect(stream.get()).toMatchObject({ status: "loading", match: null });
    await settle();
    expect(stream.get()).toMatchObject({ status: "reconnecting", match: { lastSeq: 2 } });
  });

  it("ignores a match that finishes loading after the page has gone", async () => {
    start(snapshotOf(opening));
    stream.close();
    await settle();
    expect([lines.length, stream.get().match]).toEqual([0, null]);
  });

  it("says that loading failed, and keeps trying", async () => {
    start(new Error("down"), snapshotOf(opening));
    await settle();
    expect(stream.get().status).toBe("failed");
    await vi.advanceTimersByTimeAsync(1000);
    line().send(hello(3));
    expect(stream.get().status).toBe("live");
  });

  it("stops when there is no such match", async () => {
    await goLive();
    line().drop(4404);
    expect(stream.get().status).toBe("not_found");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lines).toHaveLength(1);
  });

  it("does nothing more once it is closed", async () => {
    await goLive();
    stream.close();
    expect(line().open).toBe(false);
    line().drop();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(lines).toHaveLength(1);
  });
});
