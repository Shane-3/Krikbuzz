import { OVERS_PER_INNINGS, battingSide, type Bucket, type Prediction } from "@krikbuzz/shared";
import type { LiveMatch, OverSummary } from "../live/match.js";
import { BAND_RUNS, Bands } from "../play/Bands.js";
import { lockWords, nextOver, outcomeOf, pickFor, type NextOver, type PickOutcome } from "../play/overs.js";
import { RUN_PX, TOP_RUNS } from "../play/wall.js";

interface OverWallProps {
  match: LiveMatch | null;
  /** This fan's picks of the round in play. */
  picks: readonly Prediction[];
  /** While offline, or while a pick is on its way. */
  disabled: boolean;
  onPick: (pick: { innings: 1 | 2; over: number; bucket: Bucket }) => void;
}

interface Column {
  over: OverSummary | undefined;
  pick: { bucket: Bucket; outcome: PickOutcome } | null;
}

/** The runs of each over as bars, and in the place of the next one the three bands of the prediction game. */
export function OverWall({ match, picks, disabled, onPick }: OverWallProps) {
  const next = match === null ? null : nextOver(match);
  // The first over of the other side has no place among these twenty, so its bands stand after them.
  const open = match === null || next === null ? null : next.innings === match.innings ? next.over : OVERS_PER_INNINGS;
  const columns = Array.from({ length: OVERS_PER_INNINGS }, (_, i): Column => {
    const pick = match === null ? undefined : pickFor(picks, { innings: match.innings, over: i });
    return { over: match?.current.overs[i], pick: match === null || pick === undefined ? null : { bucket: pick.bucket, outcome: outcomeOf(pick, match) } };
  });
  const scored = columns.findLastIndex(({ pick }) => pick?.outcome.state === "scored");
  return (
    <section aria-label="Runs in each over" className="mt-3">
      <div className="relative flex">
        {/* One line for the whole wall. A piece for each column leaves gaps between them on some screens. */}
        <span className="absolute inset-x-0 top-[235px] h-px bg-rule" />
        {columns.map((column, i) => (
          <OverColumn key={i} place={i} {...column} hidden={i === open} latest={i === scored} justDone={next?.balls === 0} />
        ))}
        {match !== null && next !== null && open !== null && (
          // Always the last element, put in its place by `order`. It is then the same element for every over, so the keyboard focus stays on it.
          <NextColumn
            next={next}
            name={next.innings === match.innings ? `over ${String(next.over + 1)}` : `${match[battingSide(match.round, next.innings)]} over 1`}
            order={open * 2 + 1}
            picked={pickFor(picks, next)?.bucket}
            disabled={disabled}
            onPick={(bucket) => {
              onPick({ innings: next.innings, over: next.over, bucket });
            }}
          />
        )}
      </div>
      <WallTable columns={columns} />
    </section>
  );
}

interface OverColumnProps extends Column {
  place: number;
  /** The bands stand here now. When the over starts, the column opens beside them. */
  hidden: boolean;
  latest: boolean;
  justDone: boolean;
}

function OverColumn({ place, over, pick, hidden, latest, justDone }: OverColumnProps) {
  const points = pick?.outcome.state === "scored" ? pick.outcome.points : null;
  const band = pick === null || hidden ? null : BAND_RUNS[pick.bucket];
  const box = band === null ? null : { bottom: band.from * RUN_PX, height: (band.to - band.from) * RUN_PX };
  return (
    <div
      aria-hidden="true"
      className={`text-small flex min-w-0 basis-0 flex-col text-center text-muted transition-[flex-grow] duration-200 ${hidden ? "grow-0 overflow-hidden" : "grow"}`}
      style={{ order: place * 2 }}
    >
      <span className="relative flex h-[236px] flex-col items-center justify-end px-[1.5px] pb-px">
        {box !== null && <span className="absolute inset-x-[1.5px] bg-screen" style={box} />}
        {over !== undefined && <Bar over={over} />}
        {/* The outline is in front of the bar and its fill behind, so the bar grows into the band. */}
        {box !== null && <span className="absolute inset-x-0 border-2 border-ink" style={box} />}
      </span>
      <span className="mt-1 flex h-5 justify-center">{!hidden && (place === 0 || (place + 1) % 5 === 0) ? place + 1 : ""}</span>
      {/* On a phone two of these would touch, so only the latest is written there. */}
      <span className={`flex h-5 justify-center font-[700] text-ink font-stretch-75% ${latest ? "" : "max-sm:invisible"} ${latest && justDone ? "points-rise" : ""}`}>
        {points === null ? "" : `${points > 0 ? "+" : ""}${String(points)}`}
      </span>
    </div>
  );
}

function Bar({ over: { runs, wickets } }: { over: OverSummary }) {
  return (
    <>
      {/* Above the bar and on white, because leather on peacock cannot be read. */}
      {wickets > 0 && (
        <span className="relative z-10 leading-none font-[700] whitespace-nowrap text-leather font-stretch-75%">{wickets === 1 ? "W" : `${String(wickets)}W`}</span>
      )}
      <span
        className="relative mt-0.5 w-full overflow-hidden border-[1.5px] border-b-0 border-ink bg-batting leading-tight font-[600] text-on-batting font-stretch-75% transition-[height] duration-200"
        style={{ height: Math.max(1.5, Math.min(runs, TOP_RUNS) * RUN_PX) }}
      >
        {runs > TOP_RUNS ? runs : ""}
      </span>
    </>
  );
}

interface NextColumnProps {
  next: NextOver;
  name: string;
  order: number;
  picked: Bucket | undefined;
  disabled: boolean;
  onPick: (bucket: Bucket) => void;
}

function NextColumn({ next, name, order, ...bands }: NextColumnProps) {
  return (
    <div className="text-small w-24 shrink-0 px-[1.5px] text-center lg:w-32" style={{ order }}>
      <div className="text-body flex h-[236px] flex-col justify-end pb-px">
        <Bands over={name} {...bands} />
      </div>
      <p className="mt-1 h-5 truncate font-[650]">{name.replace(/^o/, "O")}</p>
      <p className="h-5 whitespace-nowrap text-muted font-stretch-[85%]">{lockWords(next)}</p>
    </div>
  );
}

function WallTable({ columns }: { columns: readonly Column[] }) {
  const withPicks = columns.some(({ over, pick }) => over !== undefined && pick !== null);
  return (
    <table className="sr-only">
      <caption>Runs and wickets in each over</caption>
      <thead>
        <tr>
          <th scope="col">Over</th>
          <th scope="col">Runs</th>
          <th scope="col">Wickets</th>
          {withPicks && <th scope="col">Your pick</th>}
        </tr>
      </thead>
      <tbody>
        {columns.map(
          ({ over, pick }, i) =>
            over !== undefined && (
              <tr key={i}>
                <th scope="row">{i + 1}</th>
                <td>{over.runs}</td>
                <td>{over.wickets}</td>
                {withPicks && <td>{pick === null ? "None" : `${pick.bucket}${pick.outcome.state === "scored" ? `, ${String(pick.outcome.points)} points` : ""}`}</td>}
              </tr>
            ),
        )}
      </tbody>
    </table>
  );
}
