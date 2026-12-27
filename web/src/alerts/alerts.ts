import { ApiError, type CallApi } from "../api.js";
import type { KeptStorage } from "../live/saved.js";
import { createStore, type Store } from "../store.js";

export interface AlertsState {
  on: boolean;
  busy: boolean;
  /** What went wrong, in words for the fan. */
  problem: string | null;
  /** What to expect, once they are on. */
  note: string | null;
}

export interface Alerts extends Store<AlertsState> {
  set: (on: boolean) => Promise<void>;
}

/** The first time, a browser may need many seconds to reach its push service. */
const LIMIT_MS = 45_000;
/** By then a device has shown a notification or dropped it. It takes about 0.2 s on a fast computer. */
const SHOWN_WITHIN_MS = 3_000;
const LOOK_EVERY_MS = 100;

/** The parts of the browser that alerts need. Both give the address of this phone. */
export interface PushBrowser {
  ask: () => Promise<NotificationPermission>;
  subscribe: (key: string) => Promise<string>;
  unsubscribe: () => Promise<string | null>;
  /** Shows a first notification. False if the device hid it, although the browser may show them. */
  tryOut: () => Promise<boolean>;
}

const NOTE = "You should see a first notification now. If not, allow your browser in the notification settings of this device.";
const HIDDEN = "This device seems to hide the notifications of your browser. Allow them in the settings of the device.";

/** A notification for each wicket, for as long as the server says (B3). */
export function createAlerts(matchId: string, call: CallApi, browser: PushBrowser, storage: KeptStorage): Alerts {
  const key = `krikbuzz.alerts.${matchId}`;
  const store = createStore<AlertsState>({ on: false, busy: false, problem: null, note: null });
  let ending: ReturnType<typeof setTimeout> | undefined;
  goOnUntil(read());

  /** When they end, by the clock of this phone. */
  function read(): number {
    try {
      return Number(storage.getItem(key));
    } catch {
      return 0;
    }
  }

  function keep(until: number): void {
    try {
      storage.setItem(key, String(until));
    } catch {
      // Storage is blocked. The switch is then off after a reload, and the server ends the alerts in time.
    }
  }

  function goOnUntil(until: number): void {
    clearTimeout(ending);
    const left = until - Date.now();
    store.set({ ...store.get(), on: left > 0 });
    if (left <= 0) return;
    ending = setTimeout(() => {
      store.set({ ...store.get(), on: false, note: null });
    }, left);
  }

  async function turn(on: boolean): Promise<Partial<AlertsState>> {
    if (on && (await browser.ask()) !== "granted") return { problem: "Notifications are off for this page. Allow them in your browser." };
    const endpoint = await inTime(on ? call("/push/key").then((answer) => browser.subscribe((answer as { key: string }).key)) : browser.unsubscribe());
    const { seconds } = endpoint === null ? { seconds: 0 } : ((await call(`/matches/${matchId}/push`, { body: { endpoint, on } })) as { seconds: number });
    const until = Date.now() + seconds * 1_000;
    keep(until);
    goOnUntil(until);
    if (!on) return {};
    // If this cannot be tried, the wickets may still come.
    const shown = await browser.tryOut().catch(() => true);
    return shown ? { note: NOTE } : { problem: HIDDEN };
  }

  /** A fan may take a minute to answer the browser's own question, so the time starts after it. */
  function inTime<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        reject(new Error("the browser did not answer"));
      }, LIMIT_MS);
    });
    return Promise.race([work, limit]).finally(() => {
      clearTimeout(timer);
    });
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    async set(on) {
      if (store.get().busy) return;
      store.set({ ...store.get(), busy: true, problem: null, note: null });
      const result = await turn(on).catch((error: unknown) => ({ problem: error instanceof ApiError ? error.message : "This did not work. Try again." }));
      store.set({ ...store.get(), busy: false, ...result });
    },
  };
}

/** Whether it is there at any moment of the first seconds. One look at the end would miss one that the fan has already closed. */
export async function appears(isThere: () => Promise<boolean>): Promise<boolean> {
  for (let waited = 0; waited <= SHOWN_WITHIN_MS; waited += LOOK_EVERY_MS) {
    if (await isThere()) return true;
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
  }
  return false;
}

/** Null where a page cannot get push messages, such as Safari on an iPhone before the page is on its home screen. */
export function pushBrowser(): PushBrowser | null {
  if (!("serviceWorker" in navigator) || !("PushManager" in globalThis) || !("Notification" in globalThis)) return null;
  const worker = async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration === undefined) throw new Error("there is no service worker");
    return registration;
  };
  const manager = async () => (await worker()).pushManager;
  const unsubscribe = async () => {
    const old = await (await manager()).getSubscription();
    await old?.unsubscribe();
    return old?.endpoint ?? null;
  };
  return {
    ask: () => Notification.requestPermission(),
    async subscribe(key) {
      // An old one may belong to an older key, and the browser then refuses the new one.
      await unsubscribe();
      return (await (await manager()).subscribe({ userVisibleOnly: true, applicationServerKey: key })).endpoint;
    },
    unsubscribe,
    async tryOut() {
      const registration = await worker();
      // The tag of a wicket, so that the first one takes its place.
      await registration.showNotification("Wicket notifications are on", { body: "For the next 2 hours.", tag: "wicket", icon: "/icon-192.png" });
      return appears(async () => (await registration.getNotifications({ tag: "wicket" })).length > 0);
    },
  };
}
