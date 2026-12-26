export interface Waiting {
  waitS: number;
  problem: string | null;
}

/** Tells every second how long a fan still has to wait. `what` completes "You can ... again", such as "send". */
export function countDown(waitS: number, what: string, tell: (now: Waiting) => void): void {
  tell({ waitS, problem: waitS === 0 ? null : `You can ${what} again in ${String(waitS)} second${waitS === 1 ? "" : "s"}.` });
  if (waitS > 0) setTimeout(countDown, 1000, waitS - 1, what, tell);
}
