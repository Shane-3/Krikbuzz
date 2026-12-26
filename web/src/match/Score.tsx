import { formatOvers, runRate, toWin, type InningsState } from "@krikbuzz/shared";
import { resultOf, type LiveMatch } from "../live/match.js";

/** The score, and beside it what matters now: the run rate, what a chase needs, or who won. */
export function Score({ match, quiet }: { match: LiveMatch | null; quiet: boolean }) {
  const state = match?.current.state;
  return (
    <div className={`mt-1 flex items-end justify-between gap-4 ${quiet ? "text-muted" : ""}`}>
      <p className="text-score lg:text-score-wide font-stretch-75%">
        {state === undefined ? <span className="text-rule">0/0</span> : `${String(state.runs)}/${String(state.wickets)}`}
      </p>
      {match !== null && state !== undefined && (
        <div className="pb-1 text-right">
          <p className="text-figure font-stretch-[85%]">{formatOvers(state.legalBalls)} overs</p>
          <p>{resultOf(match) ?? situation(state)}</p>
        </div>
      )}
    </div>
  );
}

function situation(state: InningsState): string {
  const need = toWin(state);
  if (need === null) return `${String(runRate(state.runs, state.legalBalls))} an over`;
  return `Need ${String(need.runs)} from ${String(need.balls)} ball${need.balls === 1 ? "" : "s"}`;
}
