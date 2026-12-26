import { BALLS_PER_OVER, inningsEnd } from "@krikbuzz/shared";
import { thisOver, type LiveMatch } from "../live/match.js";
import { BallMark } from "./BallMark.js";

export function OverStrip({ match }: { match: LiveMatch | null }) {
  const balls = match === null ? [] : thisOver(match);
  const ended = match !== null && inningsEnd(match.current.state) !== null;
  const toCome = ended ? 0 : BALLS_PER_OVER - balls.filter((ball) => ball.legal).length;
  const marks = [...balls, ...Array.from({ length: toCome }, () => null)];
  const last = balls.at(-1);
  return (
    <div className="mt-6 flex h-9 items-center gap-4">
      {/* At 320 px there is room for the six balls or for the words, not for both. */}
      <h2 className="text-small shrink-0 text-muted max-[359px]:sr-only">This over</h2>
      {/* The key starts the outline again for a new wicket, and only for a wicket. */}
      <div key={last?.wicket == null ? "over" : last.seq} className={`flex items-center gap-1 rounded-ball ${last?.wicket == null ? "" : "wicket-hold"}`}>
        {marks.map((ball, i) => (
          // By place and not by ball, so an empty outline fills in when its ball arrives.
          <BallMark key={i} ball={ball} size={marks.length > BALLS_PER_OVER ? "feed" : "over"} />
        ))}
      </div>
    </div>
  );
}
