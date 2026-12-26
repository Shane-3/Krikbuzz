import type { LiveMatch } from "../live/match.js";
import { TextBox } from "../TextBox.js";
import { offered, type AskState } from "./ask.js";

/** The limit of the API. */
const MAX_CHARACTERS = 200;

interface AskPanelProps {
  ask: AskState;
  match: LiveMatch | null;
  onText: (text: string) => void;
  onAsk: (question: string) => void;
}

export function AskPanel({ ask: { answers, draft, asking, problem, waitS }, match, onText, onAsk }: AskPanelProps) {
  const busy = asking !== null || waitS > 0;
  const shown = answers.filter(({ round }) => round === match?.round);
  return (
    <>
      <TextBox
        label="Your question"
        button="Ask"
        text={draft}
        max={MAX_CHARACTERS}
        busy={busy}
        problem={problem}
        onText={onText}
        onSend={() => {
          onAsk(draft.trim());
        }}
      >
        An AI reads it. The answer is counted from the balls.
      </TextBox>
      {/* Always here, so that an answer is read out when it comes. */}
      <ol aria-live="polite" aria-label="Answers">
        {asking !== null && (
          <li className="mt-4">
            <p className="font-[650] wrap-anywhere">{asking}</p>
            <p className="min-h-12 text-muted">Looking through the balls.</p>
          </li>
        )}
        {shown.map(({ id, question, answer, from }) => (
          <li key={id} className="mt-4">
            <p className="font-[650] wrap-anywhere">{question}</p>
            <p className="text-pretty">{answer}</p>
            {from !== null && <p className="text-small text-muted">From {from}.</p>}
          </li>
        ))}
      </ol>
      <h3 className="mt-5">{shown.length === 0 && asking === null ? "Or tap one of these" : "Ask another"}</h3>
      {/* Bands to tap, as in the prediction game: square, in Screen, with a gap of 2 px. */}
      <ul className="mt-1 space-y-0.5">
        {offered(match).map((question) => (
          <li key={question}>
            <button
              type="button"
              aria-disabled={busy}
              className="min-h-11 w-full bg-screen px-3 text-left hover:underline hover:underline-offset-4 aria-disabled:cursor-default aria-disabled:text-muted aria-disabled:no-underline"
              onClick={() => {
                if (!busy) onAsk(question);
              }}
            >
              {question}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
