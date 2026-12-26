import type { BallMessage } from "@krikbuzz/shared";

const CODES = { wide: "wd", no_ball: "nb", bye: "b", leg_bye: "lb" } as const;

/** Scorer's notation (DESIGN.md): "4", "W", "3wd", or "nb" with "2lb" below it. */
export function ballMark({ runs, extraType, byeType, wicket }: BallMessage): { text: string; below: string | null } {
  if (wicket !== null) return { text: "W", below: null };
  if (extraType === null) return { text: String(runs.bat), below: null };
  if (extraType === "no_ball") {
    // The 1 run of the no-ball itself is what "nb" means, so only what came on top is written.
    if (byeType !== null) return { text: "nb", below: `${String(runs.extras - 1)}${CODES[byeType]}` };
    return { text: `${runs.bat > 0 ? String(runs.bat) : ""}nb`, below: null };
  }
  if (extraType === "wide") return { text: `${runs.extras > 1 ? String(runs.extras) : ""}wd`, below: null };
  return { text: `${String(runs.extras)}${CODES[extraType]}`, below: null };
}

function look({ runs, extraType, wicket }: BallMessage): string {
  if (wicket !== null) return "border-[1.5px] border-leather bg-leather text-ground";
  if (extraType !== null) return "border-[1.5px] border-dashed border-ink";
  if (runs.bat === 6) return "border-[3.5px] border-ink bg-batting text-on-batting";
  if (runs.bat === 4) return "border-[1.5px] border-ink bg-batting text-on-batting";
  return "border-[1.5px] border-ink";
}

/** A ball, or the empty outline of one that is still to come. The words beside it say the same, so it is hidden from screen readers. */
export function BallMark({ ball, size }: { ball: BallMessage | null; size: "over" | "feed" }) {
  const { text, below } = ball === null ? { text: "", below: null } : ballMark(ball);
  const box = size === "over" ? "size-9" : "size-7";
  const letters = size === "over" && text.length < 3 && below === null ? "text-body" : "text-small font-stretch-75%";
  return (
    <span
      aria-hidden="true"
      className={`${box} ${letters} flex shrink-0 flex-col items-center justify-center rounded-ball leading-none font-[600] transition-colors duration-[160ms] ${ball === null ? "border-[1.5px] border-rule" : look(ball)}`}
    >
      {text}
      {below !== null && size === "over" && <span className="-mt-0.5">{below}</span>}
    </span>
  );
}
