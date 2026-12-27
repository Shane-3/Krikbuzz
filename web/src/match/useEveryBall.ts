import { useState } from "react";
import { phoneStorage } from "../storage.js";

const KEY = "krikbuzz.every-ball";

/** If a screen reader says every ball, and not only wickets, boundaries and over ends (M7.4). Kept on the phone. */
export function useEveryBall(): [boolean, (every: boolean) => void] {
  const [every, setEvery] = useState(() => {
    try {
      return phoneStorage.getItem(KEY) === "yes";
    } catch {
      return false;
    }
  });
  return [
    every,
    (next) => {
      setEvery(next);
      try {
        phoneStorage.setItem(KEY, next ? "yes" : "no");
      } catch {
        // Storage is blocked. It holds until the page closes.
      }
    },
  ];
}
