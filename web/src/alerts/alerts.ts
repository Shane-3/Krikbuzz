import { ApiError, type CallApi } from "../api.js";
import type { KeptStorage } from "../live/saved.js";
import { createStore, type Store } from "../store.js";

export interface AlertsState {
  /** The match they are on for, or null. The server forgets them when it ends. */
  round: number | null;
  busy: boolean;
  problem: string | null;
}

export interface Alerts extends Store<AlertsState> {
  set: (on: boolean) => Promise<void>;
}

/** The first time, a browser may need many seconds to reach its push service. */
const LIMIT_MS = 45_000;

/** The parts of the browser that alerts need. Both give the address of this phone. */
export interface PushBrowser {
  ask: () => Promise<NotificationPermission>;
  subscribe: (key: string) => Promise<string>;
  unsubscribe: () => Promise<string | null>;
}

/** A notification for each wicket of one match (B3). */
export function createAlerts(matchId: string, call: CallApi, browser: PushBrowser, storage: KeptStorage): Alerts {
  const key = `krikbuzz.alerts.${matchId}`;
  const store = createStore<AlertsState>({ round: read(), busy: false, problem: null });

  function read(): number | null {
    try {
      return Number(storage.getItem(key)) || null;
    } catch {
      return null;
    }
  }
  function keep(round: number | null): void {
    try {
      storage.setItem(key, String(round ?? ""));
    } catch {
      // Storage is blocked. The switch is then off after a reload, and the alerts end with the match.
    }
  }

  async function turn(on: boolean): Promise<Partial<AlertsState>> {
    if (on && (await browser.ask()) !== "granted") return { problem: "Notifications are off for this page. Allow them in your browser." };
    const endpoint = await inTime(on ? call("/push/key").then((answer) => browser.subscribe((answer as { key: string }).key)) : browser.unsubscribe());
    if (endpoint === null) return { round: null };
    const { round } = (await call(`/matches/${matchId}/push`, { body: { endpoint, on } })) as { round: number | null };
    return { round };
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
      store.set({ ...store.get(), busy: true, problem: null });
      const result = await turn(on).catch((error: unknown) => ({ problem: error instanceof ApiError ? error.message : "This did not work. Try again." }));
      const next = { ...store.get(), busy: false, ...result };
      keep(next.round);
      store.set(next);
    },
  };
}

/** Null where a page cannot get push messages, such as Safari on an iPhone before the page is on its home screen. */
export function pushBrowser(): PushBrowser | null {
  if (!("serviceWorker" in navigator) || !("PushManager" in globalThis) || !("Notification" in globalThis)) return null;
  const manager = async () => {
    const registration = await navigator.serviceWorker.getRegistration();
    if (registration === undefined) throw new Error("there is no service worker");
    return registration.pushManager;
  };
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
  };
}
