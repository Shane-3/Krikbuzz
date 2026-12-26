import { useSyncExternalStore } from "react";

/** A value that tells its listeners when it changes. Parts of the page that outlive a component keep their state in one. */
export interface Store<T> {
  get: () => T;
  subscribe: (listener: () => void) => () => void;
}

export function createStore<T>(first: T): Store<T> & { set: (next: T) => void } {
  let value = first;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
