import { EARLIER, OFFERED, surname, type Answer, type Exchange } from "@krikbuzz/shared";
import { ApiError } from "../api.js";
import type { LiveMatch } from "../live/match.js";
import { createStore, type Store } from "../store.js";
import { countDown } from "../wait.js";

const KEPT = 20;

export interface Answered extends Answer {
  id: number;
  /** The match it was about, so that it is not shown beside the next one. */
  round: number;
  question: string;
}

export interface AskState {
  /** Newest first, like the balls and the chat. */
  answers: readonly Answered[];
  /** What stands in the box. It is kept here, so it survives the sign in sheet. */
  draft: string;
  /** The question that waits for its answer. */
  asking: string | null;
  /** Why there was no answer, in words for the fan. */
  problem: string | null;
  /** Seconds until this fan can ask again. */
  waitS: number;
}

export interface AskStore extends Store<AskState> {
  write: (draft: string) => void;
  send: (question: string, round: number) => Promise<void>;
  forget: () => void;
}

export function createAsk(matchId: string, call: (path: string, body?: unknown) => Promise<unknown>): AskStore {
  const store = createStore<AskState>({ answers: [], draft: "", asking: null, problem: null, waitS: 0 });
  let lastId = 0;
  const change = (part: Partial<AskState>) => {
    store.set({ ...store.get(), ...part });
  };

  return {
    get: store.get,
    subscribe: store.subscribe,
    write(draft) {
      change({ draft });
    },
    async send(question, round) {
      const { asking, waitS } = store.get();
      if (asking !== null || waitS > 0) return;
      change({ asking: question, problem: null });
      try {
        const earlier = before(store.get().answers, round);
        const { answer, from } = (await call(`/matches/${matchId}/ask`, { question, ...(earlier.length > 0 && { earlier }) })) as Answer;
        const { answers, draft } = store.get();
        change({ asking: null, answers: [{ id: ++lastId, round, question, answer, from }, ...answers].slice(0, KEPT), draft: draft.trim() === question ? "" : draft });
      } catch (error) {
        const known = error instanceof ApiError ? error : null;
        // A question that was tapped goes into the box too, so it can be sent again from there.
        change({ asking: null, problem: known?.message ?? "There was no answer. Try again.", draft: store.get().draft.trim() === "" ? question : store.get().draft });
        if (known !== null && known.retryAfterS !== null) countDown(known.retryAfterS, "ask", change);
      }
    },
    forget() {
      change({ answers: [], draft: "", problem: null });
    },
  };
}

/** What the next question can add to, newest first. A refused question has nothing to add to. */
function before(answers: readonly Answered[], round: number): Exchange[] {
  return answers
    .filter((one) => one.round === round && one.from !== null)
    .slice(0, EARLIER.max)
    .map(({ question, answer }) => ({ question, answer: answer.slice(0, EARLIER.answer) }));
}

/** Three real questions to tap (DESIGN.md). They stay the same through an innings, so none changes under a finger. */
export function offered(match: LiveMatch | null): string[] {
  // The first to bat, because the names of those who are in change with every wicket.
  const [batter] = Object.keys(match?.current.state.batters ?? {});
  if (match === null || batter === undefined) return [OFFERED.topScorer, OFFERED.topBowler, OFFERED.lastOver];
  return [OFFERED.topScorer, match.innings === 2 ? OFFERED.needed : OFFERED.partnership, OFFERED.batter(surname(batter))];
}
