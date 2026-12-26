import { ballNumber, battingSide, describeBall, type BallMessage } from "@krikbuzz/shared";
import { memo, useState } from "react";
import { BallMark } from "./BallMark.js";

const SHOWN = 18;

export function BallFeed({ balls }: { balls: readonly BallMessage[] }) {
  const [all, setAll] = useState(false);
  const shown = (all ? balls : balls.slice(-SHOWN)).toReversed();
  return (
    <>
      {balls.length === 0 && <p className="text-muted">The first ball is on its way.</p>}
      <ol>
        {shown.map((ball) => (
          <BallRow key={ball.seq} ball={ball} />
        ))}
      </ol>
      {!all && balls.length > SHOWN && (
        <button
          type="button"
          className="mt-2 h-12 rounded-control border border-rule px-4"
          onClick={() => {
            setAll(true);
          }}
        >
          Show all {balls.length} balls of this match
        </button>
      )}
    </>
  );
}

/** A ball never changes, so a row is drawn once however many come after it. */
const BallRow = memo(function BallRow({ ball }: { ball: BallMessage }) {
  return (
    <li data-batting={battingSide(ball.round, ball.innings)} className="flex min-h-11 items-start gap-3 py-2">
      <span className="text-small w-9 shrink-0 pt-1 text-muted">{ballNumber(ball)}</span>
      <BallMark ball={ball} size="feed" />
      <span className="pt-0.5 text-pretty">{describeBall(ball)}</span>
    </li>
  );
});
