import { useSyncExternalStore } from "react";

/** The width from which DESIGN.md puts the panels side by side. */
const WIDE = "(min-width: 1024px)";

export function useWide(): boolean {
  return useSyncExternalStore(
    (listener) => {
      const query = matchMedia(WIDE);
      query.addEventListener("change", listener);
      return () => {
        query.removeEventListener("change", listener);
      };
    },
    () => matchMedia(WIDE).matches,
    () => false,
  );
}
