import { formatOvers } from "@krikbuzz/shared";
import { sideBatting, type LiveMatch } from "../live/match.js";
import type { StreamState } from "../live/stream.js";
import { announcement } from "./announce.js";
import { BallFeed } from "./BallFeed.js";
import { OverStrip } from "./OverStrip.js";
import { OverWall } from "./OverWall.js";
import { Players } from "./Players.js";
import { Score } from "./Score.js";
import { StickyScore } from "./StickyScore.js";

export function MatchScreen({ state }: { state: StreamState }) {
  const { match, status } = state;
  const quiet = status === "reconnecting" || status === "offline";
  return (
    <div data-batting={match === null ? "home" : sideBatting(match)} className="mx-auto max-w-[1200px] px-4 pb-10 lg:px-8">
      <header className="flex h-14 items-center">
        <h1 className="text-heading">Krikbuzz Live</h1>
      </header>
      {/* One polite region for the page. It is always here, because a region added with its text is often not read. */}
      <p aria-live="polite" className="sr-only">
        {match !== null && status === "live" ? announcement(match) : null}
      </p>
      {status === "not_found" ? (
        <p>There is no match here.</p>
      ) : (
        <main className="lg:grid lg:grid-cols-12 lg:gap-x-10">
          <div className="lg:sticky lg:top-0 lg:col-span-7 lg:self-start">
            <Notice state={state} />
            <StickyScore match={match} quiet={quiet}>
              <p>{match === null ? <span className="text-muted">{titleWithout(status)}</span> : title(match)}</p>
              <Score match={match} quiet={quiet} />
            </StickyScore>
            {match !== null && <Players match={match} />}
            <OverStrip match={match} />
            <OverWall innings={match?.current ?? null} />
          </div>
          <div className="lg:col-span-5">{match !== null && <BallFeed key={match.round} balls={match.balls} />}</div>
        </main>
      )}
    </div>
  );
}

function title(match: LiveMatch): string {
  return `${match[sideBatting(match)]} batting, ${match.innings === 1 ? "first" : "second"} innings`;
}

function titleWithout(status: StreamState["status"]): string {
  if (status === "failed") return "The match did not load. Trying again.";
  if (status === "offline") return "You are offline. The match will load when you are back.";
  return "Loading the match";
}

/** One line that is always there, so nothing below it moves when it has something to say. */
function Notice({ state }: { state: StreamState }) {
  return <p className="text-small min-h-5 text-muted">{notice(state)}</p>;
}

function notice({ match, status, caughtUp }: StreamState): string | null {
  if (match === null) return null;
  if (status === "reconnecting") return `Reconnecting. Score as of ${formatOvers(match.current.state.legalBalls)}`;
  if (status === "offline") return `You are offline. Score from ${timeOf(match)}`;
  if (caughtUp > 0) return `Caught up: ${String(caughtUp)} ball${caughtUp === 1 ? "" : "s"}`;
  return match.lastResult === null ? null : `Last match: ${match.lastResult}`;
}

function timeOf(match: LiveMatch): string {
  const last = match.balls.at(-1);
  return last === undefined ? "the last match" : new Date(last.ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
