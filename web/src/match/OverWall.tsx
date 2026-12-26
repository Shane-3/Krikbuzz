import { OVERS_PER_INNINGS } from "@krikbuzz/shared";
import type { InningsView, OverSummary } from "../live/match.js";

/** The wall is 200 px high for 20 runs (DESIGN.md), so one run is 10 px. */
const TOP_RUNS = 20;
const RUN_PX = 10;

export function OverWall({ innings }: { innings: InningsView | null }) {
  const overs = innings?.overs ?? [];
  return (
    <section aria-label="Runs in each over" className="mt-6">
      <div aria-hidden="true">
        <div className="flex h-[236px] items-end gap-[3px] border-b border-rule">
          {Array.from({ length: OVERS_PER_INNINGS }, (_, i) => (
            <Bar key={i} over={overs[i]} />
          ))}
        </div>
        <div className="text-small mt-1 flex gap-[3px] text-muted">
          {Array.from({ length: OVERS_PER_INNINGS }, (_, i) => (
            <span key={i} className="min-w-0 flex-1 text-center">
              {i === 0 || (i + 1) % 5 === 0 ? i + 1 : ""}
            </span>
          ))}
        </div>
      </div>
      <table className="sr-only">
        <caption>Runs and wickets in each over</caption>
        <thead>
          <tr>
            <th scope="col">Over</th>
            <th scope="col">Runs</th>
            <th scope="col">Wickets</th>
          </tr>
        </thead>
        <tbody>
          {overs.map(({ runs, wickets }, i) => (
            <tr key={i}>
              <th scope="row">{i + 1}</th>
              <td>{runs}</td>
              <td>{wickets}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Bar({ over }: { over: OverSummary | undefined }) {
  if (over === undefined) return <span className="min-w-0 flex-1" />;
  const { runs, wickets } = over;
  return (
    <span className="flex min-w-0 flex-1 flex-col items-center">
      {/* Above the bar and on white, because leather on peacock cannot be read. */}
      {wickets > 0 && (
        <span className="text-small leading-none font-[700] whitespace-nowrap text-leather font-stretch-75%">{wickets === 1 ? "W" : `${String(wickets)}W`}</span>
      )}
      <span
        className="text-small mt-0.5 w-full overflow-hidden border-[1.5px] border-b-0 border-ink bg-batting text-center leading-tight font-[600] text-on-batting font-stretch-75% transition-[height] duration-200"
        style={{ height: Math.max(1.5, Math.min(runs, TOP_RUNS) * RUN_PX) }}
      >
        {runs > TOP_RUNS ? runs : ""}
      </span>
    </span>
  );
}
