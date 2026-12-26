import { formatOvers } from "@krikbuzz/shared";
import type { LiveMatch } from "../live/match.js";

/** The two batters and the bowler of the last ball. In batting order, so the rows do not swap at every single. */
export function Players({ match }: { match: LiveMatch }) {
  const ball = match.balls.at(-1);
  if (ball === undefined) return null;
  const { batters, bowlers } = match.current.state;
  const order = Object.keys(batters);
  const pair = [ball.batter, ball.nonStriker].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const bowler = bowlers[ball.bowler];
  return (
    <div className="mt-4 flex flex-wrap justify-between gap-x-6">
      <ul>
        {pair.map((name) => {
          const { runs, balls, out } = batters[name] ?? { runs: 0, balls: 0, out: null };
          return (
            <li key={name}>
              {name} <b className="font-[650]">{runs}</b> ({balls}) {out !== null && <span className="text-muted">out</span>}
            </li>
          );
        })}
      </ul>
      {bowler !== undefined && (
        <p>
          {ball.bowler}{" "}
          <b className="font-[650]">
            {bowler.wickets}/{bowler.runs}
          </b>{" "}
          ({formatOvers(bowler.legalBalls)})
        </p>
      )}
    </div>
  );
}
