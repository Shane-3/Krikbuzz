import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appears, createAlerts, type PushBrowser } from "./alerts.js";

let kept: Map<string, string>;
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) };
const browser = (change: Partial<PushBrowser> = {}): PushBrowser => ({
  ask: () => Promise.resolve("granted"),
  subscribe: vi.fn(() => Promise.resolve("https://push.example/1")),
  unsubscribe: vi.fn(() => Promise.resolve("https://push.example/1")),
  tryOut: vi.fn(() => Promise.resolve(true)),
  ...change,
});
const server = () =>
  vi.fn((path: string, options?: { body?: unknown }) => {
    const on = (options?.body as { on: boolean } | undefined)?.on === true;
    return Promise.resolve(path === "/push/key" ? { key: "the-key" } : { round: on ? 7 : null, seconds: on ? 7_200 : 0 });
  });
const HOUR = 3_600_000;
const NOTE = "You should see a first notification now. If not, allow your browser in the notification settings of this device.";

beforeEach(() => {
  kept = new Map();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("alerts for wickets (B3)", () => {
  it("are on for two hours, also after a reload", async () => {
    const [call, phone] = [server(), browser()];
    const alerts = createAlerts("demo", call, phone, storage);
    await alerts.set(true);
    expect(phone.subscribe).toHaveBeenCalledWith("the-key");
    expect(call).toHaveBeenLastCalledWith("/matches/demo/push", { body: { endpoint: "https://push.example/1", on: true } });
    expect(alerts.get()).toEqual({ on: true, busy: false, problem: null, note: NOTE });
    await vi.advanceTimersByTimeAsync(HOUR);
    const later = createAlerts("demo", call, phone, storage);
    expect(later.get().on).toBe(true);
    await vi.advanceTimersByTimeAsync(HOUR);
    // Both the page that stayed open and the one that was loaded later.
    expect([alerts.get().on, later.get().on]).toEqual([false, false]);
    expect(createAlerts("demo", call, phone, storage).get().on).toBe(false);
  });

  it("are off after what an older version of the page kept, which was the number of a match", () => {
    kept.set("krikbuzz.alerts.demo", "445");
    expect(createAlerts("demo", server(), browser(), storage).get().on).toBe(false);
  });

  it("show a first notification at once, and say it if the device hides that", async () => {
    const phone = browser({ tryOut: vi.fn(() => Promise.resolve(false)) });
    const alerts = createAlerts("demo", server(), phone, storage);
    await alerts.set(true);
    expect(phone.tryOut).toHaveBeenCalledTimes(1);
    expect(alerts.get()).toEqual({ on: true, busy: false, problem: "This device seems to hide the notifications of your browser. Allow them in the settings of the device.", note: null });
  });

  it.each([
    ["at once, and is closed by the fan", (ms: number) => ms < 300, true],
    ["late, on a slow device", (ms: number) => ms > 2_500, true],
    ["never, because the device hides it", () => false, false],
  ])("know whether a notification appears: %s", async (_when, isThere, expected) => {
    const start = Date.now();
    const answer = appears(() => Promise.resolve(isThere(Date.now() - start)));
    await vi.advanceTimersByTimeAsync(3_500);
    expect(await answer).toBe(expected);
  });

  it("stay on if the first notification cannot be tried", async () => {
    const alerts = createAlerts("demo", server(), browser({ tryOut: () => Promise.reject(new Error("no")) }), storage);
    await alerts.set(true);
    expect(alerts.get()).toEqual({ on: true, busy: false, problem: null, note: NOTE });
  });

  it("can be turned off, on the server and in the browser, without a notification", async () => {
    const [call, phone] = [server(), browser()];
    const alerts = createAlerts("demo", call, phone, storage);
    await alerts.set(true);
    await alerts.set(false);
    expect(call).toHaveBeenLastCalledWith("/matches/demo/push", { body: { endpoint: "https://push.example/1", on: false } });
    expect(alerts.get()).toEqual({ on: false, busy: false, problem: null, note: null });
    expect(phone.tryOut).toHaveBeenCalledTimes(1);
    expect(createAlerts("demo", call, phone, storage).get().on).toBe(false);
  });

  it("say what to do if the fan or the browser says no, and ask the server nothing", async () => {
    const call = server();
    const alerts = createAlerts("demo", call, browser({ ask: () => Promise.resolve("denied") }), storage);
    await alerts.set(true);
    expect(alerts.get()).toEqual({ on: false, busy: false, problem: "Notifications are off for this page. Allow them in your browser.", note: null });
    expect(call).not.toHaveBeenCalled();
  });

  it("say that it did not work, and can be tried again", async () => {
    const subscribe = vi.fn<PushBrowser["subscribe"]>(() => Promise.resolve("https://push.example/1")).mockRejectedValueOnce(new Error("no push service"));
    const alerts = createAlerts("demo", server(), browser({ subscribe }), storage);
    await alerts.set(true);
    expect(alerts.get()).toMatchObject({ on: false, busy: false, problem: "This did not work. Try again." });
    await alerts.set(true);
    expect(alerts.get()).toMatchObject({ on: true, busy: false, problem: null });
  });

  it("give up when the browser never answers, so that the switch can be used again", async () => {
    const alerts = createAlerts("demo", server(), browser({ subscribe: () => new Promise(() => undefined) }), storage);
    const done = alerts.set(true);
    await vi.advanceTimersByTimeAsync(44_000);
    expect(alerts.get().busy).toBe(true);
    await vi.advanceTimersByTimeAsync(1_000);
    await done;
    expect(alerts.get()).toMatchObject({ on: false, busy: false, problem: "This did not work. Try again." });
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
