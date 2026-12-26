import { formatOvers } from "@krikbuzz/shared";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { sideBatting, type LiveMatch } from "../live/match.js";

/** Its children are the full score. When they have scrolled away, one line stays at the top: "MAR 96/3 12.3". */
export function StickyScore({ match, quiet, children }: { match: LiveMatch | null; quiet: boolean; children: ReactNode }) {
  const full = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (full.current === null) return;
    const watcher = new IntersectionObserver((entries) => {
      // A busy phone reports several changes in one call. Only the last says where the score is now.
      const entry = entries.at(-1);
      setGone(entry !== undefined && !entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    watcher.observe(full.current);
    return () => {
      watcher.disconnect();
    };
  }, []);
  return (
    <>
      {gone && match !== null && (
        // It repeats what the page already says, so a screen reader does not hear it again.
        <div aria-hidden="true" className="fixed inset-x-0 top-0 z-10 flex h-14 items-center gap-4 border-b border-rule bg-ground px-4 lg:hidden">
          <span className="size-4 border-[1.5px] border-ink bg-batting" />
          <span className={`text-figure font-stretch-75% ${quiet ? "text-muted" : ""}`}>
            {match[sideBatting(match)].slice(0, 3).toUpperCase()} {match.current.state.runs}/{match.current.state.wickets}
          </span>
          <span className="text-figure ml-auto font-stretch-75%">{formatOvers(match.current.state.legalBalls)}</span>
        </div>
      )}
      <div ref={full}>{children}</div>
    </>
  );
}
