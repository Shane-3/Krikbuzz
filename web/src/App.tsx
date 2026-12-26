import type { MatchEvent } from "@krikbuzz/shared";
import { useEffect, useState } from "react";
import { createSession } from "./account/session.js";
import { SignIn } from "./account/SignIn.js";
import { WaitingPick } from "./account/WaitingPick.js";
import { callApi } from "./api.js";
import { createAsk } from "./ask/ask.js";
import { createChat } from "./chat/chat.js";
import { useMatchStream } from "./live/useMatchStream.js";
import { createCommentary } from "./match/commentary.js";
import { createLastMatch } from "./match/last-match.js";
import { MatchScreen, type FanActions } from "./match/MatchScreen.js";
import { createSummaries } from "./match/summaries.js";
import { createGame, type PickRequest } from "./play/game.js";
import { useStore } from "./store.js";

/** The match that never stops (PRD). */
const MATCH_ID = "demo";

// Each is a function, because with cookies blocked even naming localStorage throws, and session.ts catches it.
const session = createSession(
  {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => {
      localStorage.setItem(key, value);
    },
    removeItem: (key) => {
      localStorage.removeItem(key);
    },
  },
  callApi,
);
const game = createGame(MATCH_ID, session.call);
const chat = createChat(MATCH_ID, session.call);
const ask = createAsk(MATCH_ID, session.call);
const commentary = createCommentary(MATCH_ID, callApi);
const lastMatch = createLastMatch(MATCH_ID, callApi);
const summaries = createSummaries(MATCH_ID, callApi);

function receive(event: MatchEvent): void {
  if (event.type === "leaderboard") game.receive(event);
  if (event.type === "chat") chat.receive(event);
  if (event.type === "commentary") commentary.receive(event);
  if (event.type === "summary") summaries.receive(event);
}

/** What a fan was doing when the sign in sheet opened, to be carried on after it. */
interface Waiting {
  pick?: PickRequest;
  question?: string;
}

export function App() {
  const state = useMatchStream(MATCH_ID, receive);
  const signedIn = useStore(session);
  const [sheet, setSheet] = useState<Waiting | null>(null);
  const live = state.status === "live";
  const userId = signedIn?.user.id;
  const round = state.match?.round;

  // On the first load and after every break: unlike a ball, a lost message is not sent again.
  useEffect(() => {
    if (!live) return;
    void game.loadTable();
    void chat.load();
    void commentary.load();
    void summaries.load();
  }, [live]);
  // The first ball of a new match says that the one before it is now the last. Not round_end, because a lost ball is sent again and a lost message is not.
  useEffect(() => {
    if (live && round !== undefined) void lastMatch.load();
  }, [live, round]);
  useEffect(() => {
    if (live && userId !== undefined) void game.loadPicks();
  }, [live, userId]);
  useEffect(
    () => () => {
      if (userId === undefined) return;
      game.forgetPicks();
      ask.forget();
    },
    [userId],
  );

  async function place(pick: PickRequest): Promise<void> {
    if (session.get() !== null) await game.place(pick);
    // Signed out, or the token has just ended.
    if (session.get() === null) setSheet({ pick });
  }

  async function send(text: string): Promise<boolean> {
    const sent = session.get() !== null && (await chat.send(text));
    // The message stays in its box while the fan signs in.
    if (session.get() === null) setSheet({});
    return sent;
  }

  async function askMatch(question: string): Promise<void> {
    if (session.get() !== null) await ask.send(question, state.match?.round ?? 0);
    if (session.get() === null) setSheet({ question });
  }

  const actions: FanActions = {
    signIn: () => {
      setSheet({});
    },
    signOut: session.leave,
    pick: (pick) => void place(pick),
    reload: () => void game.loadTable(),
    reloadChat: () => void chat.load(),
    reloadLast: () => void lastMatch.load(),
    send,
    writeQuestion: ask.write,
    ask: (question) => void askMatch(question),
  };
  return (
    <>
      <MatchScreen state={state} user={signedIn?.user ?? null} game={useStore(game)} chat={useStore(chat)} lines={useStore(commentary)} ask={useStore(ask)} last={useStore(lastMatch)} summaries={useStore(summaries)} actions={actions} />
      {sheet !== null && (
        <SignIn
          start={sheet.pick === undefined && sheet.question === undefined ? "login" : "signup"}
          session={session}
          onClose={() => {
            setSheet(null);
          }}
          onDone={() => {
            setSheet(null);
            // Sent even if the over looks closed: the database decides, and its answer says why.
            if (sheet.pick !== undefined) void place(sheet.pick);
            if (sheet.question !== undefined) void askMatch(sheet.question);
          }}
        >
          {sheet.pick !== undefined && <WaitingPick pick={sheet.pick} match={state.match} />}
          {sheet.question !== undefined && <p className="mt-4 bg-screen px-3 py-2 wrap-anywhere">{sheet.question}</p>}
        </SignIn>
      )}
    </>
  );
}
