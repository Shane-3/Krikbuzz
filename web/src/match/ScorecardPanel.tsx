import { battingSide, deliveryOf, howOut, scorecardOf, type InningsCard, type Scorecard, type SummaryMessage } from "@krikbuzz/shared";
import { useMemo, type ReactNode } from "react";
import type { LiveMatch } from "../live/match.js";
import { Highlights } from "./InningsSummary.js";
import type { LastMatchState } from "./last-match.js";

interface ScorecardPanelProps {
  match: LiveMatch | null;
  last: LastMatchState;
  summaries: readonly SummaryMessage[];
  onReload: () => void;
}

/** This match from the balls on the page, so it moves with the score, and the last one behind its result. */
export function ScorecardPanel({ match, last, summaries, onReload }: ScorecardPanelProps) {
  const card = useMemo(() => match && scorecardOf(match.round, match, match.balls.map((ball) => ({ innings: ball.innings, d: deliveryOf(ball) }))), [match]);
  return (
    <>
      {card === null ? <p className="text-muted">Loading the scorecard.</p> : match?.balls.length === 0 ? <p className="text-muted">The first ball is on its way.</p> : <Card card={card} summaries={summaries} />}
      <Last last={last} summaries={summaries} onReload={onReload} />
    </>
  );
}

function Last({ last: { card, status }, summaries, onReload }: Omit<ScorecardPanelProps, "match">) {
  if (status === "loading") return <p className="mt-6 text-muted">Loading the last match.</p>;
  if (status === "failed") {
    return (
      <p className="mt-6">
        The last match did not load.{" "}
        <button type="button" className="h-11 underline underline-offset-4" onClick={onReload}>
          Try again
        </button>
      </p>
    );
  }
  if (card === null) return null;
  return (
    <details className="mt-6 border-t border-rule">
      <summary className="cursor-pointer py-3 font-[650]">Last match: {card.result}</summary>
      <Card card={card} summaries={summaries} />
    </details>
  );
}

/** The innings in play is the news, so it comes first, like the newest ball. */
function Card({ card: { round, innings }, summaries }: { card: Scorecard; summaries: readonly SummaryMessage[] }) {
  return innings
    .map((one, i) => (
      <section key={i} data-batting={battingSide(round, i === 0 ? 1 : 2)} aria-label={`${one.team}, ${i === 0 ? "first" : "second"} innings`} className="mt-6 first:mt-0">
        <Innings innings={one} summary={summaries.find((summary) => summary.round === round && summary.innings === i + 1)} />
      </section>
    ))
    .toReversed();
}

function Innings({ innings: { team, runs, wickets, overs, batters, extras, fallOfWickets, bowlers }, summary }: { innings: InningsCard; summary: SummaryMessage | undefined }) {
  return (
    <>
      <div className="flex items-baseline justify-between gap-4">
        <h3 className="text-heading">
          {/* The colour of the side on the wall. The name beside it says the same. */}
          <span className="mr-2 inline-block size-3.5 border-[1.5px] border-ink bg-batting" />
          {team} {runs}/{wickets}
        </h3>
        <p>{overs} overs</p>
      </div>
      {summary !== undefined && (
        <div className="mb-4">
          <Highlights summary={summary} />
        </div>
      )}
      {batters.length > 0 && (
        <table className="mt-2 w-full">
          <Head first="Batter" columns={[["Runs", "Runs"], ["Balls", "Balls"], ["4s", "Fours"], ["6s", "Sixes"]]} />
          <tbody>
            {batters.map(({ name, runs, balls, fours, sixes, out }) => (
              <tr key={name} className="align-top">
                <th scope="row" className="py-1 text-left font-[420]">
                  {name}
                  <span className="text-small block text-pretty text-muted">{out === null ? "not out" : howOut(out, out.bowler)}</span>
                </th>
                <Figures values={[runs, balls, fours, sixes]} strong={0} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-2">
        Extras <b className="font-[650]">{extras.total}</b> <span className="text-small text-muted">{kinds(extras)}</span>
      </p>
      {fallOfWickets.length > 0 && (
        <>
          <h4 className="mt-3 font-[650]">Fall of wickets</h4>
          <ul className="text-small flex flex-wrap gap-x-4 gap-y-0.5 text-muted">
            {fallOfWickets.map((fall) => (
              <li key={fall.wickets}>
                <b className="font-[650] text-ink">
                  {fall.runs}/{fall.wickets}
                </b>{" "}
                {fall.batter}, {fall.overs} overs
              </li>
            ))}
          </ul>
        </>
      )}
      {bowlers.length > 0 && (
        <table className="mt-3 w-full">
          <Head first="Bowler" columns={[["Overs", "Overs"], ["Runs", "Runs"], ["Wkts", "Wickets"], ["Econ", "Economy"]]} />
          <tbody>
            {bowlers.map(({ name, overs, runs, wickets, economy }) => (
              <tr key={name}>
                <th scope="row" className="py-1 text-left font-[420]">
                  {name}
                </th>
                <Figures values={[overs, runs, wickets, economy.toFixed(1)]} strong={2} />
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

/** Each column has a short name to see and a full one to hear. */
function Head({ first, columns }: { first: string; columns: readonly (readonly [short: string, full: string])[] }) {
  return (
    <thead className="text-small text-muted">
      <tr>
        <th scope="col" className="text-left font-[480]">
          {first}
        </th>
        {columns.map(([short, full]) => (
          <th key={full} scope="col" className="w-11 text-right font-[480]">
            {short === full ? short : <Short full={full}>{short}</Short>}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Short({ full, children }: { full: string; children: ReactNode }) {
  return (
    <>
      <span aria-hidden="true">{children}</span>
      <span className="sr-only">{full}</span>
    </>
  );
}

function Figures({ values, strong }: { values: readonly (number | string)[]; strong: number }) {
  return values.map((value, i) => (
    <td key={i} className={`py-1 text-right ${i === strong ? "font-[650]" : "text-muted"}`}>
      {value}
    </td>
  ));
}

function kinds({ wides, noBalls, legByes, byes }: InningsCard["extras"]): string {
  const names = [
    [wides, "wide"],
    [noBalls, "no-ball"],
    [byes, "bye"],
    [legByes, "leg bye"],
  ] as const;
  return names.filter(([count]) => count > 0).map(([count, name]) => `${String(count)} ${name}${count === 1 ? "" : "s"}`).join(", ");
}
