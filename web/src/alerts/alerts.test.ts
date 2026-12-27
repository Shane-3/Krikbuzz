import { beforeEach, describe, expect, it, vi } from "vitest";
import { createAlerts, type PushBrowser } from "./alerts.js";

let kept: Map<string, string>;
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
const browser = (change: Partial<PushBrowser> = {}): PushBrowser => ({
  ask: () => Promise.resolve("granted"),
  subscribe: vi.fn(() => Promise.resolve("https://push.example/1")),
  unsubscribe: vi.fn(() => Promise.resolve("https://push.example/1")),
  ...change,
});
const server = (round = 7) => vi.fn((path: string, options?: { body?: unknown }) => Promise.resolve(path === "/push/key" ? { key: "the-key" } : { round: (options?.body as { on: boolean }).on ? round : null }));

beforeEach(() => {
  kept = new Map();
});

describe("alerts for wickets (B3)", () => {
  it("are on for this match, also after a reload, and off again in the next one", async () => {
    const [call, phone] = [server(), browser()];
    const alerts = createAlerts("demo", call, phone, storage);
    await alerts.set(true);
    expect(phone.subscribe).toHaveBeenCalledWith("the-key");
    expect(call).toHaveBeenLastCalledWith("/matches/demo/push", { body: { endpoint: "https://push.example/1", on: true } });
    expect(alerts.get()).toEqual({ round: 7, busy: false, problem: null });
    expect(createAlerts("demo", call, phone, storage).get().round).toBe(7);
  });

  it("can be turned off, on the server and in the browser", async () => {
    const [call, phone] = [server(), browser()];
    const alerts = createAlerts("demo", call, phone, storage);
    await alerts.set(true);
    await alerts.set(false);
    expect(call).toHaveBeenLastCalledWith("/matches/demo/push", { body: { endpoint: "https://push.example/1", on: false } });
    expect(alerts.get().round).toBeNull();
    expect(createAlerts("demo", call, phone, storage).get().round).toBeNull();
  });

  it("say what to do if the fan or the browser says no, and ask the server nothing", async () => {
    const call = server();
    const alerts = createAlerts("demo", call, browser({ ask: () => Promise.resolve("denied") }), storage);
    await alerts.set(true);
    expect(alerts.get()).toEqual({ round: null, busy: false, problem: "Notifications are off for this page. Allow them in your browser." });
    expect(call).not.toHaveBeenCalled();
  });

  it("say that it did not work, and can be tried again", async () => {
    const subscribe = vi.fn<PushBrowser["subscribe"]>(() => Promise.resolve("https://push.example/1")).mockRejectedValueOnce(new Error("no push service"));
    const alerts = createAlerts("demo", server(), browser({ subscribe }), storage);
    await alerts.set(true);
    expect(alerts.get()).toEqual({ round: null, busy: false, problem: "This did not work. Try again." });
    await alerts.set(true);
    expect(alerts.get()).toEqual({ round: 7, busy: false, problem: null });
  });

  it("give up when the browser never answers, so that the switch can be used again", async () => {
    vi.useFakeTimers();
    const alerts = createAlerts("demo", server(), browser({ subscribe: () => new Promise(() => undefined) }), storage);
    const done = alerts.set(true);
    await vi.advanceTimersByTimeAsync(44_000);
    expect(alerts.get().busy).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    await done;
    vi.useRealTimers();
    expect(alerts.get()).toEqual({ round: null, busy: false, problem: "This did not work. Try again." });
  });

  it("do one thing at a time", async () => {
    const phone = browser();
    const alerts = createAlerts("demo", server(), phone, storage);
    const first = alerts.set(true);
    expect(alerts.get().busy).toBe(true);
    await alerts.set(true);
    await first;
    expect(phone.subscribe).toHaveBeenCalledTimes(1);
  });
});
