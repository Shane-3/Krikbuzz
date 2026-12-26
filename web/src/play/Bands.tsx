import { BUCKETS, type Bucket } from "@krikbuzz/shared";
import { useState, type KeyboardEvent } from "react";
import { RUN_PX, TOP_RUNS } from "./wall.js";

/** Where each band sits on the wall's scale, in runs. A bar that ends between two lines ends inside that band. */
export const BAND_RUNS: Record<Bucket, { from: number; to: number }> = {
  "0-5": { from: 0, to: 5.5 },
  "6-10": { from: 5.5, to: 10.5 },
  "11+": { from: 10.5, to: TOP_RUNS },
};

const TOP_DOWN = BUCKETS.toReversed();

interface BandsProps {
  /** Such as "over 14". */
  over: string;
  picked: Bucket | undefined;
  disabled: boolean;
  onPick: (bucket: Bucket) => void;
}

/** One radio group: the arrow keys move, and Enter, Space or a tap picks. A pick is final, so moving alone must not make one. */
export function Bands({ over, picked, disabled, onPick }: BandsProps) {
  const [at, setAt] = useState(1);
  const off = disabled || picked !== undefined;

  function move(event: KeyboardEvent<HTMLElement>): void {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const to = (at + step + TOP_DOWN.length) % TOP_DOWN.length;
    setAt(to);
    (event.currentTarget.children[to] as HTMLElement).focus();
  }

  return (
    <div role="radiogroup" aria-label={`Runs in ${over}`} className="flex flex-col" onKeyDown={move}>
      {TOP_DOWN.map((bucket, i) => {
        const { from, to } = BAND_RUNS[bucket];
        const chosen = bucket === picked;
        return (
          // Not `disabled`, which would throw a keyboard user off the wall every time a pick is made.
          <button
            key={bucket}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-disabled={off}
            aria-label={off ? bucket : `Predict ${bucket}`}
            tabIndex={i === at ? 0 : -1}
            className={`flex flex-col items-center justify-center bg-screen leading-tight font-[650] focus-visible:z-10 ${chosen ? "border-3 border-ink" : `border-ground ${i < TOP_DOWN.length - 1 ? "border-b-2" : ""}`} ${off && !chosen ? "cursor-default text-muted" : ""} ${off ? "" : "hover:bg-ink hover:text-ground"}`}
            style={{ height: (to - from) * RUN_PX }}
            onClick={() => {
              setAt(i);
              if (!off) onPick(bucket);
            }}
          >
            {bucket}
            {chosen && <span className="text-small leading-tight">Your pick</span>}
          </button>
        );
      })}
    </div>
  );
}
