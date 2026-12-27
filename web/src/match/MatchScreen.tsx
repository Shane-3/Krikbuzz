import { formatOvers, type SummaryMessage } from "@krikbuzz/shared";
import type { Alerts } from "../alerts/alerts.js";
import { WicketSwitch } from "../alerts/WicketSwitch.js";
import type { SignedIn } from "../account/session.js";
import type { AskState } from "../ask/ask.js";
import { AskPanel } from "../ask/AskPanel.js";
import type { ChatState } from "../chat/chat.js";
import { ChatPanel } from "../chat/ChatPanel.js";
import { sideBatting, type LiveMatch } from "../live/match.js";
import type { StreamState } from "../live/stream.js";
import type { GameState, PickRequest } from "../play/game.js";
import { gameLine, nextOver } from "../play/overs.js";
import { PointsTable } from "../play/PointsTable.js";
import { Switch } from "../Switch.js";
import { announcement } from "./announce.js";
import { useEveryBall } from "./useEveryBall.js";
import { BallFeed } from "./BallFeed.js";
import type { Lines } from "./commentary.js";
import type { LastMatchState } from "./last-match.js";
import { OverStrip } from "./OverStrip.js";
import { OverWall } from "./OverWall.js";
import { Players } from "./Players.js";
import { Score } from "./Score.js";
import { ScorecardPanel } from "./ScorecardPanel.js";
import { StickyScore } from "./StickyScore.js";
import { Tabs } from "./Tabs.js";
import { useWide } from "./useWide.js";

export interface FanActions {
  signIn: () => void;
  signOut: () => void;
  pick: (pick: PickRequest) => void;
  reload: () => void;
  reloadChat: () => void;
  reloadLast: () => void;
  send: (text: string) => Promise<boolean>;
  writeQuestion: (text: string) => void;
  ask: (question: string) => void;
  say: (question: string) => void;
}

interface MatchScreenProps {
  state: StreamState;
  user: SignedIn["user"] | null;
  game: GameState;
  chat: ChatState;
  lines: Lines;
  ask: AskState;
  last: LastMatchState;
  summaries: readonly SummaryMessage[];
  /** Null where the browser has no notifications. */
  alerts: Alerts | null;
  actions: FanActions;
}

export function MatchScreen({ state, user, game, chat, lines, ask, last, summaries, alerts, actions }: MatchScreenProps) {
  const { match, status } = state;
  const wide = useWide();
  const [every, setEvery] = useEveryBall();
  const quiet = status === "reconnecting" || status === "offline";
  const picks = game.picks.filter((pick) => pick.round === match?.round);
  const next = match === null ? null : nextOver(match);
  const points = (
    <PointsTable game={game} userId={user?.id ?? null} nextOver={next === null ? null : `over ${String(next.over + 1)}`} rows={wide ? 5 : 20} onReload={actions.reload} />
  );
  return (
    <div data-batting={match === null ? "home" : sideBatting(match)} className="mx-auto max-w-[1200px] px-4 pb-10 lg:px-8">
      <Header user={user} actions={actions} />
      {/* One polite region for the page. It is always here, because a region added with its text is often not read. */}
      <p aria-live="polite" className="sr-only">
        {/* A new element for each ball, because two equal sentences in a row would be read once. */}
        {match !== null && status === "live" ? <span key={match.lastSeq}>{announcement(match, picks, every)}</span> : null}
      </p>
      {status === "not_found" ? (
        <p>There is no match here.</p>
      ) : (
        <main className="lg:grid lg:grid-cols-12 lg:gap-x-10">
          {/* It stays in view beside the balls, but only in a window that is high enough to show all of it. */}
          <div className="lg:col-span-7 lg:self-start lg:[@media(min-height:860px)]:sticky lg:[@media(min-height:860px)]:top-0">
            <Notice state={state} />
            <StickyScore match={match} quiet={quiet}>
              <p>{match === null ? <span className="text-muted">{titleWithout(status)}</span> : title(match)}</p>
              <Score match={match} quiet={quiet} />
            </StickyScore>
            {match !== null && <Players match={match} />}
            <OverStrip match={match} />
            <OverWall match={match} picks={picks} disabled={quiet || game.sending} onPick={actions.pick} />
            {/* Two lines on a phone, kept free, so the tabs below do not move. */}
            <p role="status" className="mt-2 min-h-12 lg:min-h-6">
              {game.problem !== null ? <span className="text-leather">{game.problem}</span> : match === null ? null : gameLine(match, picks)}
            </p>
            {wide && (
              <section aria-labelledby="points" className="mt-6">
                <h2 id="points" className="text-heading mb-2">
                  Points table
                </h2>
                {points}
              </section>
            )}
          </div>
          <div className="mt-4 lg:col-span-5 lg:mt-0">
            <Tabs
              label="Match"
              tabs={[
                { name: "Balls", panel: match !== null && (
                    <>
                      {alerts !== null && <WicketSwitch alerts={alerts} round={match.round} />}
                      <BallFeed key={match.round} round={match.round} balls={match.balls} lines={lines} summaries={summaries} />
                      <Switch label="Screen reader says every ball" on={every} onChange={setEvery} />
                    </>
                  ) },
                { name: "Scorecard", panel: <ScorecardPanel match={match} last={last} summaries={summaries} onReload={actions.reloadLast} /> },
                { name: "Chat", panel: <ChatPanel chat={chat} balls={match?.balls ?? []} onSend={actions.send} onReload={actions.reloadChat} /> },
                ...(wide ? [] : [{ name: "Points", panel: points }]),
                { name: "Ask", panel: <AskPanel ask={ask} match={match} onText={actions.writeQuestion} onAsk={actions.ask} onSay={actions.say} /> },
              ]}
            />
          </div>
        </main>
      )}
    </div>
  );
}

function Header({ user, actions }: { user: SignedIn["user"] | null; actions: FanActions }) {
  const button = "-mr-3 h-12 shrink-0 px-3 font-[650]";
  return (
    <header className="flex h-16 items-center justify-between gap-4">
      <h1 className="text-figure shrink-0 font-[700] font-stretch-75%">Krikbuzz Live</h1>
      {user === null ? (
        <button type="button" className={button} onClick={actions.signIn}>
          Sign in
        </button>
      ) : (
        <p className="flex min-w-0 items-center gap-2">
          <bdi className="truncate text-muted">{user.name}</bdi>{" "}
          <button type="button" className={button} onClick={actions.signOut}>
            Sign out
          </button>
        </p>
      )}
    </header>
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

const OLD_MS = 5 * 60_000;
/** Less than a whole day, or a score from this time yesterday could be taken for one of today. */
const DAY_MS = 12 * 3_600_000;

/** One line that is always there, so nothing below it moves when it has something to say. */
function Notice({ state }: { state: StreamState }) {
  return <p className="text-small min-h-5 text-muted">{notice(state)}</p>;
}

function notice({ match, status, caughtUp }: StreamState): string | null {
  if (match === null) return null;
  // The match kept on the phone can be of another day.
  if (status === "reconnecting") return ageMs(match) > OLD_MS ? `Reconnecting. Score from ${timeOf(match)}` : `Reconnecting. Score as of ${formatOvers(match.current.state.legalBalls)}`;
  if (status === "offline") return `You are offline. Score from ${timeOf(match)}`;
  if (caughtUp > 0) return `Caught up: ${String(caughtUp)} ball${caughtUp === 1 ? "" : "s"}`;
  return match.lastResult === null ? null : `Last match: ${match.lastResult}`;
}

function timeOf(match: LiveMatch): string {
  const last = match.balls.at(-1);
  if (last === undefined) return "the last match";
  const day = ageMs(match) > DAY_MS ? ({ day: "numeric", month: "short" } as const) : {};
  return new Date(last.ts).toLocaleString([], { ...day, hour: "numeric", minute: "2-digit" });
}

function ageMs(match: LiveMatch): number {
  const last = match.balls.at(-1);
  return last === undefined ? 0 : Date.now() - Date.parse(last.ts);
}
