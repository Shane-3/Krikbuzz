import { useEffect, useRef, useState } from "react";
import type { LiveMatch } from "../live/match.js";
import { useStore } from "../store.js";
import { TextBox } from "../TextBox.js";
import type { AskState } from "./ask.js";
import { offered } from "./offered.js";
import { createVoice, MAX_CHARACTERS, recognitionOf, type RecognitionMaker, type VoiceState } from "./voice.js";

const Recognition = recognitionOf(globalThis);

interface AskPanelProps {
  ask: AskState;
  match: LiveMatch | null;
  onText: (text: string) => void;
  onAsk: (question: string) => void;
  /** As onAsk, for a question that was spoken: its answer is spoken too. */
  onSay: (question: string) => void;
}

export function AskPanel({ ask: { answers, draft, asking, problem, waitS }, match, onText, onAsk, onSay }: AskPanelProps) {
  const busy = asking !== null || waitS > 0;
  const [heard, setHeard] = useState<VoiceState>({ listening: false, problem: null });
  const shown = answers.filter(({ round }) => round === match?.round);
  return (
    <>
      <TextBox
        label="Your question"
        button="Ask"
        text={draft}
        max={MAX_CHARACTERS}
        busy={busy}
        problem={heard.problem ?? problem}
        extra={Recognition !== null && <VoiceButton Maker={Recognition} busy={busy} onText={onText} onQuestion={onSay} onChange={setHeard} />}
        onText={onText}
        onSend={() => {
          onAsk(draft.trim());
        }}
      >
        {heard.listening ? "Listening. Your browser turns it into text." : "An AI reads it. The answer is counted from the balls."}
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
        {offered(match, shown.map(({ question }) => question)).map((question, i) => (
          // By its place, so that a new question leaves the keyboard focus where it is.
          <li key={i}>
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

interface VoiceButtonProps {
  Maker: RecognitionMaker;
  busy: boolean;
  onText: (text: string) => void;
  onQuestion: (question: string) => void;
  onChange: (state: VoiceState) => void;
}

function VoiceButton({ Maker, busy, onText, onQuestion, onChange }: VoiceButtonProps) {
  // A question can end in a later match than the one it began in, so the newest functions are called.
  const newest = useRef({ onText, onQuestion });
  useEffect(() => {
    newest.current = { onText, onQuestion };
  });
  const [voice] = useState(() =>
    createVoice(Maker, {
      onText: (text) => {
        newest.current.onText(text);
      },
      onQuestion: (question) => {
        newest.current.onQuestion(question);
      },
    }),
  );
  const state = useStore(voice);
  useEffect(() => {
    onChange(state);
  }, [state, onChange]);
  // Another tab, and the microphone is off.
  useEffect(() => voice.close, [voice]);
  return (
    <button
      type="button"
      aria-label="Ask by voice"
      aria-pressed={state.listening}
      aria-disabled={busy}
      className="grid size-12 shrink-0 place-items-center rounded-control border border-rule aria-disabled:cursor-default aria-disabled:text-muted aria-pressed:border-leather aria-pressed:bg-leather aria-pressed:text-ground"
      onClick={() => {
        if (!busy) voice.toggle();
      }}
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}
