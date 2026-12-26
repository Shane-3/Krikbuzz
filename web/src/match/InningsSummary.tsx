import { battingSide, type SummaryMessage } from "@krikbuzz/shared";

/** The end of an innings between the balls, as a scorer rules a line across the page. `round` is the match in play. */
export function InningsSummary({ summary, round }: { summary: SummaryMessage; round: number }) {
  return (
    <li data-batting={battingSide(summary.round, summary.innings)} className="my-3 border-y border-rule py-4">
      <h3 className="text-heading">
        <span className="mr-2 inline-block size-3.5 border-[1.5px] border-ink bg-batting" />
        {heading(summary, round)}
      </h3>
      <p className="mt-1 text-pretty">{summary.summary}</p>
      <Highlights summary={summary} />
    </li>
  );
}

export function Highlights({ summary: { highlights, source } }: { summary: SummaryMessage }) {
  return (
    <>
      <ul className="mt-2 list-[square] space-y-1 pl-5 text-pretty">
        {highlights.map((highlight) => (
          <li key={highlight}>{highlight}</li>
        ))}
      </ul>
      {source === "live" && <p className="text-small mt-2 text-muted">Worded by an AI. The numbers are counted from the balls.</p>}
    </>
  );
}

function heading({ round, innings }: SummaryMessage, now: number): string {
  if (round !== now) return "End of the last match";
  return innings === 1 ? "End of the first innings" : "End of the match";
}
