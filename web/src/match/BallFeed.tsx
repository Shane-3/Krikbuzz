import { ballNumber, battingSide, describeBall, type BallMessage } from "@krikbuzz/shared";
import { memo, useState } from "react";
import { BallMark } from "./BallMark.js";
import type { Line, Lines } from "./commentary.js";

const SHOWN = 18;

export function BallFeed({ balls, lines }: { balls: readonly BallMessage[]; lines: Lines }) {
  const [all, setAll] = useState(false);
  const shown = (all ? balls : balls.slice(-SHOWN)).toReversed();
  return (
    <>
      {balls.length === 0 && <p className="text-muted">The first ball is on its way.</p>}
      <ol>
        {shown.map((ball) => (
          <BallRow key={ball.seq} ball={ball} line={lines.get(ball.seq)} newest={ball === balls.at(-1)} />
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
      {balls.length > 0 && <p className="text-small mt-4 text-muted">AI marks a line that Gemini wrote for that ball. The other lines were written before the match.</p>}
    </>
  );
}

/** A ball never changes, so a row is drawn again only when its line or the next ball comes, however many follow. */
const BallRow = memo(function BallRow({ ball, line, newest }: { ball: BallMessage; line: Line | undefined; newest: boolean }) {
  // An AI may write this line, a second or more after the ball, and it can take two rows. Their place is kept
  // free so that nothing moves, until the next ball moves everything anyway.
  const waiting = newest && (ball.wicket !== null || ball.runs.bat === 6);
  return (
    <li data-batting={battingSide(ball.round, ball.innings)} className="flex min-h-11 items-start gap-3 py-2">
      <span className="text-small w-9 shrink-0 pt-1 text-muted">{ballNumber(ball)}</span>
      <BallMark ball={ball} size="feed" />
      <div className="pt-0.5 text-pretty">
        <p>{describeBall(ball)}</p>
        <p className={waiting ? "min-h-12 text-muted" : "min-h-6 text-muted"}>
          {line?.text}
          {line?.ai === true && <span className="text-small"> AI</span>}
        </p>
      </div>
    </li>
  );
});
