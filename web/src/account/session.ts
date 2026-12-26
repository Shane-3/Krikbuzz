import { ApiError, type CallApi } from "../api.js";
import { createStore, type Store } from "../store.js";

const KEY = "krikbuzz.session";

export interface SignedIn {
  token: string;
  user: { id: string; name: string };
}

export type Details = { email: string; password: string } | { email: string; password: string; name: string };

/** Null while signed out. */
export interface Session extends Store<SignedIn | null> {
  enter: (how: "login" | "signup", details: Details) => Promise<void>;
  leave: () => void;
  /** Calls the API as this fan. A 401 means that the token has ended, so it also signs out. */
  call: (path: string, body?: unknown) => Promise<unknown>;
}

/**
 * Who is signed in, kept in localStorage so that a refresh does not sign a fan out. A script injected
 * into the page could read the token there. What stands against that: chat is shown as text only (M5.6),
 * and the security policy runs no script but our own.
 */
export function createSession(storage: Pick<Storage, "getItem" | "setItem" | "removeItem">, callApi: CallApi): Session {
  const store = createStore(read(storage));

  function set(next: SignedIn | null): void {
    try {
      if (next === null) storage.removeItem(KEY);
      else storage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Some private windows refuse storage. The fan is then signed in until the page closes.
    }
    store.set(next);
  }

  return {
    get: store.get,
    subscribe: store.subscribe,
    async enter(how, details) {
      const { token, user } = (await callApi(`/auth/${how}`, { body: details })) as SignedIn;
      // Only what the page needs, so the email address does not stay in the browser.
      set({ token, user: { id: user.id, name: user.name } });
    },
    leave() {
      set(null);
    },
    async call(path, body) {
      const token = store.get()?.token;
      try {
        return await callApi(path, { ...(token === undefined ? {} : { token }), ...(body === undefined ? {} : { body }) });
      } catch (error) {
        // Only if it is still the same token: the fan may have signed in again while this was on its way.
        if (error instanceof ApiError && error.status === 401 && store.get()?.token === token) set(null);
        throw error;
      }
    },
  };
}

function read(storage: Pick<Storage, "getItem">): SignedIn | null {
  try {
    const kept = JSON.parse(storage.getItem(KEY) ?? "null") as { token?: unknown; user?: { id?: unknown; name?: unknown } } | null;
    const [token, id, name] = [kept?.token, kept?.user?.id, kept?.user?.name];
    return typeof token === "string" && typeof id === "string" && typeof name === "string" ? { token, user: { id, name } } : null;
  } catch {
    return null;
  }
}
